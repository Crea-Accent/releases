/** @format */

import { applyMobilePlanningTypeConfig, type MobilePlanningTypeInput } from './agendaColors';
import { getUserCurrentCoords } from './location';
import {
	applyOfflineQueueToLists,
	enqueueOfflineCreate,
	enqueueOfflineDelete,
	enqueueOfflineUpdate,
	flushOfflineCalendarQueue,
	isOfflineOrTransientError,
	loadCachedCalendarWorkspace,
	readOfflineCalendarQueue,
	saveCachedCalendarWorkspace,
} from './offlineQueue';

import { detectExpoPackagerLanIp, getCachedMobileMetadata, resolveMobileApiBaseUrl } from './metadata';

export interface StudioUser {
	id: string;
	userId: string;
	name: string;
	email: string;
	icon?: string;
	roleId?: string;
	roles?: string[];
	permissions?: string[];
}

export interface LinkedTargetItem {
	linkId: string;
	dossierId: string;
	dossierCode: string;
	dossierName: string;
	projectId?: string;
	projectName?: string;
	scope?: 'dossier' | 'project';
}

export interface WerkbonMemberSession {
	userId: string;
	userName?: string;
	userEmail?: string;
	travelPhase?: 'outbound' | 'on_site' | 'return_trip' | 'stopped' | string;
	startedAt?: string;
	arrivedOnSiteAt?: string;
	returnTripStartedAt?: string;
	stoppedAt?: string;
	outboundTravelMinutes?: number;
	returnTravelMinutes?: number;
	distanceKm?: number;
	workedHours?: number;
	isPaused?: boolean;
	updatedAt?: string;
}

export interface WerkbonPayload {
	isWerkbon?: boolean;
	code?: string;
	status?: string;
	workedHours?: number;
	estimatedHours?: number;
	distanceKm?: number;
	outboundTravelMinutes?: number;
	returnTravelMinutes?: number;
	travelPhase?: 'outbound' | 'on_site' | 'return_trip' | string;
	arrivedOnSiteAt?: string;
	returnTripStartedAt?: string;
	travelMemo?: string;
	memberSessions?: WerkbonMemberSession[];
	memberSession?: WerkbonMemberSession;
	driverId?: string;
	driverName?: string;
	materials?: string;
	notes?: string;
	customerSignature?: string;
	technicianIds?: string[];
	technicianNames?: string[];
	technicianEmails?: string[];
}

export interface StudioTeamMember {
	id: string;
	name: string;
	initials?: string;
	email: string;
	roleLabel?: string;
	hasOutlookConnected?: boolean;
	isCurrentUser?: boolean;
	cafcaEmployeeId?: number;
}

export interface AgendaChecklistItem {
	id: string;
	text: string;
	done: boolean;
}

export interface CalendarAttachmentItem {
	id: string;
	name: string;
	url: string;
	mimeType: string;
	kind: 'photo' | 'sketch';
	createdAt?: string;
}

export interface CalendarPenStroke {
	color: string;
	width: number;
	points: number[][];
}

export type StudioCalendarEventType = 'plaatsbezoek' | 'bespreking' | 'keuring' | 'uitvoering' | 'oplevering' | 'werkbon' | 'taak' | 'call' | 'algemeen' | 'afspraak' | string;

export interface StudioCalendarEvent {
	id: string;
	graphEventId?: string;
	subject: string;
	bodyPreview?: string;
	bodyText?: string;
	location?: string;
	startAt: string;
	endAt: string;
	isAllDay?: boolean;
	hasSpecificTime?: boolean;
	deadlineAt?: string | null;
	isCompleted?: boolean;
	completionFeedback?: string;
	isQueued?: boolean;
	estimatedDurationMinutes?: number;
	eventType?: StudioCalendarEventType;
	showAs?: 'free' | 'tentative' | 'busy' | 'oof' | 'workingElsewhere' | string;
	importance?: 'low' | 'normal' | 'high';
	isOnlineMeeting?: boolean;
	onlineMeetingUrl?: string;
	ownerId?: string;
	ownerName?: string;
	ownerEmail?: string;
	ownerIds?: string[];
	ownerNames?: string[];
	ownerEmails?: string[];
	attendees?: Array<{ name?: string; email?: string }>;
	organizer?: { name?: string; email?: string };
	categories?: string[];
	checklist?: AgendaChecklistItem[];
	isUnassigned?: boolean;
	attachments?: CalendarAttachmentItem[];
	penStrokes?: CalendarPenStroke[];
	linkedTargets?: LinkedTargetItem[];
	werkbon?: WerkbonPayload | null;
	responseStatus?: string;
	source?: 'graph' | 'studio' | 'cafca' | string;
	pendingOfflineSync?: boolean;
}

export interface StudioProjectSummary {
	id: string;
	dossierId: string;
	dossierCode: string;
	projectCode?: string;
	isCafcaProject?: boolean;
	name: string;
	subdossierLabel?: string;
	discipline?: string;
	status?: string;
	isActive?: boolean;
	description?: string;
	duotecnoVersion?: string;
	hasTrikker?: boolean;
	hasCanbus?: boolean;
	hasFloorplan?: boolean;
	fileEventCount?: number;
	timelineEventCount?: number;
	lastActivityAt?: string;
	openOrdersCount?: number;
	overdueOrdersCount?: number;
	totalOrdersCount?: number;
	mailThreadCount?: number;
	folderPath?: string;
}

export function isRealProjectSummary(p?: StudioProjectSummary | null): boolean {
	if (!p || !p.id) return false;
	const code = String(p.projectCode || '').trim();
	const sub = String(p.subdossierLabel || '')
		.trim()
		.toLowerCase();
	if (/-subdossier-\d+$/i.test(p.id) || /^subdossier\s*\d+$/i.test(sub)) {
		return false;
	}
	if (/^D\d+-\d+$/i.test(code)) {
		return false;
	}
	return Boolean(p.isCafcaProject || /^(?:P|PL|PRJ)\d+/i.test(code));
}

export function isRealDossierSummary(d?: StudioDossierSummary | null): boolean {
	if (!d || !d.id) return false;
	if (d.isStandaloneProjectContainer) return false;
	const code = String(d.dossierCode || '').trim();
	if (/^(?:P|PL|PRJ)\d+$/i.test(code)) return false;
	return true;
}

export function formatCleanProjectTitle(projectName = '', dossierName = '', clientName = ''): string {
	const raw = String(projectName || '').trim();
	if (!raw) return '';
	const parts = raw
		.split(/\s+[—–]\s+/)
		.map((s) => s.trim())
		.filter(Boolean);
	if (parts.length >= 2) {
		const left = parts[0].toLowerCase();
		const right = parts.slice(1).join(' — ');
		const dLower = String(dossierName || '')
			.trim()
			.toLowerCase();
		const cLower = String(clientName || '')
			.trim()
			.toLowerCase();
		if (right.toLowerCase() === left || (dLower && right.toLowerCase() === dLower)) {
			return parts[0];
		}
		if ((cLower && left === cLower) || (dLower && dLower.startsWith(left))) {
			return `${right} (${parts[0]})`;
		}
	}
	return raw;
}

function projectCodeSortScore(projectCode = ''): number {
	const clean = String(projectCode || '')
		.trim()
		.toUpperCase();
	const m = clean.match(/^(?:PL|PRJ|P)?(\d{4})(\d+)$/);
	if (m) {
		const year = Number(m[1]) || 0;
		const seq = Number(m[2]) || 0;
		return year * 100000 + seq;
	}
	const digits = clean.replace(/\D+/g, '');
	return Number(digits) || 0;
}

export interface FlattenedCafcaProjectItem {
	id: string;
	name: string;
	projectCode?: string;
	subdossierLabel?: string;
	discipline?: string;
	dossierId: string;
	dossierCode: string;
	dossierName: string;
	dossierAddress?: string;
	isStandaloneProject?: boolean;
}

