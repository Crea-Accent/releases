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

function resolvePreferredApiBases(domainOverride?: string): string[] {
	const meta = getCachedMobileMetadata();
	const detectedIp = detectExpoPackagerLanIp();
	const isDev = typeof __DEV__ !== 'undefined' && __DEV__;
	const candidateHosts = Array.from(new Set([detectedIp, isDev ? '172.16.10.195' : null, meta.lanHost].filter((h): h is string => Boolean(h && h.trim()))));
	const configuredBase = resolveMobileApiBaseUrl(domainOverride);
	const bases: string[] = [];
	for (const host of candidateHosts) {
		const u1 = `http://${host}:4001`;
		if (!bases.includes(u1)) bases.push(u1);
	}
	if (!bases.includes(configuredBase)) {
		bases.push(configuredBase);
	}
	if (!isDev && !bases.includes(CLOUD_FALLBACK_BASE)) {
		bases.push(CLOUD_FALLBACK_BASE);
	}
	return bases;
}

async function fetchStudioJson<T>(path: string, init?: RequestInit, domainOverride?: string): Promise<T> {
	const bases = resolvePreferredApiBases(domainOverride);
	const cleanPath = path.startsWith('/') ? path : `/${path}`;

	const meta = getCachedMobileMetadata();
	const activeMobileActor = String(meta?.activeUserId || meta?.activeUserEmail || '').trim();
	const headers: Record<string, string> = {
		Accept: 'application/json',
		'Content-Type': 'application/json',
		...(activeMobileActor ? { Authorization: `Bearer ca_usr_${activeMobileActor}` } : {}),
		...((init?.headers as Record<string, string>) || {}),
	};

	let lastErr: any = null;
	for (let i = 0; i < bases.length; i++) {
		const base = bases[i];
		const isLast = i === bases.length - 1;
		const timeoutMs = base.startsWith('http://') ? 15000 : 20000;
		try {
			const controller = new AbortController();
			const timeout = setTimeout(() => controller.abort(), timeoutMs);
			const res = await fetch(`${base}${cleanPath}`, {
				...init,
				headers,
				signal: controller.signal,
			});
			clearTimeout(timeout);
			const rawText = await res.text();
			let parsedJson: any = null;
			try {
				parsedJson = rawText ? JSON.parse(rawText) : {};
			} catch {
				parsedJson = null;
			}
			if (res.ok && parsedJson !== null) {
				return parsedJson as T;
			}
			if (!isLast && (res.status >= 502 || parsedJson === null)) {
				continue;
			}
			const fallbackMsg = parsedJson?.error || parsedJson?.message || (parsedJson === null ? `Ongeldig serverantwoord (HTTP ${res.status} van ${base})` : `HTTP ${res.status} (${base})`);
			const httpErr: any = new Error(fallbackMsg);
			httpErr.status = res.status;
			throw httpErr;
		} catch (err: any) {
			lastErr = err;
			if (!isLast) {
				continue;
			}
		}
	}
	throw lastErr || new Error('Verbinding met Studio API mislukt');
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
	if (q.length < 2) {
		qs.set('excludeStandalone', '1');
	}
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
	const filtered = q.length >= 2 ? cleaned : cleaned.filter(isRealDossierSummary);
	return options?.activeOnly ? filtered.filter((d) => d.isActive !== false) : filtered;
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
		const timeoutMs = base.startsWith('http://') ? 15000 : 30000;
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
