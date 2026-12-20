/** @format */

import AsyncStorage from '@react-native-async-storage/async-storage';

const OFFLINE_QUEUE_STORAGE_KEY = '@crea_accent_mobile_offline_calendar_queue_v1';
const CALENDAR_CACHE_KEY_PREFIX = '@crea_accent_mobile_calendar_cache_v1_';

export type OfflineCalendarOp =
	| {
			opId: string;
			kind: 'create';
			localEventId: string;
			payload: Record<string, any>;
			optimisticEvent: Record<string, any>;
			domain?: string;
			createdAt: number;
	  }
	| {
			opId: string;
			kind: 'update';
			eventId: string;
			payload: Record<string, any>;
			optimisticEvent?: Record<string, any>;
			domain?: string;
			createdAt: number;
	  }
	| {
			opId: string;
			kind: 'delete';
			eventId: string;
			graphEventId?: string;
			userId?: string;
			domain?: string;
			createdAt: number;
	  };

export interface CachedCalendarWorkspaceSnapshot {
	events: any[];
	queuedTasks: any[];
	teamMembers: any[];
	dossiers: any[];
	planningTypes?: any[];
	updatedAt: number;
}

type QueueCountListener = (count: number) => void;
const listeners = new Set<QueueCountListener>();
let activeFlushPromise: Promise<{ synced: number; remaining: number }> | null = null;
let queueMutationChain: Promise<any> = Promise.resolve();

function runSerialized<T>(fn: () => Promise<T>): Promise<T> {
	const next = queueMutationChain.then(fn, fn);
	queueMutationChain = next.then(
		() => undefined,
		() => undefined
	);
	return next;
}

export function isOfflineOrTransientError(err: any): boolean {
	const status = typeof err?.status === 'number' ? err.status : undefined;
	if (typeof status === 'number') {
		return status === 408 || status === 429 || status >= 500;
	}
	const name = String(err?.name || '');
	const msg = String(err?.message || '').toLowerCase();
	if (name === 'AbortError') return true;
	if (
		msg.includes('network request failed') ||
		msg.includes('failed to fetch') ||
		msg.includes('networkerror') ||
		msg.includes('verbinding met studio api mislukt') ||
		msg.includes('timeout') ||
		msg.includes('timed out') ||
		msg.includes('aborted') ||
		msg.includes('offline')
	) {
		return true;
	}
	// Unknown fetch-level TypeError in RN/browser without HTTP status -> treat as transient network error
	return err instanceof TypeError;
}

export async function readOfflineCalendarQueue(): Promise<OfflineCalendarOp[]> {
	try {
		const raw = await AsyncStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY);
		if (!raw) return [];
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed) ? parsed : [];
	} catch {
		return [];
	}
}

async function writeOfflineCalendarQueue(queue: OfflineCalendarOp[]): Promise<void> {
	try {
		if (queue.length === 0) {
			await AsyncStorage.removeItem(OFFLINE_QUEUE_STORAGE_KEY);
		} else {
			await AsyncStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(queue));
		}
	} catch {}
	for (const listener of listeners) {
		try {
			listener(queue.length);
		} catch {}
	}
}

export function subscribeOfflineQueueCount(listener: QueueCountListener): () => void {
	listeners.add(listener);
	void readOfflineCalendarQueue().then((q) => listener(q.length));
	return () => {
		listeners.delete(listener);
	};
}

export async function enqueueOfflineCreate(payload: Record<string, any>, optimisticEvent: Record<string, any>, domain?: string): Promise<OfflineCalendarOp> {
	return runSerialized(async () => {
		const queue = await readOfflineCalendarQueue();
		const op: OfflineCalendarOp = {
			opId: `op-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
			kind: 'create',
			localEventId: String(optimisticEvent.id),
			payload,
			optimisticEvent,
			domain,
			createdAt: Date.now(),
		};
		queue.push(op);
		await writeOfflineCalendarQueue(queue);
		return op;
	});
}

export async function enqueueOfflineUpdate(eventId: string, payload: Record<string, any>, optimisticEvent?: Record<string, any>, domain?: string): Promise<void> {
	return runSerialized(async () => {
		const queue = await readOfflineCalendarQueue();

		// If updating an item created offline that hasn't synced yet, merge directly into its create op
		const pendingCreateIdx = queue.findIndex((op) => op.kind === 'create' && op.localEventId === eventId);
		if (pendingCreateIdx >= 0) {
			const createOp = queue[pendingCreateIdx] as Extract<OfflineCalendarOp, { kind: 'create' }>;
			const { eventId: _e, graphEventId: _g, action: _a, eventSnapshot: _s, ...patchFields } = payload;
			createOp.payload = { ...createOp.payload, ...patchFields };
			if (optimisticEvent) {
				createOp.optimisticEvent = { ...createOp.optimisticEvent, ...optimisticEvent };
			}
			if (domain) createOp.domain = domain;
			await writeOfflineCalendarQueue(queue);
			return;
		}

		// Coalesce consecutive updates for the same server event
		const pendingUpdateIdx = queue.findIndex((op) => op.kind === 'update' && op.eventId === eventId);
		if (pendingUpdateIdx >= 0) {
			const updOp = queue[pendingUpdateIdx] as Extract<OfflineCalendarOp, { kind: 'update' }>;
			updOp.payload = { ...updOp.payload, ...payload };
			if (optimisticEvent) {
				updOp.optimisticEvent = { ...(updOp.optimisticEvent || {}), ...optimisticEvent };
			}
			if (domain) updOp.domain = domain;
			updOp.createdAt = Date.now();
			await writeOfflineCalendarQueue(queue);
			return;
		}

		queue.push({
			opId: `op-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
			kind: 'update',
			eventId,
			payload,
			optimisticEvent,
			domain,
			createdAt: Date.now(),
		});
		await writeOfflineCalendarQueue(queue);
	});
}