function normalizeFuzzyText(raw: string): string {
	return String(raw || '')
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/['"`´’-]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

function isOneEditOrLess(a: string, b: string): boolean {
	if (a === b) return true;
	const la = a.length;
	const lb = b.length;
	if (Math.abs(la - lb) > 1 || la < 3 || lb < 3) return false;
	let i = 0;
	let j = 0;
	let edits = 0;
	while (i < la && j < lb) {
		if (a[i] === b[j]) {
			i++;
			j++;
		} else {
			if (++edits > 1) return false;
			if (la > lb) i++;
			else if (lb > la) j++;
			else {
				i++;
				j++;
			}
		}
	}
	return true;
}

export function computeFuzzySearchScore(rawQuery: string, haystackRaw: string): number {
	const q = normalizeFuzzyText(rawQuery);
	if (!q) return 1;
	const h = normalizeFuzzyText(haystackRaw);
	if (!h) return 0;

	if (h.includes(q)) {
		return h.startsWith(q) ? 1000 : 800;
	}

	const tokens = q.split(' ').filter(Boolean);
	const words = h.split(/[\s,.;:/()—–]+/).filter(Boolean);
	let totalScore = 0;

	for (const tok of tokens) {
		if (h.includes(tok)) {
			totalScore += words.some((w) => w.startsWith(tok)) ? 220 : 160;
			continue;
		}
		if (/\d/.test(tok)) {
			return 0;
		}
		if (tok.length >= 3 && words.some((w) => isOneEditOrLess(tok, w.slice(0, tok.length + 1)) || isOneEditOrLess(tok, w))) {
			totalScore += 90;
			continue;
		}
		if (tok.length >= 3) {
			let ti = 0;
			for (let hi = 0; hi < h.length && ti < tok.length; hi++) {
				if (h[hi] === tok[ti]) ti++;
			}
			if (ti === tok.length) {
				totalScore += 50;
				continue;
			}
		}
		return 0;
	}

	return totalScore;
}

export function extractSortedCafcaProjects(dossiers: StudioDossierSummary[]): FlattenedCafcaProjectItem[] {
	const list: FlattenedCafcaProjectItem[] = [];
	const seenIds = new Set<string>();
	for (const d of dossiers) {
		const isStandalone = !isRealDossierSummary(d);
		const dIdLower = String(d.id || '').toLowerCase();
		const dCodeUpper = String(d.dossierCode || '').toUpperCase();
		for (const p of d.projects || []) {
			if (!isRealProjectSummary(p)) continue;
			const pDosId = String(p.dossierId || '').toLowerCase();
			const pDosCode = String(p.dossierCode || '').toUpperCase();
			if (pDosId && dIdLower && pDosId !== dIdLower) continue;
			if (pDosCode && dCodeUpper && pDosCode !== dCodeUpper) continue;
			const key = `${dIdLower}::${String(p.projectCode || p.id).toUpperCase()}`;
			if (seenIds.has(key)) continue;
			seenIds.add(key);
			list.push({
				id: p.id,
				name: p.name,
				projectCode: p.projectCode,
				subdossierLabel: p.subdossierLabel,
				discipline: p.discipline,
				dossierId: d.id,
				dossierCode: isStandalone ? '' : d.dossierCode,
				dossierName: d.clientName || d.name,
				dossierAddress: p.description || d.address,
				isStandaloneProject: isStandalone,
			});
		}
	}
	list.sort((a, b) => projectCodeSortScore(b.projectCode || b.id) - projectCodeSortScore(a.projectCode || a.id));
	return list;
}

function sanitizeDossierProjects(dossiers: StudioDossierSummary[]): StudioDossierSummary[] {
	return dossiers.map((d) => {
		const dIdLower = String(d.id || '').toLowerCase();
		const dCodeUpper = String(d.dossierCode || '').toUpperCase();
		return {
			...d,
			projects: (d.projects || [])
				.filter((p) => {
					if (!isRealProjectSummary(p)) return false;
					const pDosId = String(p.dossierId || '').toLowerCase();
					const pDosCode = String(p.dossierCode || '').toUpperCase();
					if (pDosId && dIdLower && pDosId !== dIdLower) return false;
					if (pDosCode && dCodeUpper && pDosCode !== dCodeUpper) return false;
					return true;
				})
				.map((p) => ({
					...p,
					name: formatCleanProjectTitle(p.name, d.name, d.clientName),
				})),
		};
	});
}

export interface StudioDossierSummary {
	id: string;
	dossierCode: string;
	isStandaloneProjectContainer?: boolean;
	name: string;
	clientName?: string;
	address?: string;
	contractor?: string;
	architect?: string;
	status?: string;
	isActive?: boolean;
	dossierType?: string;
	unitCount?: number;
	mailThreadCount?: number;
	notes?: string;
	tags?: string[];
	contactEmails?: string[];
	projects?: StudioProjectSummary[];
	offertes?: Array<{
		id: string;
		code?: string;
		projectId?: string;
		title: string;
		amount?: number;
		amountExVat?: number;
		status?: string;
		statusLabel?: string;
		discipline?: string;
		fileName?: string;
		createdAt?: string;
		date?: string;
		updatedAt?: string;
	}>;
	werkbonnen?: Array<{
		id: string;
		projectId?: string;
		code?: string;
		title: string;
		status?: string;
		date?: string;
		technician?: string;
	}>;
	casambiNetworks?: Array<{
		scopeId: string;
		networkName?: string;
		networkId?: string;
		adminEmail?: string;
		notes?: string;
		updatedAt?: string;
	}>;
	lastActivityAt?: string;
}

export interface StudioTimelineEvent {
	id: string;
	dossierId: string;
	dossierCode?: string;
	projectId?: string;
	projectName?: string;
	scope?: 'dossier' | 'project' | 'multi';
	category: 'mail' | 'schema' | 'duotecno' | 'offerte' | 'ticket' | 'file' | 'change' | 'note' | 'werkbon' | 'agenda' | string;
	title: string;
	description?: string;
	actorName?: string;
	actorEmail?: string;
	actorRole?: string;
	newStatus?: string;
	occurredAt: string;
	metadata?: Record<string, any>;
}

export interface StudioDossierDetail {
	dossier: StudioDossierSummary;
	projects: StudioProjectSummary[];
	masterTimeline: StudioTimelineEvent[];
	projectTimelines: Record<string, StudioTimelineEvent[]>;
	mailThreads: Array<{
		id: string;
		subject: string;
		snippet?: string;
		lastMessageAt?: string;
		messageCount?: number;
		messages?: Array<{
			id: string;
			subject: string;
			from?: { name?: string; email?: string };
			to?: Array<{ name?: string; email?: string }>;
			bodyPreview?: string;
			bodyText?: string;
			sentAt: string;
			direction?: 'inbound' | 'outbound';
		}>;
	}>;
}

export interface StudioMailMessage {
	graphMessageId: string;
	internetMessageId?: string;
	conversationId: string;
	subject: string;
	from: { name: string; email: string };
	to: Array<{ name: string; email: string }>;
	cc?: Array<{ name: string; email: string }>;
	bodyPreview: string;
	bodyText?: string;
	bodyHtml?: string;
	hasAttachments?: boolean;
	attachments?: Array<{ id?: string; name: string; size?: number; contentType?: string }>;
	sentAt: string;
	isRead: boolean;
	folder?: string;
	categories?: string[];
	threadMessages?: StudioMailMessage[];
	linkedThread?: {
		threadId: string;
		dossierId: string;
		projectId?: string;
		projectName?: string;
		dossierCode?: string;
		links?: LinkedTargetItem[];
	} | null;
	suggestions?: Array<{
		dossierId: string;
		dossierCode: string;
		dossierName: string;
		projectId?: string;
		projectName?: string;
		reason?: string;
	}>;
}

const CLOUD_FALLBACK_BASE = 'https://api.crea-accent.app';

export interface NetworkDebugAttempt {
	url: string;
	ok: boolean;
	status?: number;
	elapsedMs: number;
	preview?: string;
	error?: string;
}

export interface NetworkDebugEntry {
	id: string;
	timestamp: number;
	method: string;
	path: string;
	detectedIp: string | null;
	bases: string[];
	attempts: NetworkDebugAttempt[];
	finalUrl?: string;
	finalOk?: boolean;
}

const MAX_NETWORK_DEBUG_LOGS = 60;
let networkDebugLogs: NetworkDebugEntry[] = [];
const networkDebugListeners = new Set<() => void>();

function notifyNetworkDebugListeners() {
	for (const cb of networkDebugListeners) {
		try {
			cb();
		} catch {}
	}
}

export function getNetworkDebugLogs(): NetworkDebugEntry[] {
	return networkDebugLogs;
}

try {
	(globalThis as any).__CREA_DEV_LOGS__ = getNetworkDebugLogs;
} catch {}

export function clearNetworkDebugLogs(): void {
	networkDebugLogs = [];
	notifyNetworkDebugListeners();
}

export function subscribeNetworkDebugLogs(cb: () => void): () => void {
	networkDebugListeners.add(cb);
	return () => {
		networkDebugListeners.delete(cb);
	};
}

function recordNetworkDebugStart(method: string, path: string, bases: string[]): string | null {
	if (!getCachedMobileMetadata().debug) return null;
	const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
	const entry: NetworkDebugEntry = {
		id,
		timestamp: Date.now(),
		method: method.toUpperCase(),
		path,
		detectedIp: detectExpoPackagerLanIp(),
		bases,
		attempts: [],
	};
	networkDebugLogs = [entry, ...networkDebugLogs].slice(0, MAX_NETWORK_DEBUG_LOGS);
	notifyNetworkDebugListeners();
	return id;
}

function recordNetworkDebugAttempt(id: string | null, attempt: NetworkDebugAttempt, markFinal?: boolean): void {
	if (!id) return;
	console.log(
		`[DEV-NET] ${attempt.ok ? `HTTP ${attempt.status}` : attempt.status ? `HTTP ${attempt.status}` : 'ERR'} (${attempt.elapsedMs}ms) ${attempt.url}${attempt.error ? ` | ${attempt.error}` : ''}`
	);
	networkDebugLogs = networkDebugLogs.map((entry) => {
		if (entry.id !== id) return entry;
		return {
			...entry,
			attempts: [...entry.attempts, attempt],
			...(markFinal ? { finalUrl: attempt.url, finalOk: attempt.ok } : {}),
		};
	});
	notifyNetworkDebugListeners();
}

function resolvePreferredApiBases(domainOverride?: string): string[] {
	const meta = getCachedMobileMetadata();
	const detectedIp = detectExpoPackagerLanIp();
	const primaryLanHosts = Array.from(new Set([detectedIp, meta.lanHost].filter((h): h is string => Boolean(h && h.trim()))));
	const configuredBase = resolveMobileApiBaseUrl(domainOverride);
	const bases: string[] = [];
	for (const host of primaryLanHosts) {
		const u1 = `http://${host}:4001`;
		if (!bases.includes(u1)) bases.push(u1);
	}
	if (configuredBase.startsWith('https://account.')) {
		const apiVariant = configuredBase.replace('https://account.', 'https://api.');
		if (!bases.includes(apiVariant)) bases.push(apiVariant);
	} else if (!bases.includes(configuredBase)) {
		bases.push(configuredBase);
	}
	if (!bases.includes(CLOUD_FALLBACK_BASE)) {
		bases.push(CLOUD_FALLBACK_BASE);
	}
	return bases;
}

async function fetchStudioJson<T>(path: string, init?: RequestInit & { timeoutMs?: number }, domainOverride?: string): Promise<T> {
	const bases = resolvePreferredApiBases(domainOverride);
	const cleanPath = path.startsWith('/') ? path : `/${path}`;
	const { timeoutMs: customTimeoutMs, ...fetchInit } = init || {};

	const meta = getCachedMobileMetadata();
	const activeMobileActor = String(meta?.activeUserEmail || meta?.activeUserId || '').trim();
	const headers: Record<string, string> = {
		Accept: 'application/json',
		'Content-Type': 'application/json',
		...(activeMobileActor ? { Authorization: `Bearer ca_usr_${activeMobileActor}` } : {}),
		...((fetchInit?.headers as Record<string, string>) || {}),
	};

	const debugId = recordNetworkDebugStart(String(fetchInit?.method || 'GET'), cleanPath, bases);

	let lastErr: any = null;
	for (let i = 0; i < bases.length; i++) {
		const base = bases[i];
		const isLast = i === bases.length - 1;
		const isDevLan = Boolean(typeof __DEV__ !== 'undefined' && __DEV__ && base.startsWith('http://'));
		const timeoutMs = customTimeoutMs ?? (isDevLan ? 60000 : base.startsWith('http://') ? 12000 : 25000);
		const targetUrl = `${base}${cleanPath}`;
		const startedAt = Date.now();
		try {
			const controller = new AbortController();
			const timeout = setTimeout(() => controller.abort(), timeoutMs);
			const res = await fetch(targetUrl, {
				...fetchInit,
				headers,
				signal: controller.signal,
			});
			clearTimeout(timeout);
			const rawText = await res.text();
			const elapsedMs = Date.now() - startedAt;
			let parsedJson: any = null;
			try {
				parsedJson = rawText ? JSON.parse(rawText) : {};
			} catch {
				parsedJson = null;
			}
			if (res.ok && parsedJson !== null) {
				recordNetworkDebugAttempt(debugId, { url: targetUrl, ok: true, status: res.status, elapsedMs, preview: rawText.slice(0, 260) }, true);
				return parsedJson as T;
			}
			const willRetry = !isLast && (res.status >= 502 || parsedJson === null);
			recordNetworkDebugAttempt(debugId, { url: targetUrl, ok: false, status: res.status, elapsedMs, preview: rawText.slice(0, 200) }, !willRetry);
			if (willRetry) {
				continue;
			}
			const fallbackMsg = parsedJson?.error || parsedJson?.message || (parsedJson === null ? `Ongeldig serverantwoord (HTTP ${res.status} van ${base})` : `HTTP ${res.status} (${base})`);
			const httpErr: any = new Error(fallbackMsg);
			httpErr.status = res.status;
			throw httpErr;
		} catch (err: any) {
			const elapsedMs = Date.now() - startedAt;
			if (!err?.status) {
				recordNetworkDebugAttempt(debugId, { url: targetUrl, ok: false, elapsedMs, error: `${err?.name || 'Error'}: ${err?.message || String(err)}` }, isLast);
			}
			lastErr = err;
			if (!isLast) {
				continue;
			}
		}
	}
	throw lastErr || new Error('Verbinding met Studio API mislukt');
}

export interface LoginAccountLookupResult {
	exists: boolean;
	data?: {
		identifier: string;
		displayName: string;
		firstName: string;
		email: string;
		avatar?: string;
	};
}

export async function lookupLoginAccount(identifier: string, domain?: string): Promise<LoginAccountLookupResult> {
	return fetchStudioJson<LoginAccountLookupResult>(
		'/secure/auth/verify',
		{
			method: 'POST',
			body: JSON.stringify({ action: 'lookup', email: identifier.trim() }),
		},
		domain
	);
}

export async function loginWithEmailPassword(email: string, password: string, domain?: string): Promise<StudioUser> {
	const res = await fetchStudioJson<{ data?: StudioUser; error?: string }>(
		'/secure/auth/verify',
		{
			method: 'POST',
			body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
		},
		domain
	);
	if (!res?.data) {
		throw new Error(res?.error || 'Ongeldige inloggegevens');
	}
	return res.data;
}

export async function fetchUserAppearance(userIdOrEmail: string, domain?: string): Promise<{ theme?: 'system' | 'dark' | 'light'; accent?: string } | null> {
	const key = String(userIdOrEmail || '').trim();
	if (!key) return null;
	try {
		const res = await fetchStudioJson<{ appearance?: { theme?: 'system' | 'dark' | 'light'; accent?: string } }>(`/secure/users/${encodeURIComponent(key)}`, undefined, domain);
		return res?.appearance || null;
	} catch {
		return null;
	}
}

export async function saveUserAppearance(userIdOrEmail: string, appearance: { theme?: 'system' | 'dark' | 'light'; accent?: string }, domain?: string): Promise<void> {
	const key = String(userIdOrEmail || '').trim();
	if (!key) return;
	try {
		await fetchStudioJson(
			`/secure/users/${encodeURIComponent(key)}`,
			{
				method: 'PATCH',
				body: JSON.stringify({
					appearance: {
						...appearance,
						clientSync: true,
					},
				}),
			},
			domain
		);
	} catch {}
}

function cleanPersonName(raw = ''): string {
	return String(raw || '')
		.replace(/\b(?:crea[\s-]*accent|bvba|bv)\b/gi, '')
		.replace(/\s+/g, ' ')
		.trim()
		.toLowerCase();
}

export function doesEventBelongToLoggedInUser(ev: StudioCalendarEvent, user: { userId?: string; userEmail?: string; userName?: string }, teamMembers: StudioTeamMember[] = []): boolean {
	const rawEmail = String(user.userEmail || '')
		.trim()
		.toLowerCase();
	const rawId = String(user.userId || '').trim();
	const rawName = cleanPersonName(user.userName);

	const matchedMember =
		teamMembers.find((m) => (rawEmail && m.email?.toLowerCase() === rawEmail) || (rawId && m.id === rawId) || (rawName && cleanPersonName(m.name) === rawName)) ||
		teamMembers.find((m) => m.isCurrentUser);

	const targetIds = new Set([rawId, matchedMember?.id || ''].filter(Boolean));
	const targetEmails = new Set([rawEmail, matchedMember?.email?.toLowerCase() || ''].filter(Boolean));
	const targetNames = new Set([rawName, cleanPersonName(matchedMember?.name)].filter(Boolean));
	const targetFirstNames = new Set(
		Array.from(targetNames)
			.map((n) => n.split(/\s+/)[0] || '')
			.filter((f) => f.length >= 3)
	);

	if (ev.isQueued && (ev.isUnassigned || (!ev.ownerId && !ev.ownerEmail && !(ev.ownerIds || []).length))) {
		return true;
	}

	if (targetIds.size === 0 && targetEmails.size === 0 && targetNames.size === 0) {
		return true;
	}

	if (ev.ownerId && targetIds.has(ev.ownerId)) return true;
	if (ev.ownerEmail && targetEmails.has(ev.ownerEmail.toLowerCase())) return true;
	if (ev.ownerName) {
		const cleanedOwner = cleanPersonName(ev.ownerName);
		if (targetNames.has(cleanedOwner)) return true;
		const ownerParts = ev.ownerName.split(',').map((s) => cleanPersonName(s));
		for (const part of ownerParts) {
			if (targetNames.has(part)) return true;
			const first = part.split(/\s+/)[0] || '';
			if (first && targetFirstNames.has(first)) return true;
		}
	}

	if ((ev.ownerIds || []).some((id) => targetIds.has(id))) return true;
	if ((ev.ownerEmails || []).some((em) => targetEmails.has(em.toLowerCase()))) return true;
	if (
		(ev.ownerNames || []).some((nm) => {
			const c = cleanPersonName(nm);
			const f = c.split(/\s+/)[0] || '';
			return targetNames.has(c) || (Boolean(f) && targetFirstNames.has(f));
		})
	) {
		return true;
	}

	if (ev.werkbon) {
		if ((ev.werkbon.technicianIds || []).some((id) => targetIds.has(id))) return true;
		if ((ev.werkbon.technicianEmails || []).some((em) => targetEmails.has(em.toLowerCase()))) return true;
		if (
			(ev.werkbon.technicianNames || []).some((nm) => {
				const c = cleanPersonName(nm);
				const f = c.split(/\s+/)[0] || '';
				return targetNames.has(c) || (Boolean(f) && targetFirstNames.has(f));
			})
		) {
			return true;
		}
	}

	if ((ev.attendees || []).some((att) => att.email && targetEmails.has(att.email.toLowerCase()))) {
		return true;
	}

	return false;
}

export async function fetchCalendarTypes(domain?: string): Promise<MobilePlanningTypeInput[] | null> {
	try {
		const data = await fetchStudioJson<{ types?: MobilePlanningTypeInput[] }>('/secure/calendar/types', undefined, domain);
		if (Array.isArray(data?.types)) {
			applyMobilePlanningTypeConfig(data.types);
			return data.types;
		}
	} catch {}
	return null;
}

export async function flushCalendarOfflineQueue(domain?: string): Promise<{ synced: number; remaining: number }> {
	return flushOfflineCalendarQueue(
		{
			uploadAttachment: async (payload, d) => {
				const res = await fetchStudioJson<{ attachment: CalendarAttachmentItem }>('/secure/calendar/attachments', { method: 'POST', body: JSON.stringify(payload) }, d);
				return res.attachment;
			},
			createEvent: async (payload, d) => {
				const res = await fetchStudioJson<{ event: StudioCalendarEvent }>('/secure/calendar/events', { method: 'POST', body: JSON.stringify(payload) }, d);
				return res.event;
			},
			updateEvent: async (payload, d) => {
				const res = await fetchStudioJson<{ event: StudioCalendarEvent }>('/secure/calendar/events', { method: 'PATCH', body: JSON.stringify(payload) }, d);
				return res.event;
			},
			deleteEvent: async (eventId, graphEventId, userId, d) => {
				const qs = new URLSearchParams({ eventId });
				if (graphEventId) qs.set('graphEventId', graphEventId);
				if (userId) qs.set('userId', userId);
				await fetchStudioJson(`/secure/calendar/events?${qs.toString()}`, { method: 'DELETE' }, d);
				return true;
			},
		},
		domain
	);
}

export async function fetchCalendarWorkspace(params?: {
	userId?: string;
	userEmail?: string;
	userName?: string;
	startIso?: string;
	endIso?: string;
	dossierId?: string;
	search?: string;
	domain?: string;
}): Promise<{
	events: StudioCalendarEvent[];
	queuedTasks: StudioCalendarEvent[];
	teamMembers: StudioTeamMember[];
	dossiers: StudioDossierSummary[];
	activeTimer?: any | null;
	planningTypes?: MobilePlanningTypeInput[];
}> {
	const cacheUserKey = String(params?.userEmail || params?.userId || '')
		.trim()
		.toLowerCase();
	await flushCalendarOfflineQueue(params?.domain).catch(() => ({ synced: 0, remaining: 0 }));

	const qs = new URLSearchParams();
	const effectiveUserParam = params?.userEmail || params?.userId || '';
	if (effectiveUserParam) qs.set('userId', effectiveUserParam);
	if (params?.startIso) qs.set('start', params.startIso);
	if (params?.endIso) qs.set('end', params.endIso);
	if (params?.dossierId) qs.set('dossierId', params.dossierId);
	if (params?.search) qs.set('search', params.search);
	const query = qs.toString() ? `?${qs.toString()}` : '';

	try {
		const data = await fetchStudioJson<{
			events?: StudioCalendarEvent[];
			queuedTasks?: StudioCalendarEvent[];
			teamMembers?: StudioTeamMember[];
			dossiers?: StudioDossierSummary[];
			activeTimer?: any | null;
			planningTypes?: MobilePlanningTypeInput[];
		}>(`/secure/calendar/events${query}`, undefined, params?.domain);

		if (Array.isArray(data?.planningTypes)) {
			applyMobilePlanningTypeConfig(data.planningTypes);
		}

		const rawEvents = Array.isArray(data?.events) ? data.events : [];
		const rawQueued = Array.isArray(data?.queuedTasks) ? data.queuedTasks : [];
		const teamMembers = Array.isArray(data?.teamMembers) ? data.teamMembers : [];
		const userFilter = {
			userId: params?.userId,
			userEmail: params?.userEmail,
			userName: params?.userName,
		};

		const filteredEvents = rawEvents.filter((ev) => doesEventBelongToLoggedInUser(ev, userFilter, teamMembers));
		const filteredQueued = rawQueued.filter((ev) => doesEventBelongToLoggedInUser(ev, userFilter, teamMembers));
		const sanitizedDossiers = sanitizeDossierProjects(Array.isArray(data?.dossiers) ? data.dossiers : []);

		if (cacheUserKey) {
			void saveCachedCalendarWorkspace(cacheUserKey, {
				events: filteredEvents,
				queuedTasks: filteredQueued,
				teamMembers,
				dossiers: sanitizedDossiers,
				planningTypes: Array.isArray(data?.planningTypes) ? data.planningTypes : undefined,
				updatedAt: Date.now(),
			});
		}

		const pendingOps = await readOfflineCalendarQueue();
		const merged = applyOfflineQueueToLists(filteredEvents, filteredQueued, pendingOps);

		return {
			events: merged.events,
			queuedTasks: merged.queuedTasks,
			teamMembers,
			dossiers: sanitizedDossiers,
			activeTimer: data?.activeTimer !== undefined ? data.activeTimer : undefined,
			planningTypes: Array.isArray(data?.planningTypes) ? data.planningTypes : undefined,
		};
	} catch (err: any) {
		if (isOfflineOrTransientError(err) && cacheUserKey) {
			const cached = await loadCachedCalendarWorkspace(cacheUserKey);
			if (cached) {
				if (Array.isArray(cached.planningTypes)) {
					applyMobilePlanningTypeConfig(cached.planningTypes);
				}
				const pendingOps = await readOfflineCalendarQueue();
				const merged = applyOfflineQueueToLists<StudioCalendarEvent>(cached.events, cached.queuedTasks, pendingOps);
				return {
					events: merged.events,
					queuedTasks: merged.queuedTasks,
					teamMembers: cached.teamMembers || [],
					dossiers: cached.dossiers || [],
					planningTypes: cached.planningTypes,
				};
			}
		}
		throw err;
	}
}

export async function syncActiveWerkbonTimerToServer(userId: string, activeTimer: any | null, domain?: string): Promise<void> {
	try {
		let payloadTimer = activeTimer;
		if (activeTimer && activeTimer.eventId) {
			const coords = await getUserCurrentCoords(true).catch(() => null);
			if (coords && typeof coords.lat === 'number' && typeof coords.lon === 'number') {
				payloadTimer = { ...activeTimer, lat: coords.lat, lng: coords.lon };
			}
		}
		await fetchStudioJson(
			'/secure/calendar/events',
			{
				method: 'PATCH',
				body: JSON.stringify({
					action: 'syncTimer',
					userId,
					activeTimer: payloadTimer,
				}),
			},
			domain
		);
	} catch {}
}

export async function createCalendarItem(
	payload: {
		userId?: string;
		subject: string;
		eventType: StudioCalendarEventType;
		location?: string;
		bodyText?: string;
		startAt: string;
		endAt: string;
		isAllDay?: boolean;
		hasSpecificTime?: boolean;
		deadlineAt?: string | null;
		isQueued?: boolean;
		syncToOutlook?: boolean;
		showAs?: string;
		importance?: 'low' | 'normal' | 'high';
		isOnlineMeeting?: boolean;
		ownerId?: string;
		technicianIds?: string[];
		checklist?: AgendaChecklistItem[];
		isUnassigned?: boolean;
		attachments?: CalendarAttachmentItem[];
		penStrokes?: CalendarPenStroke[];
		categories?: string[];
		dossierId?: string;
		projectId?: string;
		targets?: Array<{ dossierId: string; projectId?: string }>;
		isWerkbon?: boolean;
		werkbon?: Partial<WerkbonPayload>;
	},
	domain?: string
): Promise<StudioCalendarEvent> {
	try {
		const res = await fetchStudioJson<{ event: StudioCalendarEvent }>(
			'/secure/calendar/events',
			{
				method: 'POST',
				body: JSON.stringify(payload),
			},
			domain
		);
		return res.event;
	} catch (err: any) {
		if (!isOfflineOrTransientError(err)) throw err;
		const localId = `offline-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
		const optimisticEvent: StudioCalendarEvent = {
			id: localId,
			subject: payload.subject,
			bodyText: payload.bodyText || '',
			bodyPreview: payload.bodyText || '',
			location: payload.location || '',
			startAt: payload.startAt,
			endAt: payload.endAt,
			isAllDay: payload.isAllDay ?? false,
			hasSpecificTime: payload.hasSpecificTime ?? true,
			deadlineAt: payload.deadlineAt ?? null,
			isQueued: payload.isQueued ?? false,
			isCompleted: false,
			eventType: payload.eventType,
			ownerId: payload.ownerId,
			checklist: payload.checklist || [],
			isUnassigned: payload.isUnassigned ?? false,
			attachments: payload.attachments || [],
			penStrokes: payload.penStrokes || [],
			categories: payload.categories || [],
			werkbon: payload.werkbon ? (payload.werkbon as WerkbonPayload) : undefined,
			source: 'studio',
			pendingOfflineSync: true,
		};
		await enqueueOfflineCreate(payload, optimisticEvent, domain);
		return optimisticEvent;
	}
}

export async function uploadCalendarAttachment(
	payload: {
		base64: string;
		name?: string;
		mimeType?: string;
		kind?: 'photo' | 'sketch';
		dossierId?: string;
		projectId?: string;
		eventDate?: string;
		actorName?: string;
		actorEmail?: string;
	},
	domain?: string
): Promise<CalendarAttachmentItem> {
	try {
		const res = await fetchStudioJson<{ attachment: CalendarAttachmentItem }>(
			'/secure/calendar/attachments',
			{
				method: 'POST',
				body: JSON.stringify(payload),
			},
			domain
		);
		return res.attachment;
	} catch (err: any) {
		if (!isOfflineOrTransientError(err)) throw err;
		const mimeType = payload.mimeType || 'image/jpeg';
		return {
			id: `offline-att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
			name: payload.name || `werf-${Date.now()}.jpg`,
			mimeType,
			kind: payload.kind === 'sketch' ? 'sketch' : 'photo',
			url: `data:${mimeType};base64,${payload.base64}`,
			createdAt: new Date().toISOString(),
		};
	}
}

export async function attachSketchToDossierTimeline(
	params: {
		dossierId: string;
		projectId?: string;
		title: string;
		attachment: CalendarAttachmentItem;
		actorName?: string;
	},
	domain?: string
): Promise<void> {
	try {
		await fetchStudioJson(
			`/secure/dossiers/${encodeURIComponent(params.dossierId)}`,
			{
				method: 'POST',
				body: JSON.stringify({
					dossierId: params.dossierId,
					projectId: params.projectId || '',
					category: 'sketch',
					title: `Schets toegevoegd: ${params.title || params.attachment.name}`,
					description: `Tekening opgeslagen als bijlage (${params.attachment.name}).`,
					actorName: params.actorName,
					metadata: {
						attachment: params.attachment,
					},
				}),
			},
			domain
		);
	} catch {}
}

export async function updateCalendarItem(
	payload: {
		eventId: string;
		graphEventId?: string;
		userId?: string;
		action?: 'update' | 'addLink' | 'removeLink' | 'rsvp';
		subject?: string;
		location?: string;
		bodyText?: string;
		startAt?: string;
		endAt?: string;
		isAllDay?: boolean;
		hasSpecificTime?: boolean;
		deadlineAt?: string | null;
		isQueued?: boolean;
		syncToOutlook?: boolean;
		isCompleted?: boolean;
		completionFeedback?: string;
		eventType?: string;
		showAs?: string;
		importance?: 'low' | 'normal' | 'high';
		isOnlineMeeting?: boolean;
		ownerId?: string;
		technicianIds?: string[];
		checklist?: AgendaChecklistItem[];
		isUnassigned?: boolean;
		attachments?: CalendarAttachmentItem[];
		penStrokes?: CalendarPenStroke[];
		categories?: string[];
		dossierId?: string;
		projectId?: string;
		targets?: Array<{ dossierId: string; projectId?: string }>;
		linkId?: string;
		response?: 'accept' | 'tentativelyAccept' | 'decline';
		isWerkbon?: boolean;
		werkbon?: Partial<WerkbonPayload>;
		eventSnapshot?: Partial<StudioCalendarEvent>;
	},
	domain?: string
): Promise<StudioCalendarEvent> {
	const buildOptimisticUpdated = (): StudioCalendarEvent => {
		const snap = (payload.eventSnapshot || {}) as Partial<StudioCalendarEvent>;
		return {
			...snap,
			id: payload.eventId,
			graphEventId: payload.graphEventId ?? snap.graphEventId,
			subject: payload.subject ?? snap.subject ?? 'Afspraak',
			bodyText: payload.bodyText ?? snap.bodyText,
			location: payload.location ?? snap.location,
			startAt: payload.startAt ?? snap.startAt ?? new Date().toISOString(),
			endAt: payload.endAt ?? snap.endAt ?? new Date().toISOString(),
			isAllDay: payload.isAllDay ?? snap.isAllDay,
			hasSpecificTime: payload.hasSpecificTime ?? snap.hasSpecificTime,
			deadlineAt: payload.deadlineAt !== undefined ? payload.deadlineAt : snap.deadlineAt,
			isQueued: payload.isQueued ?? snap.isQueued,
			isCompleted: payload.isCompleted ?? snap.isCompleted,
			completionFeedback: payload.completionFeedback ?? snap.completionFeedback,
			eventType: payload.eventType ?? snap.eventType,
			ownerId: payload.ownerId ?? snap.ownerId,
			checklist: payload.checklist ?? snap.checklist,
			isUnassigned: payload.isUnassigned ?? snap.isUnassigned,
			attachments: payload.attachments ?? snap.attachments,
			penStrokes: payload.penStrokes ?? snap.penStrokes,
			categories: payload.categories ?? snap.categories,
			werkbon: payload.werkbon ? ({ ...(snap.werkbon || {}), ...payload.werkbon } as WerkbonPayload) : snap.werkbon,
			pendingOfflineSync: true,
		};
	};

	if (String(payload.eventId || '').startsWith('offline-')) {
		const optimistic = buildOptimisticUpdated();
		await enqueueOfflineUpdate(payload.eventId, payload, optimistic, domain);
		void flushCalendarOfflineQueue(domain);
		return optimistic;
	}

	try {
		const res = await fetchStudioJson<{ event: StudioCalendarEvent }>(
			'/secure/calendar/events',
			{
				method: 'PATCH',
				body: JSON.stringify(payload),
			},
			domain
		);
		return res.event;
	} catch (err: any) {
		if (!isOfflineOrTransientError(err)) throw err;
		const optimistic = buildOptimisticUpdated();
		await enqueueOfflineUpdate(payload.eventId, payload, optimistic, domain);
		return optimistic;
	}
}

export async function deleteCalendarItem(eventId: string, graphEventId?: string, userId?: string, domain?: string): Promise<boolean> {
	if (String(eventId || '').startsWith('offline-')) {
		await enqueueOfflineDelete(eventId, graphEventId, userId, domain);
		return true;
	}

	try {
		const qs = new URLSearchParams({ eventId });
		if (graphEventId) qs.set('graphEventId', graphEventId);
		if (userId) qs.set('userId', userId);
		await fetchStudioJson(`/secure/calendar/events?${qs.toString()}`, { method: 'DELETE' }, domain);
		return true;
	} catch (err: any) {
		if (!isOfflineOrTransientError(err)) throw err;
		await enqueueOfflineDelete(eventId, graphEventId, userId, domain);
		return true;
	}
}

export function normalizeMobileFuzzyText(raw: string): string {
	return String(raw || '')
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/['"`´’-]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

function mobileEditDistance(a: string, b: string): number {
	const la = a.length;
	const lb = b.length;
	if (a === b) return 0;
	if (la === 0) return lb;
	if (lb === 0) return la;
	const dp: number[][] = Array.from({ length: la + 1 }, () => Array(lb + 1).fill(0));
	for (let i = 0; i <= la; i++) dp[i][0] = i;
	for (let j = 0; j <= lb; j++) dp[0][j] = j;
	for (let i = 1; i <= la; i++) {
		for (let j = 1; j <= lb; j++) {
			const cost = a[i - 1] === b[j - 1] ? 0 : 1;
			let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
			if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
				val = Math.min(val, dp[i - 2][j - 2] + 1);
			}
			dp[i][j] = val;
		}
	}
	return dp[la][lb];
}

export function computeMobileFuzzyScore(rawQuery: string, haystackRaw: string): number {
	const q = normalizeMobileFuzzyText(rawQuery);
	if (!q) return 1;
	const h = normalizeMobileFuzzyText(haystackRaw);
	if (!h) return 0;
	if (h.includes(q)) return h.startsWith(q) ? 1000 : 800;

	const tokens = q.split(' ').filter(Boolean);
	const words = h.split(/[\s,.;:/()—–•·|]+/).filter(Boolean);
	let score = 0;

	for (const tok of tokens) {
		if (h.includes(tok)) {
			score += words.some((w) => w.startsWith(tok)) ? 220 : 160;
			continue;
		}
		if (tok.length >= 3) {
			const maxEdits = tok.length >= 6 ? 2 : 1;
			const fuzzyWordMatch = words.some((w) => {
				if (w.length < 3) return false;
				const prefix = w.slice(0, tok.length + maxEdits);
				return (
					(Math.abs(tok.length - prefix.length) <= maxEdits && mobileEditDistance(tok, prefix) <= maxEdits) ||
					(Math.abs(tok.length - w.length) <= maxEdits && mobileEditDistance(tok, w) <= maxEdits)
				);
			});
			if (fuzzyWordMatch) {
				score += 90;
				continue;
			}
			let ti = 0;
			for (let hi = 0; hi < h.length && ti < tok.length; hi++) {
				if (h[hi] === tok[ti]) ti++;
			}
			if (ti === tok.length) {
				score += 50;
				continue;
			}
		}
		return 0;
	}
	return score;
}

export function buildMobileDossierSearchKeywords(d: Partial<StudioDossierSummary> | null | undefined): string {
	if (!d) return '';
	const raw = d as Partial<StudioDossierSummary> & { contactPersons?: Array<{ name?: string; email?: string; phone?: string; company?: string }>; notes?: string };
	const contactParts = (raw.contactPersons || []).flatMap((c) => [c.name, c.email, c.phone, c.company]);
	const projectParts = (raw.projects || []).flatMap((p) => [p.projectCode, p.name, p.subdossierLabel, p.discipline]);
	return [raw.dossierCode, raw.name, raw.clientName, raw.address, raw.contractor, raw.architect, ...(raw.contactEmails || []), ...contactParts, ...(raw.tags || []), raw.notes, ...projectParts]
		.filter(Boolean)
		.join(' ');
}

export function buildMobileProjectSearchKeywords(
	p: Partial<StudioProjectSummary> & { dossierName?: string; dossierAddress?: string; clientName?: string; contactEmails?: string[] },
	parentDossier?: Partial<StudioDossierSummary> | null
): string {
	return [
		p.projectCode,
		p.name,
		p.subdossierLabel,
		p.discipline,
		p.description,
		...(p.contactEmails || []),
		p.dossierCode || parentDossier?.dossierCode,
		p.dossierName || parentDossier?.name,
		p.dossierAddress || parentDossier?.address,
		p.clientName || parentDossier?.clientName,
		parentDossier ? buildMobileDossierSearchKeywords(parentDossier) : '',
	]
		.filter(Boolean)
		.join(' ');
}

export async function fetchAllDossiers(domain?: string, options?: { search?: string; limit?: number; activeOnly?: boolean }): Promise<StudioDossierSummary[]> {
	const qs = new URLSearchParams();
	const q = String(options?.search || '').trim();
	qs.set('excludeStandalone', '1');
	if (options?.activeOnly) {
		qs.set('activeOnly', '1');
	}
	if (q) {
		qs.set('search', q);
		qs.set('limit', String(options?.limit || 250));
	} else {
		qs.set('limit', String(options?.limit || 100));
	}
	const res = await fetchStudioJson<{ dossiers?: StudioDossierSummary[]; data?: StudioDossierSummary[] }>(`/secure/dossiers?${qs.toString()}`, undefined, domain);
	const list = Array.isArray(res?.dossiers) ? res.dossiers : Array.isArray(res?.data) ? res.data : [];
	const cleaned = sanitizeDossierProjects(list);
	return options?.activeOnly ? cleaned.filter((d) => d.isActive !== false) : cleaned;
}

export interface PlaceAutocompletePrediction {
	placeId: string;
	description: string;
}

export async function fetchPlaceAutocomplete(query: string, domain?: string): Promise<PlaceAutocompletePrediction[]> {
	const clean = String(query || '').trim();
	if (clean.length < 2) return [];
	try {
		const res = await fetchStudioJson<{ predictions?: PlaceAutocompletePrediction[] }>(`/secure/places?q=${encodeURIComponent(clean)}`, undefined, domain);
		return Array.isArray(res?.predictions) ? res.predictions : [];
	} catch {
		return [];
	}
}

export async function fetchDossierDetail(dossierId: string, userId?: string, domain?: string): Promise<StudioDossierDetail> {
	const qs = userId ? `?userId=${encodeURIComponent(userId)}` : '';
	const res = await fetchStudioJson<any>(`/secure/dossiers/${encodeURIComponent(dossierId)}${qs}`, undefined, domain);
	const payload = res?.data || res;
	return {
		dossier: payload?.dossier || payload,
		projects: Array.isArray(payload?.projects) ? payload.projects : Array.isArray(payload?.dossier?.projects) ? payload.dossier.projects : [],
		masterTimeline: Array.isArray(payload?.masterTimeline) ? payload.masterTimeline : [],
		projectTimelines: payload?.projectTimelines || {},
		mailThreads: Array.isArray(payload?.mailThreads) ? payload.mailThreads : [],
	};
}

export async function createDossierOrSubproject(
	payload: {
		mode: 'dossier' | 'project';
		dossierId?: string;
		dossierCode?: string;
		name: string;
		clientName?: string;
		address?: string;
		contractor?: string;
		architect?: string;
		discipline?: string;
		subdossierLabel?: string;
		description?: string;
		actorName?: string;
		actorEmail?: string;
	},
	domain?: string
): Promise<any> {
	return fetchStudioJson(
		'/secure/dossiers',
		{
			method: 'POST',
			body: JSON.stringify(payload),
		},
		domain
	);
}

export async function logDossierTimelineUpdate(
	dossierId: string,
	payload: {
		projectId?: string;
		category: 'change' | 'note' | 'werkbon' | 'schema' | 'duotecno' | 'offerte' | 'agenda';
		title: string;
		description?: string;
		newStatus?: string;
		actorName?: string;
		actorEmail?: string;
		metadata?: Record<string, any>;
	},
	domain?: string
): Promise<StudioTimelineEvent> {
	const res = await fetchStudioJson<{ event: StudioTimelineEvent }>(
		`/secure/dossiers/${encodeURIComponent(dossierId)}`,
		{
			method: 'POST',
			body: JSON.stringify({
				dossierId,
				...payload,
			}),
		},
		domain
	);
	return res.event;
}

export async function fetchMailboxMessages(params?: { userId?: string; folder?: 'inbox' | 'sentitems' | 'archive' | 'deleteditems'; search?: string; top?: number; domain?: string }): Promise<{
	messages: StudioMailMessage[];
	connectedEmail?: string;
	dossiers: StudioDossierSummary[];
}> {
	const qs = new URLSearchParams();
	if (params?.userId) qs.set('userId', params.userId);
	qs.set('folder', params?.folder || 'inbox');
	if (params?.search) qs.set('search', params.search);
	qs.set('top', String(params?.top || 30));

	const res = await fetchStudioJson<{
		messages?: StudioMailMessage[];
		connectedEmail?: string;
		dossiers?: StudioDossierSummary[];
	}>(`/secure/mail/messages?${qs.toString()}`, undefined, params?.domain);

	return {
		messages: Array.isArray(res?.messages) ? res.messages : [],
		connectedEmail: res?.connectedEmail,
		dossiers: Array.isArray(res?.dossiers) ? res.dossiers : [],
	};
}

export async function performMailMessageAction(
	payload: {
		userId?: string;
		messageId: string;
		messageIds?: string[];
		action: 'markread' | 'markunread' | 'flag' | 'unflag' | 'archive' | 'delete';
		permanent?: boolean;
	},
	domain?: string
): Promise<any> {
	return fetchStudioJson(
		'/secure/mail/messages',
		{
			method: 'POST',
			body: JSON.stringify(payload),
		},
		domain
	);
}

export async function linkMailThreadToDossier(
	payload: {
		userId?: string;
		dossierId: string;
		projectId?: string;
		projectName?: string;
		conversationId?: string;
		graphMessageId?: string;
		messageSnapshot?: Partial<StudioMailMessage>;
	},
	domain?: string
): Promise<any> {
	return fetchStudioJson(
		'/secure/mail/link',
		{
			method: 'POST',
			body: JSON.stringify(payload),
		},
		domain
	);
}

export async function sendStudioEmail(
	payload: {
		userId?: string;
		to: string;
		cc?: string;
		subject: string;
		bodyText: string;
		importance?: 'low' | 'normal' | 'high';
		replyToGraphMessageId?: string;
		inReplyToInternetMessageId?: string;
		conversationId?: string;
		dossierId?: string;
		projectId?: string;
		projectName?: string;
	},
	domain?: string
): Promise<any> {
	return fetchStudioJson(
		'/secure/mail/send',
		{
			method: 'POST',
			body: JSON.stringify(payload),
		},
		domain
	);
}

export interface StockOverviewItem {
	barcode: string;
	title: string;
	brand?: string;
	category?: string;
	image?: string;
	min?: number;
	max?: number;
	quantity: number;
	needsOrder: boolean;
	orderQty: number;
	orderedQty?: number;
	orderedAt?: string;
	locationId?: string;
	locationName?: string;
	rackId?: string;
	shelfLevel?: number | null;
	shelfSlot?: string;
	unit?: string;
	packQty?: number | null;
	reservedQty?: number;
	lastMutated?: string;
}

export interface StockLogPreview {
	id: string;
	date: string;
	time: string;
	formattedDate: string;
	initials: string;
	submitterName: string;
	articleCount: number;
	totalMutations: number;
	totalIn: number;
	totalOut: number;
	project?: string;
	dossierId?: string;
	projectId?: string;
	note?: string;
	itemsPreview: Array<{
		barcode: string;
		title: string;
		brand?: string;
		quantity: number;
	}>;
}

export interface StockOverviewStats {
	totalArticles: number;
	totalItems: number;
	positiveStock: number;
	negativeStock: number;
	zeroStock: number;
	needsOrder: number;
	orderedCount: number;
	totalLogsCount: number;
}

export interface StockOverviewResponse {
	items: StockOverviewItem[];
	stats: StockOverviewStats;
	logs: StockLogPreview[];
}

export async function fetchStockOverview(domain?: string): Promise<StockOverviewResponse> {
	const res = await fetchStudioJson<{
		items?: StockOverviewItem[];
		stats?: StockOverviewStats;
		logs?: StockLogPreview[];
	}>('/secure/stock/overview', undefined, domain);

	return {
		items: Array.isArray(res?.items) ? res.items : [],
		stats: res?.stats || {
			totalArticles: 0,
			totalItems: 0,
			positiveStock: 0,
			negativeStock: 0,
			zeroStock: 0,
			needsOrder: 0,
			orderedCount: 0,
			totalLogsCount: 0,
		},
		logs: Array.isArray(res?.logs) ? res.logs : [],
	};
}

export async function fetchStockArticleByBarcode(barcode: string, domain?: string): Promise<{ barcode: string; title?: string; brand?: string; category?: string } | null> {
	const clean = String(barcode || '').trim();
	if (!clean) return null;
	const res = await fetchStudioJson<{ article?: { barcode: string; title?: string; brand?: string; category?: string } }>(
		`/secure/stock/articles?barcode=${encodeURIComponent(clean)}`,
		undefined,
		domain
	);
	return res?.article || null;
}

export async function mutateStock(
	payload: {
		items: Array<{ barcode: string; quantity: number }>;
		project?: string;
		dossierId?: string;
		projectId?: string;
		note?: string;
		userName?: string;
		userId?: string;
	},
	domain?: string
): Promise<any> {
	return fetchStudioJson(
		'/secure/stock/mutate',
		{
			method: 'POST',
			body: JSON.stringify(payload),
		},
		domain
	);
}

export interface CafcaOrderSummary {
	id: string;
	date: string;
	deliveryDate?: string;
	supplierName: string;
	ref?: string;
	dossierId?: string;
	projectId?: string;
	projectName?: string;
	totalPrice: number;
	sent: boolean;
	finished: boolean;
	delivered: boolean;
	partialDelivery?: boolean;
	backorder?: boolean;
}

export interface CafcaOrderLineDetail {
	seqNr: number;
	sku: string;
	ean: string;
	description: string;
	unit: string;
	quantity: number;
	quantityDelivered: number;
	backorder?: number;
	unitPrice: number;
	projectId: string;
	matchedCaCode?: string;
}

export async function fetchCafcaOrders(domain?: string, options?: { limit?: number; search?: string }): Promise<CafcaOrderSummary[]> {
	const qs = new URLSearchParams();
	qs.set('limit', String(options?.limit || 250));
	const q = String(options?.search || '').trim();
	if (q) qs.set('search', q);
	const res = await fetchStudioJson<{ orders?: CafcaOrderSummary[] }>(`/secure/stock/cafca-orders?${qs.toString()}`, { method: 'GET' }, domain);
	return Array.isArray(res?.orders) ? res.orders : [];
}

export async function fetchCafcaOrderLines(orderId: string, domain?: string): Promise<CafcaOrderLineDetail[]> {
	const res = await fetchStudioJson<{ lines?: CafcaOrderLineDetail[] }>(`/secure/stock/cafca-orders?id=${encodeURIComponent(orderId)}`, { method: 'GET' }, domain);
	return Array.isArray(res?.lines) ? res.lines : [];
}

export interface CafcaProjectCompletionInfo {
	projectId: string;
	projectDescr: string;
	currentState: number;
	suggestedState: number;
	suggestedStateLabel: string;
	otherOpenOrdersCount: number;
}

export async function fetchCafcaOrderDetail(
	orderId: string,
	projectId?: string,
	domain?: string
): Promise<{ lines: CafcaOrderLineDetail[]; projectOrders: CafcaOrderSummary[]; projectCompletionInfo: CafcaProjectCompletionInfo | null }> {
	const qs = new URLSearchParams({ id: orderId });
	if (projectId && projectId.trim()) qs.set('projectId', projectId.trim());
	const res = await fetchStudioJson<{ lines?: CafcaOrderLineDetail[]; projectOrders?: CafcaOrderSummary[]; projectCompletionInfo?: CafcaProjectCompletionInfo | null }>(
		`/secure/stock/cafca-orders?${qs.toString()}`,
		{ method: 'GET' },
		domain
	);
	return {
		lines: Array.isArray(res?.lines) ? res.lines : [],
		projectOrders: Array.isArray(res?.projectOrders) ? res.projectOrders : [],
		projectCompletionInfo: res?.projectCompletionInfo || null,
	};
}

export async function bookCafcaOrderDelivery(
	payload: {
		orderId: string;
		target: 'project' | 'stock';
		lines: Array<{ seqNr: number; deliverQty: number }>;
		initials?: string;
		userName?: string;
		userId?: string;
		markCustomerToCall?: boolean;
		updateProjectStatus?: boolean;
		overrideProjectId?: string;
		overrideDossierId?: string;
	},
	domain?: string
): Promise<{
	success?: boolean;
	error?: string;
	result?: { ok: boolean; orderId: string; target: string; deliveredLines: number; partialDelivery: boolean; orderContact: string; projectMarkedToCall?: boolean; projectUpdatedState?: number };
	stockItemsCount?: number;
}> {
	return fetchStudioJson(
		'/secure/stock/cafca-orders',
		{
			method: 'POST',
			body: JSON.stringify(payload),
		},
		domain
	);
}

export async function deactivateCafcaOrder(
	payload: {
		orderId: string;
		userName?: string;
		reason?: string;
	},
	domain?: string
): Promise<{
	success?: boolean;
	error?: string;
	result?: { ok: boolean; orderId: string; error?: string };
}> {
	return fetchStudioJson(
		'/secure/stock/cafca-orders',
		{
			method: 'PATCH',
			body: JSON.stringify(payload),
		},
		domain
	);
}

export async function printCafcaProjectLabel(
	payload: {
		projectId: string;
		copies?: number;
		customerName?: string;
		projectDescr?: string;
	},
	domain?: string
): Promise<{
	success?: boolean;
	error?: string;
	printerIp?: string;
	port?: number;
	copies?: number;
	projectId?: string;
}> {
	return fetchStudioJson(
		'/secure/stock/print-project-label',
		{
			method: 'POST',
			body: JSON.stringify(payload),
		},
		domain
	);
}

export interface MobileGuidelineItem {
	id: string;
	title: string;
	fileName: string;
	category: string;
	subcategory?: string;
	version: string;
	relativePath: string;
	pdfRoutePath?: string;
	sizeBytes: number;
	modifiedAt: string;
	hasCompanionMd: boolean;
}

export interface MobileGuidelinesResponse {
	guidelines: MobileGuidelineItem[];
	versions: string[];
	categories: string[];
	activeVersion: string;
}

export async function fetchGuidelines(domain?: string): Promise<MobileGuidelinesResponse> {
	const res = await fetchStudioJson<Partial<MobileGuidelinesResponse>>('/secure/guidelines', { method: 'GET' }, domain);
	return {
		guidelines: Array.isArray(res?.guidelines) ? res.guidelines : [],
		versions: Array.isArray(res?.versions) ? res.versions : [],
		categories: Array.isArray(res?.categories) ? res.categories : [],
		activeVersion: typeof res?.activeVersion === 'string' && res.activeVersion ? res.activeVersion : '2026',
	};
}

export function buildGuidelinePdfUrl(item: MobileGuidelineItem, domain?: string, download = false): string {
	const base = resolveMobileApiBaseUrl(domain).replace(/\/+$/, '');
	const routeParts = (item.pdfRoutePath || item.fileName)
		.split('/')
		.filter(Boolean)
		.map((seg) => encodeURIComponent(seg))
		.join('/');
	const url = `${base}/secure/guidelines/${encodeURIComponent(item.category)}/${encodeURIComponent(item.version)}/${routeParts}`;
	return download ? `${url}?download=1` : url;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
	const bytes = new Uint8Array(buffer);
	const chunkSize = 0x8000;
	let binary = '';
	for (let i = 0; i < bytes.length; i += chunkSize) {
		const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
		binary += String.fromCharCode.apply(null, Array.from(sub));
	}
	return btoa(binary);
}

export interface DossierEstimateLineItem {
	seqNr: number;
	artId: number;
	artType: number;
	callId: string;
	descr: string;
	longDescr: string;
	quantity: number;
	unit: string;
	unitPrice: number;
	totalPrice: number;
	isVariant: boolean;
	level: number;
	isHeading: boolean;
}

export async function fetchDossierOfferteLines(offerteCode: string, domain?: string): Promise<DossierEstimateLineItem[]> {
	const clean = String(offerteCode || '').trim();
	if (!clean) return [];
	const res = await fetchStudioJson<{ items?: DossierEstimateLineItem[] }>(`/secure/dossiers/offertes/${encodeURIComponent(clean)}`, undefined, domain);
	return Array.isArray(res?.items) ? res.items : [];
}

export interface SiteProgressLaborPhase {
	code: string;
	descr: string;
	phaseGroup?: string;
	hours: number;
	price: number;
}

export interface SiteProgressLineItem {
	lineKey: string;
	seqNr: number;
	description: string;
	quantity: number;
	unit: string;
	unitPrice: number;
	totalPrice: number;
	totalHours?: number;
	placedHours?: number;
	checked: boolean;
	placedQty: number;
	laborPhases?: SiteProgressLaborPhase[];
	costSplit?: { laborRatio: number; roughMatRatio: number; finishMatRatio: number };
	completedPhases?: string[];
}

export interface SiteProgressChapter {
	chapterKey: string;
	name: string;
	totalPrice: number;
	placedPrice: number;
	totalHours?: number;
	placedHours?: number;
	pct: number;
	lines: SiteProgressLineItem[];
}

export interface SiteProgressEstimate {
	estimateCode: string;
	title: string;
	projectCode: string;
	projectTitle?: string;
	totalPrice: number;
	placedPrice: number;
	totalHours?: number;
	placedHours?: number;
	pct: number;
	loaded?: boolean;
	chapters: SiteProgressChapter[];
}

export interface DossierSiteProgressResponse {
	dossierId: string;
	overallPct: number;
	placedPrice: number;
	totalPrice: number;
	cafcaProjectProgress: Record<string, number>;
	projectCodes?: string[];
	availablePhases?: Array<{ code: string; descr: string; phaseGroup?: string; count: number; totalHours: number }>;
	estimates: SiteProgressEstimate[];
}

export async function fetchDossierSiteProgress(
	dossierId: string,
	options?: { projectCode?: string; estimateCode?: string; summary?: boolean; refresh?: boolean; userId?: string; domain?: string }
): Promise<DossierSiteProgressResponse | null> {
	const params = new URLSearchParams();
	if (options?.projectCode) params.set('projectCode', options.projectCode);
	if (options?.estimateCode) params.set('estimateCode', options.estimateCode);
	if (options?.summary) params.set('summary', '1');
	if (options?.refresh) params.set('refresh', '1');
	if (options?.userId) params.set('userId', options.userId);
	const qs = params.toString();
	return fetchStudioJson<DossierSiteProgressResponse>(`/secure/dossiers/${encodeURIComponent(dossierId)}/site-progress${qs ? `?${qs}` : ''}`, { timeoutMs: 90000 }, options?.domain);
}

export async function saveDossierSiteProgress(
	dossierId: string,
	payload: {
		projectCode?: string;
		userId?: string;
		lines: Array<{
			lineKey: string;
			estimateCode: string;
			projectCode: string;
			checked: boolean;
			placedQty: number;
			totalQty: number;
			totalPrice: number;
			completedPhases?: string[];
			phaseRatio?: number;
		}>;
	},
	domain?: string
): Promise<{
	ok: boolean;
	calculatedPct: number;
	placedPrice: number;
	totalPrice: number;
	cafcaUpdates: Record<string, { pct: number; ok: boolean; error?: string }>;
}> {
	return fetchStudioJson(
		`/secure/dossiers/${encodeURIComponent(dossierId)}/site-progress`,
		{
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(payload),
			timeoutMs: 60000,
		},
		domain
	);
}

export interface DossierCafcaOrderItem {
	id: string;
	date: string;
	deliveryDate: string;
	supplierName: string;
	ref: string;
	dossierId: string;
	projectId: string;
	projectName: string;
	totalPrice: number;
	sent: boolean;
	finished: boolean;
	delivered: boolean;
	partialDelivery: boolean;
	backorder: boolean;
}

export async function fetchDossierBestellingen(params: { dossierCode?: string; projectCode?: string }, domain?: string): Promise<DossierCafcaOrderItem[]> {
	const qs = new URLSearchParams();
	if (params.projectCode) qs.set('projectCode', params.projectCode);
	else if (params.dossierCode) qs.set('dossierCode', params.dossierCode);
	if (!qs.toString()) return [];
	const res = await fetchStudioJson<{ orders?: DossierCafcaOrderItem[] }>(`/secure/dossiers/bestellingen?${qs.toString()}`, undefined, domain);
	return Array.isArray(res?.orders) ? res.orders : [];
}

export async function fetchGuidelinePdfBase64(item: MobileGuidelineItem, domainOverride?: string): Promise<string> {
	const bases = resolvePreferredApiBases(domainOverride);
	const routeParts = (item.pdfRoutePath || item.fileName)
		.split('/')
		.filter(Boolean)
		.map((seg) => encodeURIComponent(seg))
		.join('/');
	const cleanPath = `/secure/guidelines/${encodeURIComponent(item.category)}/${encodeURIComponent(item.version)}/${routeParts}`;

	let lastErr: any = null;
	for (let i = 0; i < bases.length; i++) {
		const base = bases[i];
		const isLast = i === bases.length - 1;
		const isDevLan = Boolean(typeof __DEV__ !== 'undefined' && __DEV__ && base.startsWith('http://'));
		const timeoutMs = isDevLan ? 60000 : base.startsWith('http://') ? 15000 : 30000;
		try {
			const controller = new AbortController();
			const timeout = setTimeout(() => controller.abort(), timeoutMs);
			const res = await fetch(`${base}${cleanPath}`, {
				method: 'GET',
				headers: {
					Accept: 'application/pdf, application/json',
				},
				signal: controller.signal,
			});
			clearTimeout(timeout);
			if (res.ok) {
				const buf = await res.arrayBuffer();
				return arrayBufferToBase64(buf);
			}
			if (!isLast && res.status >= 502) {
				continue;
			}
			throw new Error(`HTTP ${res.status} (${base})`);
		} catch (err: any) {
			lastErr = err;
			if (!isLast) continue;
		}
	}
	throw lastErr || new Error('Kon PDF niet laden');
}

export interface DossierPlannerStats {
	tasks: Array<{ id: string; parentId?: string; isSummary?: boolean; projectId?: string; budgetHours?: number; progress?: number }>;
	totalWorkedHours: number;
	invoiceTotals?: {
		invoiceCount: number;
		invoicedExVat: number;
		invoicedInclVat: number;
		paidAmount: number;
	};
}

export async function fetchDossierPlannerStats(dossierId: string, userId?: string, domain?: string): Promise<DossierPlannerStats | null> {
	try {
		const qs = userId ? `?userId=${encodeURIComponent(userId)}` : '';
		const res = await fetchStudioJson<any>(`/secure/dossiers/${encodeURIComponent(dossierId)}/planner${qs}`, undefined, domain);
		if (!res || typeof res !== 'object') return null;
		return {
			tasks: Array.isArray(res.tasks) ? res.tasks : [],
			totalWorkedHours: Number(res.totalWorkedHours || 0),
			invoiceTotals: res.invoiceTotals || undefined,
		};
	} catch {
		return null;
	}
}

export interface MobileAiModelOption {
	id: string;
	label: string;
	description?: string;
}

export interface MobileAiHealth {
	online: boolean;
	agentName: string;
	geminiConfigured: boolean;
	defaultModel: string;
	recommendedModels: MobileAiModelOption[];
}

export interface MobileAiToolTrace {
	id: string;
	name: string;
	summary?: string;
	ok?: boolean;
	running?: boolean;
	durationMs?: number;
}

export interface MobileAiMessage {
	id: string;
	role: 'user' | 'assistant';
	content: string;
	model?: string;
	toolCalls?: MobileAiToolTrace[];
	images?: Array<{ mimeType: string; data: string }>;
	error?: boolean;
}

export interface MobileAiThreadSummary {
	id: string;
	title: string;
	model?: string;
	lastMessageAt?: string;
	messageCount?: number;
}

function resolvePreferredAiBases(domainOverride?: string): string[] {
	const meta = getCachedMobileMetadata();
	const detectedIp = detectExpoPackagerLanIp();
	const lanHosts = Array.from(new Set([detectedIp, meta.lanHost].filter((h): h is string => Boolean(h && h.trim()))));
	const lanBases = lanHosts.map((host) => `http://${host}:5004`);
	const rawDom = String(domainOverride || meta.domain || '')
		.trim()
		.replace(/^https?:\/\//i, '')
		.replace(/\/.*$/, '')
		.replace(/^www\./i, '');
	const cloudBases: string[] = [];
	if (rawDom && rawDom.includes('.') && !/^\d+\.\d+\.\d+\.\d+$/.test(rawDom)) {
		cloudBases.push(`https://ai.${rawDom}`);
	}
	if (!cloudBases.includes('https://ai.crea-accent.app')) {
		cloudBases.push('https://ai.crea-accent.app');
	}
	const isDevWithLan = Boolean(typeof __DEV__ !== 'undefined' && __DEV__ && lanBases.length > 0);
	const preferLan = isDevWithLan || meta.connectionMode === 'lan' || (meta.connectionMode === 'auto' && (!rawDom || rawDom === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(rawDom)));
	const ordered = preferLan ? [...lanBases, ...cloudBases] : [...cloudBases, ...lanBases];
	return Array.from(new Set(ordered));
}

async function fetchAiJson<T>(path: string, init?: RequestInit, domainOverride?: string): Promise<T> {
	const bases = resolvePreferredAiBases(domainOverride);
	const cleanPath = path.startsWith('/') ? path : `/${path}`;
	const meta = getCachedMobileMetadata();
	const actor = String(meta?.activeUserEmail || meta?.activeUserId || '').trim();
	const headers: Record<string, string> = {
		Accept: 'application/json',
		'Content-Type': 'application/json',
		...(actor ? { Authorization: `Bearer ca_usr_${actor}` } : {}),
		...((init?.headers as Record<string, string>) || {}),
	};

	const debugId = recordNetworkDebugStart(String(init?.method || 'GET'), cleanPath, bases);

	let lastErr: any = null;
	for (let i = 0; i < bases.length; i++) {
		const base = bases[i];
		const isLast = i === bases.length - 1;
		const isDevLan = Boolean(typeof __DEV__ !== 'undefined' && __DEV__ && base.startsWith('http://'));
		const timeoutMs = isDevLan ? 60000 : base.startsWith('http://') ? 6000 : 12000;
		const targetUrl = `${base}${cleanPath}`;
		const startedAt = Date.now();
		try {
			const controller = new AbortController();
			const timeout = setTimeout(() => controller.abort(), timeoutMs);
			const res = await fetch(targetUrl, { ...init, headers, signal: controller.signal });
			clearTimeout(timeout);
			const text = await res.text();
			const elapsedMs = Date.now() - startedAt;
			let json: any = null;
			try {
				json = text ? JSON.parse(text) : {};
			} catch {
				json = null;
			}
			if (res.ok && json !== null) {
				recordNetworkDebugAttempt(debugId, { url: targetUrl, ok: true, status: res.status, elapsedMs, preview: text.slice(0, 260) }, true);
				return json as T;
			}
			const willRetry = !isLast && (res.status >= 502 || json === null);
			recordNetworkDebugAttempt(debugId, { url: targetUrl, ok: false, status: res.status, elapsedMs, preview: text.slice(0, 200) }, !willRetry);
			if (willRetry) continue;
			throw new Error(json?.message || json?.error || `HTTP ${res.status}`);
		} catch (err: any) {
			const elapsedMs = Date.now() - startedAt;
			if (!String(err?.message || '').startsWith('HTTP ')) {
				recordNetworkDebugAttempt(debugId, { url: targetUrl, ok: false, elapsedMs, error: `${err?.name || 'Error'}: ${err?.message || String(err)}` }, isLast);
			}
			lastErr = err;
			if (!isLast) continue;
		}
	}
	throw lastErr || new Error('CreAI service niet bereikbaar');
}

const FALLBACK_MOBILE_AI_MODELS: MobileAiModelOption[] = [
	{ id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
	{ id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen' },
	{ id: 'gemini-4-carbon', label: 'Gemini 4 Carbon' },
	{ id: 'gemini-flash-latest', label: 'Gemini Flash Latest' },
	{ id: 'gemma-4-31b-it', label: 'Gemma 4 31B IT' },
	{ id: 'gemini-nano-banana-3', label: 'Nano Banana 3' },
	{ id: 'gemini-nano-banana-2.1', label: 'Nano Banana 2.1' },
	{ id: 'gemini-2.5-flash-image', label: 'Nano Banana (2.5 Flash Image)' },
];

export async function fetchAiHealth(domain?: string): Promise<MobileAiHealth> {
	try {
		const res = await fetchAiJson<any>('/health', { method: 'GET' }, domain);
		const recs: MobileAiModelOption[] = Array.isArray(res?.recommendedModels)
			? res.recommendedModels.map((m: any) => ({ id: String(m?.id || m), label: String(m?.label || m?.id || m) }))
			: FALLBACK_MOBILE_AI_MODELS;
		return {
			online: res?.status === 'ok',
			agentName: String(res?.agentName || 'CreAI'),
			geminiConfigured: Boolean(res?.geminiConfigured),
			defaultModel: String(res?.defaultModel || 'gemini-3.8-flash'),
			recommendedModels: recs,
		};
	} catch {
		return {
			online: false,
			agentName: 'CreAI',
			geminiConfigured: false,
			defaultModel: 'gemini-3.8-flash',
			recommendedModels: FALLBACK_MOBILE_AI_MODELS,
		};
	}
}

export async function fetchAiThreads(domain?: string): Promise<MobileAiThreadSummary[]> {
	const res = await fetchAiJson<{ threads?: MobileAiThreadSummary[] }>('/threads', { method: 'GET' }, domain);
	return Array.isArray(res?.threads) ? res.threads : [];
}

export async function fetchAiThread(
	threadId: string,
	domain?: string
): Promise<{
	threadId: string;
	title?: string;
	model?: string;
	messages: MobileAiMessage[];
	activeRun?: {
		running: boolean;
		model?: string;
		userMessage?: string;
		content?: string;
		images?: Array<{ mimeType: string; data: string }>;
		toolCalls?: MobileAiToolTrace[];
	} | null;
} | null> {
	const res = await fetchAiJson<{ thread?: any; activeRun?: any }>(`/threads/${encodeURIComponent(threadId)}`, { method: 'GET' }, domain);
	const t = res?.thread;
	const activeRun = res?.activeRun && res.activeRun.running ? res.activeRun : null;
	if (!t && !activeRun) return null;
	return {
		threadId: String(t?.id || threadId),
		title: t?.title,
		model: t?.model || activeRun?.model,
		messages: Array.isArray(t?.messages)
			? t.messages.map((m: any, idx: number) => ({
					id: String(m?.id || `msg_${idx}`),
					role: m?.role === 'user' ? 'user' : 'assistant',
					content: String(m?.content || ''),
					model: m?.model,
					images: Array.isArray(m?.images) ? m.images : undefined,
					toolCalls: Array.isArray(m?.toolCalls) ? m.toolCalls : undefined,
				}))
			: [],
		activeRun,
	};
}

export async function deleteAiThread(threadId: string, domain?: string): Promise<void> {
	await fetchAiJson(`/threads/${encodeURIComponent(threadId)}`, { method: 'DELETE' }, domain);
}

export async function stopAiThread(threadId: string, domain?: string): Promise<void> {
	await fetchAiJson(`/threads/${encodeURIComponent(threadId)}/stop`, { method: 'POST' }, domain).catch(() => {});
}

export interface MobileAiStreamCallbacks {
	onMeta?: (threadId: string, model: string) => void;
	onSnapshot?: (payload: { content?: string; images?: Array<{ mimeType: string; data: string }>; toolCalls?: MobileAiToolTrace[] }) => void;
	onDelta?: (delta: string) => void;
	onToolStart?: (tool: MobileAiToolTrace) => void;
	onToolEnd?: (tool: MobileAiToolTrace) => void;
	onImage?: (img: { mimeType: string; data: string }) => void;
	onDone?: (payload: { threadId: string; model: string; content: string }) => void;
	onError?: (message: string) => void;
}

function openMobileAiSseStream(method: 'POST' | 'GET', routePath: string, body: Record<string, any> | null, callbacks: MobileAiStreamCallbacks, domain?: string): { abort: () => void } {
	const bases = resolvePreferredAiBases(domain);
	const meta = getCachedMobileMetadata();
	const actor = String(meta?.activeUserEmail || meta?.activeUserId || '').trim();
	const debugId = recordNetworkDebugStart(method, routePath, bases);
	let activeXhr: XMLHttpRequest | null = null;
	let aborted = false;

	const tryBase = (idx: number) => {
		if (aborted || idx >= bases.length) return;
		const base = bases[idx];
		const isLast = idx === bases.length - 1;
		const targetUrl = `${base}${routePath}`;
		const startedAt = Date.now();
		const xhr = new XMLHttpRequest();
		activeXhr = xhr;
		let processedLen = 0;
		let receivedAnyEvent = false;
		let buffer = '';

		const processChunk = (fullText: string) => {
			if (fullText.length <= processedLen) return;
			buffer += fullText.slice(processedLen);
			processedLen = fullText.length;
			const parts = buffer.split('\n\n');
			buffer = parts.pop() || '';
			for (const part of parts) {
				for (const line of part.split('\n')) {
					const trimmed = line.trim();
					if (!trimmed.startsWith('data:')) continue;
					const jsonStr = trimmed.slice(5).trim();
					if (!jsonStr || jsonStr === '[DONE]') continue;
					try {
						const ev = JSON.parse(jsonStr);
						receivedAnyEvent = true;
						if (ev.type === 'meta') callbacks.onMeta?.(String(ev.threadId || ''), String(ev.model || ''));
						else if (ev.type === 'snapshot')
							callbacks.onSnapshot?.({
								content: typeof ev.content === 'string' ? ev.content : undefined,
								images: Array.isArray(ev.images) ? ev.images : undefined,
								toolCalls: Array.isArray(ev.toolCalls) ? ev.toolCalls : undefined,
							});
						else if (ev.type === 'delta') callbacks.onDelta?.(String(ev.content || ''));
						else if (ev.type === 'tool_start') callbacks.onToolStart?.({ id: String(ev.id || ''), name: String(ev.name || 'tool'), running: true });
						else if (ev.type === 'tool_end')
							callbacks.onToolEnd?.({
								id: String(ev.id || ''),
								name: String(ev.name || 'tool'),
								summary: ev.summary,
								ok: Boolean(ev.ok),
								running: false,
								durationMs: typeof ev.durationMs === 'number' ? ev.durationMs : undefined,
							});
						else if (ev.type === 'image' && ev.data) callbacks.onImage?.({ mimeType: String(ev.mimeType || 'image/png'), data: String(ev.data) });
						else if (ev.type === 'done') callbacks.onDone?.({ threadId: String(ev.threadId || ''), model: String(ev.model || ''), content: String(ev.content || '') });
						else if (ev.type === 'error') callbacks.onError?.(String(ev.message || 'Fout bij genereren'));
					} catch {}
				}
			}
		};

		xhr.open(method, targetUrl, true);
		if (body !== null) {
			xhr.setRequestHeader('Content-Type', 'application/json');
		}
		xhr.setRequestHeader('Accept', 'text/event-stream');
		if (actor) xhr.setRequestHeader('Authorization', `Bearer ca_usr_${actor}`);
		const isDevLan = Boolean(typeof __DEV__ !== 'undefined' && __DEV__ && base.startsWith('http://'));
		xhr.timeout = isDevLan ? 60000 : base.startsWith('http://') ? 8000 : 120000;

		xhr.onprogress = () => {
			if (!aborted) processChunk(xhr.responseText || '');
		};
		xhr.onload = () => {
			if (aborted) return;
			processChunk(xhr.responseText || '');
			const elapsedMs = Date.now() - startedAt;
			if (xhr.status >= 200 && xhr.status < 300 && receivedAnyEvent) {
				recordNetworkDebugAttempt(debugId, { url: targetUrl, ok: true, status: xhr.status, elapsedMs }, true);
				return;
			}
			const willRetry = !isLast && (xhr.status >= 502 || !receivedAnyEvent);
			recordNetworkDebugAttempt(debugId, { url: targetUrl, ok: false, status: xhr.status, elapsedMs }, !willRetry);
			if (willRetry) {
				tryBase(idx + 1);
				return;
			}
			callbacks.onError?.(`HTTP ${xhr.status || 0} van ${base}`);
		};
		xhr.onerror = () => {
			if (aborted) return;
			const elapsedMs = Date.now() - startedAt;
			const willRetry = !isLast && !receivedAnyEvent;
			recordNetworkDebugAttempt(debugId, { url: targetUrl, ok: false, elapsedMs, error: 'XHR network error' }, !willRetry);
			if (willRetry) {
				tryBase(idx + 1);
			} else {
				callbacks.onError?.('Verbinding met CreAI mislukt');
			}
		};
		xhr.ontimeout = () => {
			if (aborted) return;
			const elapsedMs = Date.now() - startedAt;
			const willRetry = !isLast && !receivedAnyEvent;
			recordNetworkDebugAttempt(debugId, { url: targetUrl, ok: false, elapsedMs, error: 'XHR timeout' }, !willRetry);
			if (willRetry) {
				tryBase(idx + 1);
			} else {
				callbacks.onError?.('CreAI timeout');
			}
		};
		xhr.send(body !== null ? JSON.stringify(body) : null);
	};

	tryBase(0);
	return {
		abort: () => {
			aborted = true;
			try {
				activeXhr?.abort();
			} catch {}
		},
	};
}

export function streamAiChat(
	params: {
		message: string;
		threadId?: string;
		model?: string;
		attachments?: Array<{ mimeType: string; data: string }>;
		history: Array<{ role: 'user' | 'assistant'; content: string }>;
	},
	callbacks: MobileAiStreamCallbacks,
	domain?: string
): { abort: () => void } {
	return openMobileAiSseStream('POST', '/chat', params, callbacks, domain);
}

export function attachAiThreadStream(threadId: string, callbacks: MobileAiStreamCallbacks, domain?: string): { abort: () => void } {
	return openMobileAiSseStream('GET', `/threads/${encodeURIComponent(threadId)}/stream`, null, callbacks, domain);
}

// ---------------------------------------------------------------------------
// Native QR Login & Device Approval Helpers
// ---------------------------------------------------------------------------

export interface ParsedQrScanPayload {
	code?: string;
	token?: string;
	modeHint?: 'approve' | 'share';
	apiBaseHint?: string;
	domainHint?: string;
}

export interface MobileQrChallengeInfo {
	status: 'pending' | 'approved' | 'expired';
	mode: 'request' | 'share';
	token: string;
	pairCode: string;
	deviceInfo: string;
	expiresAt: number;
	approvedBy?: string;
	resolvedApiBase: string;
}

export interface MobileQrCreatedChallenge {
	token: string;
	pairCode: string;
	deviceInfo: string;
	mode: 'request' | 'share';
	expiresAt: number;
	resolvedApiBase: string;
}

export interface MobileQrConsumedResult {
	status: 'pending' | 'approved' | 'expired';
	mode?: 'request' | 'share';
	handoffTicket?: string;
	user?: StudioUser;
}

export function parseQrScanPayload(rawInput: string): ParsedQrScanPayload | null {
	const raw = String(rawInput || '').trim();
	if (!raw) return null;

	// Normalize Expo dev deep links: exp://host:port/--/pair?code=XXXXXX
	let candidate = raw;
	if (/^exp(?:s)?:\/\//i.test(candidate)) {
		const idx = candidate.indexOf('/--/');
		if (idx !== -1) {
			candidate = `crea-accent://${candidate.slice(idx + 4)}`;
		}
	}

	if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate)) {
		try {
			const parsed = new URL(candidate);
			const rawCode = parsed.searchParams
				.get('code')
				?.trim()
				.toUpperCase()
				.replace(/[^A-Z0-9]/g, '');
			const rawToken = parsed.searchParams.get('token')?.trim();
			const code = rawCode && rawCode.length === 6 ? rawCode : undefined;
			const token = rawToken && rawToken.length >= 8 ? rawToken : undefined;
			if (!code && !token) return null;

			const pathLower = parsed.pathname.toLowerCase();
			const modeHint: 'approve' | 'share' | undefined = pathLower.includes('/approve') ? 'approve' : pathLower.includes('/login/qr') || pathLower.endsWith('/qr') ? 'share' : undefined;

			let apiBaseHint: string | undefined;
			let domainHint: string | undefined;
			if (/^https?:$/i.test(parsed.protocol) && parsed.hostname) {
				const host = parsed.hostname.toLowerCase();
				const isIpOrLocal = host === 'localhost' || host === '127.0.0.1' || /^(?:[0-9]{1,3}\.){3}[0-9]{1,3}$/.test(host);
				if (isIpOrLocal) {
					apiBaseHint = `http://${host}:4001`;
					domainHint = host;
				} else if (host.startsWith('account.')) {
					const rootDomain = host.slice('account.'.length);
					apiBaseHint = `${parsed.protocol}//api.${rootDomain}`;
					domainHint = rootDomain;
				} else if (host.startsWith('api.')) {
					apiBaseHint = `${parsed.protocol}//${host}`;
					domainHint = host.slice('api.'.length);
				}
			}

			return { code, token, modeHint, apiBaseHint, domainHint };
		} catch {}
	}

	// Fallback: plain 6-char code like "PQQ-9G2" or "PQQ9G2"
	if (/^[A-Za-z0-9]{3}[-\s]?[A-Za-z0-9]{3}$/.test(raw)) {
		const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
		if (cleaned.length === 6) {
			return { code: cleaned };
		}
	}

	return null;
}

function buildMobileQrHeaders(): Record<string, string> {
	const meta = getCachedMobileMetadata();
	const activeMobileActor = String(meta?.activeUserEmail || meta?.activeUserId || '').trim();
	return {
		Accept: 'application/json',
		'Content-Type': 'application/json',
		...(activeMobileActor ? { Authorization: `Bearer ca_usr_${activeMobileActor}` } : {}),
	};
}

function resolveQrCandidateBases(domainOverride?: string, apiBaseHint?: string): string[] {
	const preferred = resolvePreferredApiBases(domainOverride);
	const out: string[] = [];
	if (apiBaseHint && apiBaseHint.trim()) {
		out.push(apiBaseHint.trim().replace(/\/$/, ''));
	}
	for (const base of preferred) {
		const clean = base.replace(/\/$/, '');
		if (!out.includes(clean)) out.push(clean);
	}
	return out;
}

export async function lookupMobileQrChallenge(params: { code?: string; token?: string; apiBaseHint?: string; domain?: string }): Promise<MobileQrChallengeInfo> {
	const cleanCode = params.code
		?.trim()
		.toUpperCase()
		.replace(/[^A-Z0-9]/g, '');
	const cleanToken = params.token?.trim();
	if (!cleanToken && (!cleanCode || cleanCode.length !== 6)) {
		throw new Error('Voer een geldige 6-teken koppelcode in.');
	}

	const query = cleanToken ? `token=${encodeURIComponent(cleanToken)}` : `code=${encodeURIComponent(cleanCode!)}`;
	const bases = resolveQrCandidateBases(params.domain, params.apiBaseHint);
	const headers = buildMobileQrHeaders();

	for (const base of bases) {
		try {
			const controller = new AbortController();
			const timeout = setTimeout(() => controller.abort(), base.startsWith('http://') ? 4500 : 8000);
			const res = await fetch(`${base}/secure/auth/qr?${query}`, {
				method: 'GET',
				headers,
				signal: controller.signal,
			});
			clearTimeout(timeout);
			if (!res.ok) continue;
			const data = await res.json().catch(() => null);
			if (data && data.token && data.pairCode && data.status !== 'expired') {
				return {
					status: data.status,
					mode: data.mode || 'request',
					token: data.token,
					pairCode: data.pairCode,
					deviceInfo: data.deviceInfo || 'Crea-Accent Toestel',
					expiresAt: Number(data.expiresAt || Date.now() + 60000),
					approvedBy: data.approvedBy,
					resolvedApiBase: base,
				};
			}
		} catch {}
	}

	throw new Error('QR-code of koppelcode niet gevonden of verlopen.');
}

export async function approveMobileQrChallenge(params: { token?: string; code?: string; username?: string; apiBase?: string; domain?: string }): Promise<{ success: boolean; deviceInfo?: string }> {
	const bases = resolveQrCandidateBases(params.domain, params.apiBase);
	const headers = buildMobileQrHeaders();
	let lastErrorMsg = 'Goedkeuren mislukt.';

	for (const base of bases) {
		try {
			const controller = new AbortController();
			const timeout = setTimeout(() => controller.abort(), base.startsWith('http://') ? 5000 : 10000);
			const res = await fetch(`${base}/secure/auth/qr`, {
				method: 'POST',
				headers,
				body: JSON.stringify({
					action: 'approve',
					token: params.token,
					code: params.code,
					username: params.username,
				}),
				signal: controller.signal,
			});
			clearTimeout(timeout);
			const data = await res.json().catch(() => ({}));
			if (res.ok && data?.success) {
				return { success: true, deviceInfo: data.deviceInfo };
			}
			if (res.status === 401) {
				throw new Error(data?.error || 'Je bent niet aangemeld op dit toestel.');
			}
			if (data?.error) {
				lastErrorMsg = data.error;
			}
		} catch (err: any) {
			if (err?.message && err.message.includes('niet aangemeld')) {
				throw err;
			}
		}
	}

	throw new Error(lastErrorMsg);
}

export async function createMobileQrChallenge(params?: { mode?: 'request' | 'share'; deviceInfo?: string; domain?: string }): Promise<MobileQrCreatedChallenge> {
	const bases = resolveQrCandidateBases(params?.domain);
	const headers = buildMobileQrHeaders();
	let lastErr = 'Kon geen QR-code aanmaken.';

	for (const base of bases) {
		try {
			const controller = new AbortController();
			const timeout = setTimeout(() => controller.abort(), base.startsWith('http://') ? 5000 : 10000);
			const res = await fetch(`${base}/secure/auth/qr`, {
				method: 'POST',
				headers,
				body: JSON.stringify({
					action: 'create',
					mode: params?.mode || 'request',
					isMobile: true,
					...(params?.deviceInfo ? { deviceInfo: params.deviceInfo } : {}),
				}),
				signal: controller.signal,
			});
			clearTimeout(timeout);
			const data = await res.json().catch(() => ({}));
			if (res.ok && data?.token && data?.pairCode) {
				return {
					token: data.token,
					pairCode: data.pairCode,
					deviceInfo: data.deviceInfo || 'Crea-Accent Mobile',
					mode: data.mode === 'share' ? 'share' : 'request',
					expiresAt: Number(data.expiresAt || Date.now() + 180000),
					resolvedApiBase: base,
				};
			}
			if (res.status === 401) {
				throw new Error('Meld je eerst aan om een deel-QR te maken.');
			}
			if (data?.error) lastErr = data.error;
		} catch (err: any) {
			if (err?.message && err.message.includes('Meld je eerst aan')) throw err;
		}
	}

	throw new Error(lastErr);
}

export async function consumeOrPollMobileQrChallenge(params: { token?: string; code?: string; poll?: boolean; consume?: boolean; apiBase?: string; domain?: string }): Promise<MobileQrConsumedResult> {
	const cleanCode = params.code
		?.trim()
		.toUpperCase()
		.replace(/[^A-Z0-9]/g, '');
	const cleanToken = params.token?.trim();
	const qsParts: string[] = [];
	if (cleanToken) qsParts.push(`token=${encodeURIComponent(cleanToken)}`);
	else if (cleanCode) qsParts.push(`code=${encodeURIComponent(cleanCode)}`);
	if (params.poll) qsParts.push('poll=true');
	if (params.consume) qsParts.push('consume=true');
	const query = qsParts.join('&');

	const bases = params.apiBase && params.poll ? [params.apiBase.replace(/\/$/, '')] : resolveQrCandidateBases(params.domain, params.apiBase);
	const headers = buildMobileQrHeaders();

	for (const base of bases) {
		try {
			const controller = new AbortController();
			const timeout = setTimeout(() => controller.abort(), base.startsWith('http://') ? 4500 : 8000);
			const res = await fetch(`${base}/secure/auth/qr?${query}`, {
				method: 'GET',
				headers,
				signal: controller.signal,
			});
			clearTimeout(timeout);
			if (res.status === 404 || res.status === 410) {
				if (params.poll) return { status: 'expired' };
				continue;
			}
			if (!res.ok) continue;
			const data = await res.json().catch(() => null);
			if (!data) continue;
			return {
				status: data.status || 'pending',
				mode: data.mode,
				handoffTicket: data.handoffTicket,
				user: data.user,
			};
		} catch {}
	}

	if (params.poll) {
		return { status: 'pending' };
	}
	throw new Error('QR-code of koppelcode niet gevonden of verlopen.');
}

export async function listPendingMobileQrDevices(domain?: string): Promise<Array<{ token: string; pairCode: string; deviceInfo: string; expiresAt: number; resolvedApiBase: string }>> {
	const bases = resolveQrCandidateBases(domain).slice(0, 2);
	const headers = buildMobileQrHeaders();
	const seenTokens = new Set<string>();
	const results: Array<{ token: string; pairCode: string; deviceInfo: string; expiresAt: number; resolvedApiBase: string }> = [];

	await Promise.all(
		bases.map(async (base) => {
			try {
				const controller = new AbortController();
				const timeout = setTimeout(() => controller.abort(), base.startsWith('http://') ? 2500 : 5000);
				const res = await fetch(`${base}/secure/auth/qr?list=true`, {
					method: 'GET',
					headers,
					signal: controller.signal,
				});
				clearTimeout(timeout);
				if (!res.ok) return;
				const data = await res.json().catch(() => null);
				if (Array.isArray(data?.pending)) {
					for (const item of data.pending) {
						if (item?.token && !seenTokens.has(item.token)) {
							seenTokens.add(item.token);
							results.push({
								token: item.token,
								pairCode: item.pairCode,
								deviceInfo: item.deviceInfo || 'Crea-Accent Toestel',
								expiresAt: Number(item.expiresAt || Date.now() + 60000),
								resolvedApiBase: base,
							});
						}
					}
				}
			} catch {}
		})
	);

	return results.sort((a, b) => b.expiresAt - a.expiresAt);
}