export async function enqueueOfflineDelete(eventId: string, graphEventId?: string, userId?: string, domain?: string): Promise<void> {
	return runSerialized(async () => {
		const queue = await readOfflineCalendarQueue();
		const hadLocalCreate = queue.some((op) => op.kind === 'create' && op.localEventId === eventId);
		const filtered = queue.filter((op) => {
			if (op.kind === 'create' && op.localEventId === eventId) return false;
			if (op.kind === 'update' && op.eventId === eventId) return false;
			if (op.kind === 'delete' && op.eventId === eventId) return false;
			return true;
		});

		// Only send DELETE to server if it wasn't an unsynced local-only creation
		if (!hadLocalCreate && !String(eventId).startsWith('offline-')) {
			filtered.push({
				opId: `op-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
				kind: 'delete',
				eventId,
				graphEventId,
				userId,
				domain,
				createdAt: Date.now(),
			});
		}

		await writeOfflineCalendarQueue(filtered);
	});
}

export interface OfflineSyncHandlers {
	uploadAttachment: (payload: { base64: string; name?: string; mimeType?: string; kind?: 'photo' | 'sketch' }, domain?: string) => Promise<any>;
	createEvent: (payload: Record<string, any>, domain?: string) => Promise<any>;
	updateEvent: (payload: Record<string, any>, domain?: string) => Promise<any>;
	deleteEvent: (eventId: string, graphEventId?: string, userId?: string, domain?: string) => Promise<boolean>;
}

async function resolveOfflineAttachments(payload: Record<string, any>, uploadAttachment: OfflineSyncHandlers['uploadAttachment'], domain?: string): Promise<Record<string, any>> {
	if (!Array.isArray(payload.attachments) || payload.attachments.length === 0) return payload;
	let changed = false;
	const nextAttachments: any[] = [];

	for (const att of payload.attachments) {
		const url = String(att?.url || '');
		const match = url.match(/^data:([^;]+);base64,(.+)$/);
		if (match && String(att?.id || '').startsWith('offline-att-')) {
			const uploaded = await uploadAttachment(
				{
					mimeType: att.mimeType || match[1] || 'image/jpeg',
					base64: match[2],
					name: att.name || `werf-${Date.now()}.jpg`,
					kind: att.kind === 'sketch' ? 'sketch' : 'photo',
				},
				domain
			);
			nextAttachments.push(uploaded);
			changed = true;
		} else {
			nextAttachments.push(att);
		}
	}

	if (!changed) return payload;
	return { ...payload, attachments: nextAttachments };
}

export async function flushOfflineCalendarQueue(handlers: OfflineSyncHandlers, domainOverride?: string): Promise<{ synced: number; remaining: number }> {
	if (activeFlushPromise) {
		return activeFlushPromise;
	}

	activeFlushPromise = (async () => {
		let synced = 0;
		const idMap = new Map<string, string>();

		while (true) {
			const queue = await readOfflineCalendarQueue();
			if (queue.length === 0) break;

			const current = queue[0];
			const effectiveDomain = current.domain || domainOverride;

			try {
				if (current.kind === 'create') {
					const resolvedPayload = await resolveOfflineAttachments(current.payload, handlers.uploadAttachment, effectiveDomain);
					const created = await handlers.createEvent(resolvedPayload, effectiveDomain);
					if (created?.id) {
						idMap.set(current.localEventId, String(created.id));
					}
				} else if (current.kind === 'update') {
					const targetEventId = idMap.get(current.eventId) || current.eventId;
					const resolvedPayload = await resolveOfflineAttachments({ ...current.payload, eventId: targetEventId }, handlers.uploadAttachment, effectiveDomain);
					try {
						await handlers.updateEvent(resolvedPayload, effectiveDomain);
					} catch (err: any) {
						// If event no longer exists on server (404), drop update instead of blocking queue forever
						if (err?.status === 404) {
							// proceed to remove from queue
						} else {
							throw err;
						}
					}
				} else if (current.kind === 'delete') {
					const targetEventId = idMap.get(current.eventId) || current.eventId;
					try {
						await handlers.deleteEvent(targetEventId, current.graphEventId, current.userId, effectiveDomain);
					} catch (err: any) {
						if (err?.status === 404) {
							// Already deleted on server
						} else {
							throw err;
						}
					}
				}

				await runSerialized(async () => {
					const latest = await readOfflineCalendarQueue();
					const remaining = latest.filter((item) => item.opId !== current.opId);
					// Remap any remaining ops referencing localEventId -> serverId
					for (const op of remaining) {
						if (op.kind === 'update' && idMap.has(op.eventId)) {
							op.eventId = idMap.get(op.eventId)!;
							op.payload = { ...op.payload, eventId: op.eventId };
						} else if (op.kind === 'delete' && idMap.has(op.eventId)) {
							op.eventId = idMap.get(op.eventId)!;
						}
					}
					await writeOfflineCalendarQueue(remaining);
				});
				synced += 1;
			} catch (err: any) {
				if (isOfflineOrTransientError(err)) {
					break;
				}
				// Non-transient error (e.g. validation 400): drop this faulty op so it doesn't poison the rest of the queue
				await runSerialized(async () => {
					const latest = await readOfflineCalendarQueue();
					await writeOfflineCalendarQueue(latest.filter((item) => item.opId !== current.opId));
				});
			}
		}

		const after = await readOfflineCalendarQueue();
		return { synced, remaining: after.length };
	})();

	try {
		return await activeFlushPromise;
	} finally {
		activeFlushPromise = null;
	}
}

export function applyOfflineQueueToLists<T extends { id: string; isQueued?: boolean }>(events: T[], queuedTasks: T[], ops: OfflineCalendarOp[]): { events: T[]; queuedTasks: T[] } {
	if (!Array.isArray(ops) || ops.length === 0) return { events, queuedTasks };
	let nextEvents = [...events];
	let nextQueued = [...queuedTasks];

	for (const op of ops) {
		if (op.kind === 'create') {
			const ev = { ...op.optimisticEvent, pendingOfflineSync: true } as unknown as T;
			nextEvents = nextEvents.filter((item) => item.id !== ev.id);
			nextQueued = nextQueued.filter((item) => item.id !== ev.id);
			if (ev.isQueued) {
				nextQueued = [ev, ...nextQueued];
			} else {
				nextEvents = [ev, ...nextEvents];
			}
		} else if (op.kind === 'update') {
			const patch = op.optimisticEvent || op.payload;
			const findAndMerge = (list: T[]): T | null => {
				const found = list.find((item) => item.id === op.eventId);
				return found ? ({ ...found, ...patch, id: op.eventId, pendingOfflineSync: true } as T) : null;
			};
			const merged = findAndMerge(nextEvents) || findAndMerge(nextQueued) || (op.optimisticEvent ? ({ ...op.optimisticEvent, id: op.eventId, pendingOfflineSync: true } as unknown as T) : null);
			if (merged) {
				nextEvents = nextEvents.filter((item) => item.id !== op.eventId);
				nextQueued = nextQueued.filter((item) => item.id !== op.eventId);
				if (merged.isQueued) {
					nextQueued = [merged, ...nextQueued];
				} else {
					nextEvents = [merged, ...nextEvents];
				}
			}
		} else if (op.kind === 'delete') {
			nextEvents = nextEvents.filter((item) => item.id !== op.eventId);
			nextQueued = nextQueued.filter((item) => item.id !== op.eventId);
		}
	}

	return { events: nextEvents, queuedTasks: nextQueued };
}

export async function saveCachedCalendarWorkspace(userKey: string, snapshot: CachedCalendarWorkspaceSnapshot): Promise<void> {
	if (!userKey) return;
	try {
		await AsyncStorage.setItem(`${CALENDAR_CACHE_KEY_PREFIX}${userKey}`, JSON.stringify(snapshot));
	} catch {}
}

export async function loadCachedCalendarWorkspace(userKey: string): Promise<CachedCalendarWorkspaceSnapshot | null> {
	if (!userKey) return null;
	try {
		const raw = await AsyncStorage.getItem(`${CALENDAR_CACHE_KEY_PREFIX}${userKey}`);
		if (!raw) return null;
		const parsed = JSON.parse(raw);
		if (!parsed || !Array.isArray(parsed.events)) return null;
		return parsed as CachedCalendarWorkspaceSnapshot;
	} catch {
		return null;
	}
}
