/** @format */

import * as Haptics from 'expo-haptics';
import * as Notifications from 'expo-notifications';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Modal, Platform, RefreshControl, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import {
	fetchAllDossiers,
	fetchCalendarWorkspace,
	fetchUserAppearance,
	flushCalendarOfflineQueue,
	loginWithEmailPassword,
	lookupLoginAccount,
	saveUserAppearance,
	syncActiveWerkbonTimerToServer,
	type StudioCalendarEvent,
	type StudioDossierSummary,
	type StudioTeamMember,
	updateCalendarItem,
} from '../api';
import { subscribeOfflineQueueCount } from '../offlineQueue';
import { getEventTypeVisual } from '../agendaColors';
import { ensureAlwaysOnBackgroundLocationTracking, stopAlwaysOnBackgroundLocationTracking } from '../backgroundLocation';
import { CalendarEventModal } from '../components/CalendarEventModal';
import { MobileDevHeaderButton } from '../components/MobileDebugOverlay';
import {
	ActiveSessionChecklistModal,
	ActiveSessionMediaModal,
	type ActiveWerkbonTimer,
	ActiveWerkbonSessionModal,
	EasyParkBottomSessionBar,
	formatElapsedTimerHMS,
	getTimerElapsedMs,
	loadActiveWerkbonTimer,
	PauseWerkbonConfirmModal,
	pauseActiveWerkbonTimer,
	saveActiveWerkbonTimer,
	StartWerkbonModal,
	StopWerkbonModal,
} from '../components/WerkbonTimerModals';
import {
	Car,
	Check,
	ChevronDown,
	ChevronLeft,
	ChevronRight,
	ChevronUp,
	ClipboardList,
	Download,
	Eye,
	EyeOff,
	GripVertical,
	KeyRound,
	Laptop,
	ListChecks,
	LogOut,
	MapPin,
	Moon,
	Play,
	Plus,
	QrCode,
	RefreshCw,
	Sun,
	X,
} from '../icons';
import {
	CREA_ACCENT_HQ_COORDS,
	type DrivingTimeEstimate,
	geocodeAddress,
	getDrivingEstimateToAddress,
	getEffectiveEventLocation,
	getOfficeDrivingEstimateToAddress,
	getUserCurrentCoords,
	haversineDistanceKm,
	openDrivingNavigation,
	openNavigationAppPicker,
	shouldShowDrivingTimeForEvent,
} from '../location';
import { type MobileMetadata, saveMobileMetadata } from '../metadata';
import { syncPersistentWerkbonTimerNotification, WERKBON_ACTION_PAUSE, WERKBON_ACTION_RESUME, WERKBON_ACTION_STOP, WERKBON_TIMER_NOTIFICATION_ID } from '../notifications';
import { type MobileThemePalette, STUDIO_ACCENT_PRESETS } from '../theme';
import { MobileUpdateNotesModal } from '../components/MobileUpdateNotesModal';
import { checkMobileRelease, MOBILE_CLIENT_VERSION, type MobileUpdateCheckResult, openMobileUpdateInstaller } from '../updater';

interface AgendaScreenProps {
	metadata: MobileMetadata;
	onMetadataChange: (next: MobileMetadata) => void;
	theme: MobileThemePalette;
	openAccountSignal?: number;
	refreshAgendaSignal?: number;
	onOpenQrModal?: (opts?: { tab?: 'scan' | 'show'; payload?: string | null }) => void;
	onAccountModalClose?: () => void;
}

const WEEKDAY_LABELS = ['Ma', 'Di', 'Wo', 'Do', 'Vr', 'Za', 'Zo'];
const HOUR_HEIGHT = 60; // 1px per minute
const GRID_TOP_OFFSET = 8;
const RED_NOW_COLOR = '#ef4444';

function toDateKey(dateOrIso: Date | string): string {
	const d = typeof dateOrIso === 'string' ? new Date(dateOrIso) : new Date(dateOrIso);
	if (Number.isNaN(d.getTime())) return '';
	const y = d.getFullYear();
	const m = String(d.getMonth() + 1).padStart(2, '0');
	const day = String(d.getDate()).padStart(2, '0');
	return `${y}-${m}-${day}`;
}

function getDayStartMs(dateOrIso: Date | string): number {
	const d = typeof dateOrIso === 'string' ? new Date(dateOrIso) : new Date(dateOrIso);
	d.setHours(0, 0, 0, 0);
	return d.getTime();
}

function getEffectiveEndDayMs(startIso: string, endIso: string): number {
	const sDay = getDayStartMs(startIso);
	const rawEnd = new Date(endIso);
	const adjustedEnd = rawEnd.getHours() === 0 && rawEnd.getMinutes() === 0 && rawEnd.getTime() > new Date(startIso).getTime() ? new Date(rawEnd.getTime() - 1) : rawEnd;
	return Math.max(sDay, getDayStartMs(adjustedEnd));
}

function isDayInEventSpan(dayDate: Date, ev: { startAt: string; endAt: string }): boolean {
	const targetMs = getDayStartMs(dayDate);
	const sMs = getDayStartMs(ev.startAt);
	const eMs = getEffectiveEndDayMs(ev.startAt, ev.endAt);
	return targetMs >= sMs && targetMs <= eMs;
}

function getEventDurationMinutes(ev: StudioCalendarEvent): number {
	if (ev.estimatedDurationMinutes && ev.estimatedDurationMinutes > 0) {
		return ev.estimatedDurationMinutes;
	}
	if (ev.isAllDay) return 60;
	const diff = Math.round((new Date(ev.endAt).getTime() - new Date(ev.startAt).getTime()) / 60000);
	return diff > 0 && diff < 1440 ? diff : 60;
}

function formatMinsToHHMM(totalMins: number): string {
	const clamped = Math.max(0, Math.min(24 * 60, Math.round(totalMins)));
	const h = Math.floor(clamped / 60);
	const m = clamped % 60;
	return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function getInitials(name = ''): string {
	const cleaned = name.replace(/\b(?:crea[\s-]*accent|bvba|bv)\b/gi, '').trim();
	const parts = cleaned.split(/\s+/).filter(Boolean);
	if (parts.length === 0) return 'CA';
	if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
	return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

function getEventChecklistSummary(ev: StudioCalendarEvent): { total: number; done: number; label: string } | null {
	if (!Array.isArray(ev.checklist) || ev.checklist.length === 0) return null;
	const done = ev.checklist.filter((c) => c.done).length;
	return { total: ev.checklist.length, done, label: `${done}/${ev.checklist.length}` };
}

type CalendarViewMode = 'day' | 'week' | 'month';

function getTwoFingerDistance(touches: any[]): number {
	if (!Array.isArray(touches) || touches.length < 2) return 0;
	const t0 = touches[0];
	const t1 = touches[1];
	const x0 = Number(t0?.pageX ?? t0?.locationX ?? 0);
	const y0 = Number(t0?.pageY ?? t0?.locationY ?? 0);
	const x1 = Number(t1?.pageX ?? t1?.locationX ?? 0);
	const y1 = Number(t1?.pageY ?? t1?.locationY ?? 0);
	return Math.hypot(x1 - x0, y1 - y0);
}

interface PositionedDayEvent {
	event: StudioCalendarEvent;
	startMins: number;
	endMins: number;
	top: number;
	height: number;
	colIndex: number;
	totalCols: number;
}

interface DragState {
	event: StudioCalendarEvent;
	source: 'grid' | 'queue';
	durationMins: number;
	pageY: number;
	dropTarget: 'grid' | 'queue';
	snappedStartMins: number;
}

export function AgendaScreen({ metadata, onMetadataChange, theme, openAccountSignal, refreshAgendaSignal, onOpenQrModal, onAccountModalClose }: AgendaScreenProps) {
	const scrollRef = useRef<any>(null);
	const gridViewportRef = useRef<any>(null);
	const queueTrayRef = useRef<any>(null);
	const scrollOffsetRef = useRef<number>(0);
	const gridViewportBoundsRef = useRef<{ top: number; height: number }>({ top: 130, height: 420 });
	const queueTrayTopRef = useRef<number>(560);
	const lastTouchYRef = useRef<number>(0);
	const lastSnappedMinsRef = useRef<number>(-1);
	const hasInitialScrolled = useRef<boolean>(false);

	const [loading, setLoading] = useState(true);
	const [refreshing, setRefreshing] = useState(false);
	const [pendingOfflineCount, setPendingOfflineCount] = useState(0);
	const [syncingOffline, setSyncingOffline] = useState(false);
	const [events, setEvents] = useState<StudioCalendarEvent[]>([]);
	const [queuedTasks, setQueuedTasks] = useState<StudioCalendarEvent[]>([]);
	const [teamMembers, setTeamMembers] = useState<StudioTeamMember[]>([]);
	const [dossiers, setDossiers] = useState<StudioDossierSummary[]>([]);

	const [activeDay, setActiveDay] = useState<Date>(() => {
		const d = new Date();
		d.setHours(0, 0, 0, 0);
		return d;
	});

	const [queueExpanded, setQueueExpanded] = useState<boolean>(false);
	const [dragState, setDragState] = useState<DragState | null>(null);
	const [viewMode, setViewMode] = useState<CalendarViewMode>('day');
	const [hourHeight, setHourHeight] = useState<number>(HOUR_HEIGHT);
	const [isPinching, setIsPinching] = useState<boolean>(false);
	const pinchRef = useRef<{
		active: boolean;
		initialDistance: number;
		initialHourHeight: number;
		initialMode: CalendarViewMode;
		lastMode: CalendarViewMode;
	}>({
		active: false,
		initialDistance: 0,
		initialHourHeight: HOUR_HEIGHT,
		initialMode: 'day',
		lastMode: 'day',
	});

	// Live clock for the red current-time line
	const [now, setNow] = useState<Date>(() => new Date());

	// Active Werkbon Start/Pause/Stop Timer state
	const [activeTimer, setActiveTimer] = useState<ActiveWerkbonTimer | null>(null);
	const activeTimerRef = useRef<ActiveWerkbonTimer | null>(null);
	const hasLoadedLocalTimerRef = useRef<boolean>(false);
	const hasSyncedInitialTimerRef = useRef<boolean>(false);
	const lastLocalTimerMutationMsRef = useRef<number>(0);
	const [timerTickMs, setTimerTickMs] = useState<number>(() => Date.now());
	const [startModalOpen, setStartModalOpen] = useState<boolean>(false);
	const [switchingIntervention, setSwitchingIntervention] = useState<boolean>(false);
	const [sessionSheetOpen, setSessionSheetOpen] = useState<boolean>(false);
	const [sessionChecklistOpen, setSessionChecklistOpen] = useState<boolean>(false);
	const [sessionMediaOpen, setSessionMediaOpen] = useState<boolean>(false);
	const [pauseConfirmModalOpen, setPauseConfirmModalOpen] = useState<boolean>(false);
	const [stopModalOpen, setStopModalOpen] = useState<boolean>(false);

	useEffect(() => {
		activeTimerRef.current = activeTimer;
	}, [activeTimer]);

	const activeTimerUserKey = (metadata.activeUserEmail || metadata.activeUserId || '').trim().toLowerCase();

	useEffect(() => {
		let cancelled = false;
		hasSyncedInitialTimerRef.current = false;
		hasLoadedLocalTimerRef.current = false;
		activeTimerRef.current = null;
		setActiveTimer(null);
		setSessionSheetOpen(false);
		setPauseConfirmModalOpen(false);
		setStopModalOpen(false);

		if (!activeTimerUserKey) {
			hasLoadedLocalTimerRef.current = true;
			void syncPersistentWerkbonTimerNotification(null, '0:00:00', { silentUpdate: true });
			void stopAlwaysOnBackgroundLocationTracking();
			return () => {
				cancelled = true;
			};
		}

		void ensureAlwaysOnBackgroundLocationTracking({
			userKey: activeTimerUserKey,
			userId: metadata.activeUserId,
			userEmail: metadata.activeUserEmail,
			userName: metadata.activeUserName,
			domain: metadata.domain,
		});

		void loadActiveWerkbonTimer(activeTimerUserKey).then((saved) => {
			if (cancelled) return;
			hasLoadedLocalTimerRef.current = true;
			if (saved) {
				activeTimerRef.current = saved;
				setActiveTimer(saved);
			}
		});

		return () => {
			cancelled = true;
		};
	}, [activeTimerUserKey]);

	// Sync persistent push notification silently whenever activeTimer state changes or when moving to background
	useEffect(() => {
		if (!hasLoadedLocalTimerRef.current && !activeTimer) return;
		void syncPersistentWerkbonTimerNotification(activeTimer, activeTimer ? formatElapsedTimerHMS(activeTimer) : '0:00:00', { silentUpdate: true });
		if (!activeTimer) return;

		const tick = setInterval(() => {
			setTimerTickMs(Date.now());
		}, 1000);

		const appStateSub = AppState.addEventListener('change', (nextState) => {
			if (nextState === 'background') {
				void syncPersistentWerkbonTimerNotification(activeTimer, formatElapsedTimerHMS(activeTimer, Date.now()), { silentUpdate: true });
			}
		});

		return () => {
			clearInterval(tick);
			appStateSub.remove();
		};
	}, [activeTimer?.eventId, activeTimer?.isPaused, activeTimer?.travelPhase, activeTimer?.werkbonCode]);

	// Listen for Pause / Resume / Stop actions tapped directly on the persistent push notification
	useEffect(() => {
		const handleNotificationResponse = (response: any) => {
			if (!response) return;
			const actionId = response.actionIdentifier;
			const reqId = response.notification?.request?.identifier;
			const dataType = response.notification?.request?.content?.data?.type;
			const isTimerNotif = reqId === WERKBON_TIMER_NOTIFICATION_ID || dataType === 'werkbon_timer';
			if (!isTimerNotif) return;

			// Re-assert sticky notification immediately so Android does not dismiss it before user confirms
			if (activeTimer) {
				void syncPersistentWerkbonTimerNotification(activeTimer, formatElapsedTimerHMS(activeTimer, Date.now()), { silentUpdate: true });
			}

			if (actionId === WERKBON_ACTION_PAUSE || actionId === WERKBON_ACTION_RESUME) {
				setSessionSheetOpen(false);
				setStopModalOpen(false);
				setPauseConfirmModalOpen(true);
				try {
					Notifications.clearLastNotificationResponse();
				} catch {}
			} else if (actionId === WERKBON_ACTION_STOP) {
				setSessionSheetOpen(false);
				setPauseConfirmModalOpen(false);
				setStopModalOpen(true);
				try {
					Notifications.clearLastNotificationResponse();
				} catch {}
			} else {
				setSessionSheetOpen(true);
				try {
					Notifications.clearLastNotificationResponse();
				} catch {}
			}
		};

		try {
			const lastResp = Notifications.getLastNotificationResponse();
			if (lastResp) {
				handleNotificationResponse(lastResp);
			}
		} catch {}

		const sub = Notifications.addNotificationResponseReceivedListener((response) => {
			handleNotificationResponse(response);
		});

		return () => {
			sub.remove();
		};
	}, [activeTimer]);

	// Passive dwell state for today's scheduled werkbonnen (auto-tracks driving Heenrit/Terugrit even without an active work timer)
	const passiveSiteDwellRef = useRef<Record<string, { onSiteSinceMs?: number; offSiteSinceMs?: number; targetLat?: number; targetLon?: number }>>({});
	const wasAtOfficeOrSiteRef = useRef<boolean>(false);
	const lastOriginDepartureMsRef = useRef<number | null>(null);

	const commitOnSiteArrival = useCallback(
		async (curTimer: ActiveWerkbonTimer, nowMs = Date.now()) => {
			const matchedEv = events.find((e) => e.id === curTimer.eventId) || queuedTasks.find((e) => e.id === curTimer.eventId) || null;
			const effAddr = curTimer.locationAddress || (matchedEv ? getEffectiveEventLocation(matchedEv, dossiers) : '') || '';
			const officeEst = effAddr ? await getOfficeDrivingEstimateToAddress(effAddr, new Date(nowMs)) : null;
			const distanceKm = Math.max(0, Number(curTimer.distanceKm || officeEst?.distanceKm || matchedEv?.werkbon?.distanceKm || 0));
			const candidateStart = curTimer.onSiteSinceCandidateMs || nowMs;
			const departRefMs = lastOriginDepartureMsRef.current && candidateStart - lastOriginDepartureMsRef.current <= 3 * 3600000 ? lastOriginDepartureMsRef.current : curTimer.startedAtMs;
			const actualDriveMins = candidateStart - departRefMs >= 120000 && candidateStart - departRefMs <= 3 * 3600000 ? Math.round((candidateStart - departRefMs) / 60000) : 0;
			const travelMins = Math.max(1, actualDriveMins > 0 ? Math.max(actualDriveMins, officeEst?.durationMinutes || 1) : curTimer.outboundTravelMinutes || officeEst?.durationMinutes || 15);
			const arrivedClock = new Date(nowMs).toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' });
			const driverLabel = curTimer.technicianNames?.[0] || metadata.activeUserName || 'Chauffeur';
			const kmStr = distanceKm > 0 ? `${String(distanceKm).replace('.', ',')} km` : 'auto km';
			const travelMemo = `[Auto-GPS Verplaatsing] Chauffeur: ${driverLabel} | Heenrit: ${travelMins} min rijtijd (incl. verkeer) | Afstand (Kantoor -> werf): ${kmStr} | Gearriveerd op werf om ${arrivedClock} (3-5 min op locatie).`;

			const nextTimer: ActiveWerkbonTimer = {
				...curTimer,
				locationAddress: effAddr || curTimer.locationAddress,
				travelPhase: 'on_site',
				arrivedOnSiteAtMs: nowMs,
				onSiteSinceCandidateMs: undefined,
				offSiteSinceCandidateMs: undefined,
				outboundTravelMinutes: travelMins,
				distanceKm: distanceKm > 0 ? distanceKm : curTimer.distanceKm,
				travelMemo,
			};

			lastLocalTimerMutationMsRef.current = Date.now();
			activeTimerRef.current = nextTimer;
			setActiveTimer(nextTimer);
			void saveActiveWerkbonTimer(nextTimer, activeTimerUserKey);
			void syncActiveWerkbonTimerToServer(metadata.activeUserEmail || metadata.activeUserId, nextTimer, metadata.domain);
			void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});

			const isWbEvent = Boolean(matchedEv ? matchedEv.eventType === 'werkbon' || matchedEv.werkbon?.isWerkbon : (curTimer.isWerkbon ?? Boolean(curTimer.werkbonCode)));
			if (!isWbEvent) return;

			try {
				const nextWb = {
					...(matchedEv?.werkbon || {}),
					isWerkbon: true,
					code: nextTimer.werkbonCode || matchedEv?.werkbon?.code,
					status: 'in_progress',
					workedHours: matchedEv?.werkbon?.workedHours,
					distanceKm: nextTimer.distanceKm,
					outboundTravelMinutes: travelMins,
					travelPhase: 'on_site',
					arrivedOnSiteAt: new Date(nowMs).toISOString(),
					travelMemo,
					driverId: nextTimer.technicianIds?.[0] || matchedEv?.werkbon?.driverId,
					driverName: nextTimer.technicianNames?.[0] || matchedEv?.werkbon?.driverName || driverLabel,
					technicianIds: nextTimer.technicianIds || matchedEv?.werkbon?.technicianIds,
					technicianNames: nextTimer.technicianNames || matchedEv?.werkbon?.technicianNames,
					technicianEmails: nextTimer.technicianEmails || matchedEv?.werkbon?.technicianEmails,
					memberSession: {
						userId: metadata.activeUserId || metadata.activeUserEmail,
						userName: metadata.activeUserName,
						userEmail: metadata.activeUserEmail,
						travelPhase: 'on_site',
						startedAt: new Date(nextTimer.startedAtMs).toISOString(),
						arrivedOnSiteAt: new Date(nowMs).toISOString(),
						outboundTravelMinutes: travelMins,
						distanceKm: nextTimer.distanceKm,
						isPaused: Boolean(nextTimer.isPaused),
						updatedAt: new Date(nowMs).toISOString(),
					},
				};
				const saved = await updateCalendarItem(
					{
						eventId: nextTimer.eventId,
						graphEventId: nextTimer.graphEventId,
						userId: metadata.activeUserEmail || metadata.activeUserId,
						eventType: 'werkbon',
						syncToOutlook: false,
						werkbon: nextWb,
						eventSnapshot: matchedEv || undefined,
					},
					metadata.domain
				);
				if (saved) {
					setEvents((prev) => prev.map((e) => (e.id === saved.id ? { ...e, ...saved } : e)));
				}
			} catch {}
		},
		[dossiers, events, metadata.activeUserEmail, metadata.activeUserId, metadata.activeUserName, metadata.domain, queuedTasks]
	);

	const commitReturnTripStart = useCallback(
		async (curTimer: ActiveWerkbonTimer, nowMs = Date.now()) => {
			const matchedEv = events.find((e) => e.id === curTimer.eventId) || queuedTasks.find((e) => e.id === curTimer.eventId) || null;
			const effAddr = curTimer.locationAddress || (matchedEv ? getEffectiveEventLocation(matchedEv, dossiers) : '') || '';
			const officeEst = effAddr ? await getOfficeDrivingEstimateToAddress(effAddr, new Date(nowMs)) : null;
			const distanceKm = Math.max(0, Number(curTimer.distanceKm || officeEst?.distanceKm || matchedEv?.werkbon?.distanceKm || 0));
			const outboundMins = Math.max(1, curTimer.outboundTravelMinutes || officeEst?.durationMinutes || 15);
			const returnMins = Math.max(1, officeEst?.durationMinutes || outboundMins);
			const arrivedClock = curTimer.arrivedOnSiteAtMs ? new Date(curTimer.arrivedOnSiteAtMs).toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' }) : '';
			const departedClock = new Date(nowMs).toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' });
			const driverLabel = curTimer.technicianNames?.[0] || metadata.activeUserName || 'Chauffeur';
			const kmStr = distanceKm > 0 ? `${String(distanceKm).replace('.', ',')} km` : 'auto km';
			const travelMemo = `[Auto-GPS Verplaatsing] Chauffeur: ${driverLabel} | Heenrit: ${outboundMins} min rijtijd (${kmStr} vanaf kantoor${arrivedClock ? `, aankomst ${arrivedClock}` : ''}) | Terugrit gestart om ${departedClock} (>3-5 min werf verlaten, terugrit ~${returnMins} min incl. verkeer / ${kmStr}).`;

			// Keep the live timer running during return trip so return driving time is tracked until Stop.
			// Immediately lock in and save the on-site worked hours up to departureMs to update the Werkuren line in Cafca.
			const departureMs = curTimer.offSiteSinceCandidateMs || nowMs;
			const workStartMs = curTimer.arrivedOnSiteAtMs || curTimer.startedAtMs;
			const onSiteMs = curTimer.isPaused ? getTimerElapsedMs(curTimer, departureMs) : Math.max(0, departureMs - workStartMs) + Math.max(0, Number(curTimer.accumulatedMs || 0));
			const onSiteHrs = Math.max(0.25, Math.round((onSiteMs / 3600000) * 100) / 100);
			const nextWorkedHours = Math.round(((curTimer.priorWorkedHours || 0) + onSiteHrs) * 100) / 100;
			const nextTimer: ActiveWerkbonTimer = {
				...curTimer,
				locationAddress: effAddr || curTimer.locationAddress,
				travelPhase: 'return_trip',
				returnTripStartedAtMs: nowMs,
				offSiteSinceCandidateMs: undefined,
				outboundTravelMinutes: outboundMins,
				returnTravelMinutes: returnMins,
				distanceKm: distanceKm > 0 ? distanceKm : curTimer.distanceKm,
				travelMemo,
			};

			lastLocalTimerMutationMsRef.current = Date.now();
			activeTimerRef.current = nextTimer;
			setActiveTimer(nextTimer);
			void saveActiveWerkbonTimer(nextTimer, activeTimerUserKey);
			void syncActiveWerkbonTimerToServer(metadata.activeUserEmail || metadata.activeUserId, nextTimer, metadata.domain);
			void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});

			const isWbEvent = Boolean(matchedEv ? matchedEv.eventType === 'werkbon' || matchedEv.werkbon?.isWerkbon : (curTimer.isWerkbon ?? Boolean(curTimer.werkbonCode)));
			if (!isWbEvent) return;

			try {
				const nextWb = {
					...(matchedEv?.werkbon || {}),
					isWerkbon: true,
					code: nextTimer.werkbonCode || matchedEv?.werkbon?.code,
					status: 'in_progress',
					workedHours: nextWorkedHours,
					distanceKm: nextTimer.distanceKm,
					outboundTravelMinutes: outboundMins,
					returnTravelMinutes: returnMins,
					travelPhase: 'return_trip',
					arrivedOnSiteAt: nextTimer.arrivedOnSiteAtMs ? new Date(nextTimer.arrivedOnSiteAtMs).toISOString() : matchedEv?.werkbon?.arrivedOnSiteAt,
					returnTripStartedAt: new Date(nowMs).toISOString(),
					travelMemo,
					driverId: nextTimer.technicianIds?.[0] || matchedEv?.werkbon?.driverId,
					driverName: nextTimer.technicianNames?.[0] || matchedEv?.werkbon?.driverName || driverLabel,
					technicianIds: nextTimer.technicianIds || matchedEv?.werkbon?.technicianIds,
					technicianNames: nextTimer.technicianNames || matchedEv?.werkbon?.technicianNames,
					technicianEmails: nextTimer.technicianEmails || matchedEv?.werkbon?.technicianEmails,
					memberSession: {
						userId: metadata.activeUserId || metadata.activeUserEmail,
						userName: metadata.activeUserName,
						userEmail: metadata.activeUserEmail,
						travelPhase: 'return_trip',
						startedAt: new Date(nextTimer.startedAtMs).toISOString(),
						arrivedOnSiteAt: nextTimer.arrivedOnSiteAtMs ? new Date(nextTimer.arrivedOnSiteAtMs).toISOString() : undefined,
						returnTripStartedAt: new Date(nowMs).toISOString(),
						outboundTravelMinutes: outboundMins,
						returnTravelMinutes: returnMins,
						distanceKm: nextTimer.distanceKm,
						workedHours: nextWorkedHours,
						isPaused: Boolean(nextTimer.isPaused),
						updatedAt: new Date(nowMs).toISOString(),
					},
				};
				const saved = await updateCalendarItem(
					{
						eventId: nextTimer.eventId,
						graphEventId: nextTimer.graphEventId,
						userId: metadata.activeUserEmail || metadata.activeUserId,
						eventType: 'werkbon',
						syncToOutlook: false,
						werkbon: nextWb,
						eventSnapshot: matchedEv || undefined,
					},
					metadata.domain
				);
				if (saved) {
					setEvents((prev) => prev.map((e) => (e.id === saved.id ? { ...e, ...saved } : e)));
				}
			} catch {}
		},
		[dossiers, events, metadata.activeUserEmail, metadata.activeUserId, metadata.activeUserName, metadata.domain, queuedTasks]
	);

	const finalizePreviousWerkbonForSwitch = useCallback(
		async (prevTimer: ActiveWerkbonTimer, nowMs = Date.now(), pendelEndMs = nowMs) => {
			const matchedPrevEv = events.find((e) => e.id === prevTimer.eventId) || queuedTasks.find((e) => e.id === prevTimer.eventId) || null;
			const pendelStartMs = prevTimer.returnTripStartedAtMs || nowMs;
			const isAlreadyCommuting = prevTimer.travelPhase === 'return_trip';
			const pendelMins = isAlreadyCommuting ? Math.max(1, Math.round((pendelEndMs - pendelStartMs) / 60000)) : 0;

			let prevWorkedHours = Number(matchedPrevEv?.werkbon?.workedHours || 0);
			if (!(prevWorkedHours > 0) || !isAlreadyCommuting) {
				const workStartMs = prevTimer.arrivedOnSiteAtMs || prevTimer.startedAtMs;
				const workEndMs = isAlreadyCommuting ? pendelStartMs : nowMs;
				const onSiteMs = prevTimer.isPaused ? getTimerElapsedMs(prevTimer, workEndMs) : Math.max(0, workEndMs - workStartMs) + Math.max(0, Number(prevTimer.accumulatedMs || 0));
				const onSiteHrs = Math.max(0.25, Math.round((onSiteMs / 3600000) * 100) / 100);
				prevWorkedHours = Math.round(((prevTimer.priorWorkedHours || 0) + onSiteHrs) * 100) / 100;
			}

			try {
				const prevWb = {
					...(matchedPrevEv?.werkbon || {}),
					isWerkbon: true,
					code: prevTimer.werkbonCode || matchedPrevEv?.werkbon?.code,
					status: 'signed',
					workedHours: prevWorkedHours,
					distanceKm: prevTimer.distanceKm || matchedPrevEv?.werkbon?.distanceKm,
					outboundTravelMinutes: prevTimer.outboundTravelMinutes || matchedPrevEv?.werkbon?.outboundTravelMinutes,
					returnTravelMinutes: pendelMins > 0 ? pendelMins : prevTimer.returnTravelMinutes || matchedPrevEv?.werkbon?.returnTravelMinutes,
					travelPhase: 'return_trip',
					arrivedOnSiteAt: prevTimer.arrivedOnSiteAtMs ? new Date(prevTimer.arrivedOnSiteAtMs).toISOString() : matchedPrevEv?.werkbon?.arrivedOnSiteAt,
					returnTripStartedAt: new Date(pendelStartMs).toISOString(),
					travelMemo: prevTimer.travelMemo || matchedPrevEv?.werkbon?.travelMemo,
					driverId: prevTimer.technicianIds?.[0] || matchedPrevEv?.werkbon?.driverId,
					driverName: prevTimer.technicianNames?.[0] || matchedPrevEv?.werkbon?.driverName,
					technicianIds: prevTimer.technicianIds || matchedPrevEv?.werkbon?.technicianIds,
					technicianNames: prevTimer.technicianNames || matchedPrevEv?.werkbon?.technicianNames,
					technicianEmails: prevTimer.technicianEmails || matchedPrevEv?.werkbon?.technicianEmails,
					memberSession: {
						userId: metadata.activeUserId || metadata.activeUserEmail,
						userName: metadata.activeUserName,
						userEmail: metadata.activeUserEmail,
						travelPhase: 'return_trip',
						startedAt: new Date(prevTimer.startedAtMs).toISOString(),
						arrivedOnSiteAt: prevTimer.arrivedOnSiteAtMs ? new Date(prevTimer.arrivedOnSiteAtMs).toISOString() : undefined,
						returnTripStartedAt: new Date(pendelStartMs).toISOString(),
						outboundTravelMinutes: prevTimer.outboundTravelMinutes || undefined,
						returnTravelMinutes: pendelMins > 0 ? pendelMins : prevTimer.returnTravelMinutes || undefined,
						distanceKm: prevTimer.distanceKm || undefined,
						workedHours: prevWorkedHours,
						isPaused: false,
						updatedAt: new Date(nowMs).toISOString(),
					},
				};
				const savedPrev = await updateCalendarItem(
					{
						eventId: prevTimer.eventId,
						graphEventId: prevTimer.graphEventId,
						userId: metadata.activeUserEmail || metadata.activeUserId,
						eventType: 'werkbon',
						syncToOutlook: false,
						werkbon: prevWb,
						eventSnapshot: matchedPrevEv || undefined,
					},
					metadata.domain
				);
				if (savedPrev) {
					setEvents((prev) => prev.map((e) => (e.id === savedPrev.id ? { ...e, ...savedPrev } : e)));
				}
			} catch {}

			return { pendelMins, pendelStartMs };
		},
		[events, metadata.activeUserEmail, metadata.activeUserId, metadata.domain, queuedTasks]
	);

	const commitAutoSwitchToNextWerkbon = useCallback(
		async (prevTimer: ActiveWerkbonTimer, nextEv: StudioCalendarEvent, nowMs: number, arrivalSinceMs: number, targetLat: number, targetLon: number) => {
			const { pendelMins, pendelStartMs } = await finalizePreviousWerkbonForSwitch(prevTimer, nowMs, arrivalSinceMs);
			const effAddr = getEffectiveEventLocation(nextEv, dossiers) || '';
			const officeEst = effAddr ? await getOfficeDrivingEstimateToAddress(effAddr, new Date(nowMs)) : null;
			const interSiteDistKm =
				typeof prevTimer.targetLat === 'number' && typeof prevTimer.targetLon === 'number'
					? Math.round(haversineDistanceKm(prevTimer.targetLat, prevTimer.targetLon, targetLat, targetLon) * 1.3 * 10) / 10
					: 0;
			const distanceKm = Math.max(0, interSiteDistKm > 0 ? interSiteDistKm : Number(nextEv.werkbon?.distanceKm || officeEst?.distanceKm || 0));
			const outboundMins = Math.max(1, pendelMins > 0 ? pendelMins : officeEst?.durationMinutes || 15);
			const arrivedClock = new Date(nowMs).toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' });
			const driverLabel = nextEv.werkbon?.driverName || prevTimer.technicianNames?.[0] || metadata.activeUserName || 'Chauffeur';
			const kmStr = distanceKm > 0 ? `${String(distanceKm).replace('.', ',')} km` : 'auto km';
			const travelMemo = `[Auto-GPS Pendel] Chauffeur: ${driverLabel} | Heenrit (vanaf vorige werf): ${outboundMins} min (${kmStr}) | Gearriveerd om ${arrivedClock}.`;
			const linked = nextEv.linkedTargets?.[0];

			const nextTimer: ActiveWerkbonTimer = {
				eventId: nextEv.id,
				graphEventId: nextEv.graphEventId,
				werkbonCode: nextEv.werkbon?.code,
				subject: nextEv.subject,
				dossierName: linked ? `${linked.dossierCode} · ${linked.dossierName}` : undefined,
				locationAddress: effAddr || undefined,
				targetLat,
				targetLon,
				travelPhase: 'on_site',
				arrivedOnSiteAtMs: nowMs,
				outboundTravelMinutes: outboundMins,
				distanceKm: distanceKm > 0 ? distanceKm : undefined,
				travelMemo,
				startedAtMs: pendelStartMs,
				priorWorkedHours: Number(nextEv.werkbon?.workedHours || 0),
				priorMaterials: nextEv.werkbon?.materials || '',
				technicianIds: prevTimer.technicianIds,
				technicianNames: prevTimer.technicianNames,
				technicianEmails: prevTimer.technicianEmails,
			};

			lastLocalTimerMutationMsRef.current = Date.now();
			activeTimerRef.current = nextTimer;
			setActiveTimer(nextTimer);
			setTimerTickMs(nowMs);
			void saveActiveWerkbonTimer(nextTimer, activeTimerUserKey);
			void syncActiveWerkbonTimerToServer(metadata.activeUserEmail || metadata.activeUserId, nextTimer, metadata.domain);
			void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});

			try {
				const savedNext = await updateCalendarItem(
					{
						eventId: nextEv.id,
						graphEventId: nextEv.graphEventId,
						userId: metadata.activeUserEmail || metadata.activeUserId,
						eventType: 'werkbon',
						syncToOutlook: false,
						isCompleted: false,
						werkbon: {
							...(nextEv.werkbon || {}),
							isWerkbon: true,
							status: 'in_progress',
							distanceKm: distanceKm > 0 ? distanceKm : nextEv.werkbon?.distanceKm,
							outboundTravelMinutes: outboundMins,
							travelPhase: 'on_site',
							arrivedOnSiteAt: new Date(nowMs).toISOString(),
							travelMemo,
							driverId: prevTimer.technicianIds?.[0] || nextEv.werkbon?.driverId,
							driverName: prevTimer.technicianNames?.[0] || nextEv.werkbon?.driverName || driverLabel,
							technicianIds: prevTimer.technicianIds || nextEv.werkbon?.technicianIds,
							technicianNames: prevTimer.technicianNames || nextEv.werkbon?.technicianNames,
							technicianEmails: prevTimer.technicianEmails || nextEv.werkbon?.technicianEmails,
							memberSession: {
								userId: metadata.activeUserId || metadata.activeUserEmail,
								userName: metadata.activeUserName,
								userEmail: metadata.activeUserEmail,
								travelPhase: 'on_site',
								startedAt: new Date(pendelStartMs).toISOString(),
								arrivedOnSiteAt: new Date(nowMs).toISOString(),
								outboundTravelMinutes: outboundMins,
								distanceKm: distanceKm > 0 ? distanceKm : nextEv.werkbon?.distanceKm,
								isPaused: false,
								updatedAt: new Date(nowMs).toISOString(),
							},
						},
						eventSnapshot: nextEv,
					},
					metadata.domain
				);
				if (savedNext) {
					setEvents((prev) => prev.map((e) => (e.id === savedNext.id ? { ...e, ...savedNext } : e)));
				}
			} catch {}
		},
		[dossiers, finalizePreviousWerkbonForSwitch, metadata.activeUserEmail, metadata.activeUserId, metadata.activeUserName, metadata.domain]
	);

	// Automatic 2-3 minute Geofence Watcher (strictly for driving time & km; werkbon completion remains manual)
	useEffect(() => {
		let cancelled = false;
		const GEOFENCE_DWELL_MS = 120000; // 2 minutes dwell threshold

		const checkGeofence = async () => {
			if (cancelled) return;
			const userCoords = await getUserCurrentCoords(true);
			if (cancelled || userCoords.source !== 'gps') return;
			const nowMs = Date.now();
			const distToOfficeKm = haversineDistanceKm(userCoords.lat, userCoords.lon, CREA_ACCENT_HQ_COORDS.lat, CREA_ACCENT_HQ_COORDS.lon);
			if (distToOfficeKm <= 0.45) {
				wasAtOfficeOrSiteRef.current = true;
				lastOriginDepartureMsRef.current = null;
			} else if (wasAtOfficeOrSiteRef.current && !lastOriginDepartureMsRef.current) {
				lastOriginDepartureMsRef.current = nowMs;
				wasAtOfficeOrSiteRef.current = false;
			}

			// A. Active timer geofence (if a manual work session is running)
			const cur = activeTimerRef.current;
			if (cur && cur.travelPhase !== 'return_trip') {
				const matchedEv = events.find((e) => e.id === cur.eventId) || queuedTasks.find((e) => e.id === cur.eventId) || null;
				const effAddr = cur.locationAddress || (matchedEv ? getEffectiveEventLocation(matchedEv, dossiers) : '') || '';
				if (effAddr) {
					let targetLat = cur.targetLat;
					let targetLon = cur.targetLon;
					if (typeof targetLat !== 'number' || typeof targetLon !== 'number') {
						const geocoded = await geocodeAddress(effAddr);
						if (geocoded && !cancelled) {
							targetLat = geocoded.lat;
							targetLon = geocoded.lon;
						}
					}
					const latest = activeTimerRef.current;
					if (!cancelled && latest && latest.eventId === cur.eventId && typeof targetLat === 'number' && typeof targetLon === 'number') {
						const distToSiteKm = haversineDistanceKm(userCoords.lat, userCoords.lon, targetLat, targetLon);
						if (latest.travelPhase !== 'on_site' && latest.travelPhase !== 'return_trip') {
							if (distToSiteKm <= 0.4) {
								const sinceMs = latest.onSiteSinceCandidateMs || nowMs;
								if (nowMs - sinceMs >= GEOFENCE_DWELL_MS) {
									await commitOnSiteArrival({ ...latest, targetLat, targetLon, locationAddress: effAddr, onSiteSinceCandidateMs: sinceMs }, nowMs);
								} else if (!latest.onSiteSinceCandidateMs || latest.targetLat !== targetLat) {
									const updated: ActiveWerkbonTimer = {
										...latest,
										locationAddress: effAddr,
										targetLat,
										targetLon,
										onSiteSinceCandidateMs: sinceMs,
									};
									activeTimerRef.current = updated;
									setActiveTimer(updated);
									void saveActiveWerkbonTimer(updated, activeTimerUserKey);
								}
							} else if (latest.onSiteSinceCandidateMs) {
								const cleared: ActiveWerkbonTimer = {
									...latest,
									onSiteSinceCandidateMs: undefined,
								};
								activeTimerRef.current = cleared;
								setActiveTimer(cleared);
								void saveActiveWerkbonTimer(cleared, activeTimerUserKey);
							}
						} else if (latest.travelPhase === 'on_site') {
							if (distToSiteKm > 0.45) {
								const offSinceMs = latest.offSiteSinceCandidateMs || nowMs;
								if (nowMs - offSinceMs >= GEOFENCE_DWELL_MS) {
									await commitReturnTripStart({ ...latest, targetLat, targetLon, locationAddress: effAddr, offSiteSinceCandidateMs: offSinceMs }, nowMs);
								} else if (!latest.offSiteSinceCandidateMs) {
									const updated: ActiveWerkbonTimer = {
										...latest,
										locationAddress: effAddr,
										targetLat,
										targetLon,
										offSiteSinceCandidateMs: offSinceMs,
									};
									activeTimerRef.current = updated;
									setActiveTimer(updated);
									void saveActiveWerkbonTimer(updated, activeTimerUserKey);
								}
							} else if (latest.offSiteSinceCandidateMs) {
								const cleared: ActiveWerkbonTimer = {
									...latest,
									offSiteSinceCandidateMs: undefined,
								};
								activeTimerRef.current = cleared;
								setActiveTimer(cleared);
								void saveActiveWerkbonTimer(cleared, activeTimerUserKey);
							}
						}
					}
				}
			}

			// B. Passive driving geofence for today's scheduled uncompleted werkbonnen (driving only; werkbon completion stays manual)
			const todayDate = new Date();
			const todayWerkbonnen = events.filter(
				(ev) => !ev.isCompleted && ev.id !== cur?.eventId && (ev.eventType === 'werkbon' || Boolean(ev.werkbon?.isWerkbon)) && isDayInEventSpan(todayDate, ev)
			);
			for (const wbEv of todayWerkbonnen) {
				if (cancelled) return;
				const phase = wbEv.werkbon?.travelPhase;
				if (phase === 'return_trip') continue;
				const effAddr = getEffectiveEventLocation(wbEv, dossiers);
				if (!effAddr) continue;

				const dwell = passiveSiteDwellRef.current[wbEv.id] || {};
				if (typeof dwell.targetLat !== 'number' || typeof dwell.targetLon !== 'number') {
					const geocoded = await geocodeAddress(effAddr);
					if (!geocoded || cancelled) continue;
					dwell.targetLat = geocoded.lat;
					dwell.targetLon = geocoded.lon;
				}
				const distKm = haversineDistanceKm(userCoords.lat, userCoords.lon, dwell.targetLat, dwell.targetLon);

				if (phase !== 'on_site') {
					if (distKm <= 0.35) {
						const sinceMs = dwell.onSiteSinceMs || nowMs;
						dwell.onSiteSinceMs = sinceMs;
						passiveSiteDwellRef.current[wbEv.id] = dwell;
						if (nowMs - sinceMs >= GEOFENCE_DWELL_MS) {
							delete dwell.onSiteSinceMs;
							wasAtOfficeOrSiteRef.current = true;
							if (cur && cur.travelPhase === 'return_trip' && typeof dwell.targetLat === 'number' && typeof dwell.targetLon === 'number') {
								await commitAutoSwitchToNextWerkbon(cur, wbEv, nowMs, sinceMs, dwell.targetLat, dwell.targetLon);
								return;
							}
							const officeEst = await getOfficeDrivingEstimateToAddress(effAddr, new Date(nowMs));
							const distanceKm = Math.max(0, Number(wbEv.werkbon?.distanceKm || officeEst?.distanceKm || 0));
							const gpsDriveMins =
								lastOriginDepartureMsRef.current && sinceMs - lastOriginDepartureMsRef.current >= 120000 && sinceMs - lastOriginDepartureMsRef.current <= 3 * 3600000
									? Math.round((sinceMs - lastOriginDepartureMsRef.current) / 60000)
									: 0;
							lastOriginDepartureMsRef.current = null;
							const travelMins = Math.max(
								1,
								gpsDriveMins > 0 ? Math.max(gpsDriveMins, officeEst?.durationMinutes || 1) : Number(wbEv.werkbon?.outboundTravelMinutes || officeEst?.durationMinutes || 15)
							);
							const arrivedClock = new Date(nowMs).toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' });
							const driverLabel = wbEv.werkbon?.driverName || wbEv.werkbon?.technicianNames?.[0] || metadata.activeUserName || 'Chauffeur';
							const kmStr = distanceKm > 0 ? `${String(distanceKm).replace('.', ',')} km` : 'auto km';
							const travelMemo = `[Auto-GPS Verplaatsing] Chauffeur: ${driverLabel} | Heenrit: ${travelMins} min rijtijd (incl. verkeer) | Afstand (Kantoor -> werf): ${kmStr} | Gearriveerd op werf om ${arrivedClock} (3-5 min op locatie).`;
							try {
								const saved = await updateCalendarItem(
									{
										eventId: wbEv.id,
										graphEventId: wbEv.graphEventId,
										userId: metadata.activeUserEmail || metadata.activeUserId,
										eventType: 'werkbon',
										syncToOutlook: false,
										isCompleted: false,
										werkbon: {
											...(wbEv.werkbon || {}),
											isWerkbon: true,
											status: wbEv.werkbon?.status === 'signed' ? 'in_progress' : wbEv.werkbon?.status || 'in_progress',
											distanceKm: distanceKm > 0 ? distanceKm : wbEv.werkbon?.distanceKm,
											outboundTravelMinutes: travelMins,
											travelPhase: 'on_site',
											arrivedOnSiteAt: new Date(nowMs).toISOString(),
											travelMemo,
										},
										eventSnapshot: wbEv,
									},
									metadata.domain
								);
								if (saved) {
									setEvents((prev) => prev.map((e) => (e.id === saved.id ? { ...e, ...saved } : e)));
								}
							} catch {}
						}
					} else if (dwell.onSiteSinceMs) {
						delete dwell.onSiteSinceMs;
						passiveSiteDwellRef.current[wbEv.id] = dwell;
					}
				} else if (phase === 'on_site') {
					if (distKm > 0.45) {
						const offSinceMs = dwell.offSiteSinceMs || nowMs;
						dwell.offSiteSinceMs = offSinceMs;
						passiveSiteDwellRef.current[wbEv.id] = dwell;
						if (nowMs - offSinceMs >= GEOFENCE_DWELL_MS) {
							delete dwell.offSiteSinceMs;
							const officeEst = await getOfficeDrivingEstimateToAddress(effAddr);
							const distanceKm = Math.max(0, Number(wbEv.werkbon?.distanceKm || officeEst?.distanceKm || 0));
							const outboundMins = Math.max(1, Number(wbEv.werkbon?.outboundTravelMinutes || officeEst?.durationMinutes || 15));
							const returnMins = Math.max(1, Number(officeEst?.durationMinutes || outboundMins));
							const arrivedClock = wbEv.werkbon?.arrivedOnSiteAt ? new Date(wbEv.werkbon.arrivedOnSiteAt).toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' }) : '';
							const departedClock = new Date(nowMs).toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' });
							const driverLabel = wbEv.werkbon?.driverName || wbEv.werkbon?.technicianNames?.[0] || metadata.activeUserName || 'Chauffeur';
							const kmStr = distanceKm > 0 ? `${String(distanceKm).replace('.', ',')} km` : 'auto km';
							const travelMemo = `[Auto-GPS Verplaatsing] Chauffeur: ${driverLabel} | Heenrit: ${outboundMins} min rijtijd (${kmStr} vanaf kantoor${arrivedClock ? `, aankomst ${arrivedClock}` : ''}) | Terugrit gestart om ${departedClock} (>3-5 min werf verlaten, terugrit ~${returnMins} min / ${kmStr}).`;
							try {
								const saved = await updateCalendarItem(
									{
										eventId: wbEv.id,
										graphEventId: wbEv.graphEventId,
										userId: metadata.activeUserEmail || metadata.activeUserId,
										eventType: 'werkbon',
										syncToOutlook: false,
										isCompleted: false,
										werkbon: {
											...(wbEv.werkbon || {}),
											isWerkbon: true,
											status: wbEv.werkbon?.status === 'signed' ? 'in_progress' : wbEv.werkbon?.status || 'in_progress',
											distanceKm: distanceKm > 0 ? distanceKm : wbEv.werkbon?.distanceKm,
											outboundTravelMinutes: outboundMins,
											returnTravelMinutes: returnMins,
											travelPhase: 'return_trip',
											returnTripStartedAt: new Date(nowMs).toISOString(),
											travelMemo,
										},
										eventSnapshot: wbEv,
									},
									metadata.domain
								);
								if (saved) {
									setEvents((prev) => prev.map((e) => (e.id === saved.id ? { ...e, ...saved } : e)));
								}
							} catch {}
						}
					} else if (dwell.offSiteSinceMs) {
						delete dwell.offSiteSinceMs;
						passiveSiteDwellRef.current[wbEv.id] = dwell;
					}
				}
			}
		};

		void checkGeofence();
		const interval = setInterval(() => {
			void checkGeofence();
		}, 20000);

		return () => {
			cancelled = true;
			clearInterval(interval);
		};
	}, [
		activeTimer?.eventId,
		activeTimer?.travelPhase,
		commitOnSiteArrival,
		commitReturnTripStart,
		dossiers,
		events,
		metadata.activeUserEmail,
		metadata.activeUserId,
		metadata.activeUserName,
		metadata.domain,
		queuedTasks,
	]);

	useEffect(() => {
		const timer = setInterval(() => {
			setNow(new Date());
		}, 30000);
		return () => clearInterval(timer);
	}, []);

	// Event create / edit modal
	const [modalOpen, setModalOpen] = useState(false);
	const [modalMode, setModalMode] = useState<'view' | 'create'>('view');
	const [modalDefaultIsQueued, setModalDefaultIsQueued] = useState(false);
	const [modalDefaultUnassigned, setModalDefaultUnassigned] = useState(false);
	const [selectedEvent, setSelectedEvent] = useState<StudioCalendarEvent | null>(null);

	// Account / Login modal
	const [accountModalOpen, setAccountModalOpen] = useState(false);
	const wasAccountOpenRef = useRef(false);

	useEffect(() => {
		if (openAccountSignal && openAccountSignal > 0) {
			setAccountModalOpen(true);
		}
	}, [openAccountSignal]);

	useEffect(() => {
		if (wasAccountOpenRef.current && !accountModalOpen) {
			onAccountModalClose?.();
		}
		wasAccountOpenRef.current = accountModalOpen;
	}, [accountModalOpen, onAccountModalClose]);
	const [updateInfo, setUpdateInfo] = useState<MobileUpdateCheckResult | null>(null);
	const [checkingUpdate, setCheckingUpdate] = useState(false);
	const [updateFeedback, setUpdateFeedback] = useState<string | null>(null);
	const [showUpdateNotes, setShowUpdateNotes] = useState(false);

	const runUpdateCheck = useCallback(
		async (manual = false) => {
			if (manual) {
				setCheckingUpdate(true);
				setUpdateFeedback(null);
			}
			try {
				const res = await checkMobileRelease(metadata.domain);
				setUpdateInfo(res);
				if (manual) {
					if (res.outdated && res.latestVersion) {
						setUpdateFeedback(`Nieuwe versie v${res.latestVersion} beschikbaar!`);
					} else if (res.latestVersion) {
						setUpdateFeedback(`Je gebruikt de nieuwste versie (v${res.currentVersion}).`);
					} else {
						setUpdateFeedback('Kon geen nieuwe release ophalen.');
					}
				}
			} catch {
				if (manual) {
					setUpdateFeedback('Update-controle mislukt.');
				}
			} finally {
				if (manual) setCheckingUpdate(false);
			}
		},
		[metadata.domain]
	);

	useEffect(() => {
		void runUpdateCheck(false);
	}, [runUpdateCheck]);

	useEffect(() => {
		if (accountModalOpen) {
			void runUpdateCheck(false);
		}
	}, [accountModalOpen, runUpdateCheck]);
	const [loginStep, setLoginStep] = useState<'email' | 'password'>('email');
	const [matchedLoginAccount, setMatchedLoginAccount] = useState<{ identifier: string; displayName: string; firstName: string; email: string } | null>(null);
	const [checkingLoginAccount, setCheckingLoginAccount] = useState(false);
	const loginPasswordInputRef = useRef<any>(null);
	const [loginEmail, setLoginEmail] = useState(metadata.activeUserEmail || '');
	const [loginPassword, setLoginPassword] = useState('');
	const [showLoginPassword, setShowLoginPassword] = useState(false);
	const [loginBusy, setLoginBusy] = useState(false);
	const [loginError, setLoginError] = useState<string | null>(null);

	const isLoggedIn = Boolean((metadata.activeUserEmail && metadata.activeUserEmail.trim()) || (metadata.activeUserId && metadata.activeUserId.trim()));
	const todayKey = useMemo(() => toDateKey(now), [now]);
	const activeDayKey = useMemo(() => toDateKey(activeDay), [activeDay]);
	const isTodaySelected = activeDayKey === todayKey;

	const measureDropZones = useCallback(() => {
		try {
			gridViewportRef.current?.measureInWindow?.((_x: number, y: number, _w: number, h: number) => {
				if (typeof y === 'number' && typeof h === 'number' && h > 0) {
					gridViewportBoundsRef.current = { top: y, height: h };
					if (!queueTrayRef.current) {
						queueTrayTopRef.current = y + h - (activeTimerRef.current ? 165 : 85);
					}
				}
			});
			queueTrayRef.current?.measureInWindow?.((_x: number, y: number) => {
				if (typeof y === 'number' && y > 0) {
					queueTrayTopRef.current = y;
				}
			});
		} catch {}
	}, []);

	const loadCalendar = useCallback(async () => {
		try {
			const startIso = new Date(activeDay.getFullYear(), activeDay.getMonth() - 1, 1).toISOString();
			const endIso = new Date(activeDay.getFullYear(), activeDay.getMonth() + 2, 0, 23, 59, 59).toISOString();
			const [res, fullDossiers] = await Promise.all([
				fetchCalendarWorkspace({
					userId: metadata.activeUserId,
					userEmail: metadata.activeUserEmail,
					userName: metadata.activeUserName,
					startIso,
					endIso,
					domain: metadata.domain,
				}),
				fetchAllDossiers(metadata.domain).catch(() => null),
			]);
			setTeamMembers(res.teamMembers);
			if (metadata.activeUserEmail || metadata.activeUserId) {
				setEvents(res.events);
				setQueuedTasks(res.queuedTasks);
				if (Array.isArray(fullDossiers) && fullDossiers.length > 0) {
					setDossiers(fullDossiers);
				} else {
					setDossiers((prev) => (prev.length > res.dossiers.length ? prev : res.dossiers));
				}
				if (res.activeTimer !== undefined && Date.now() - lastLocalTimerMutationMsRef.current > 15000) {
					const serverTimer = (res.activeTimer && res.activeTimer.eventId ? res.activeTimer : null) as ActiveWerkbonTimer | null;
					const localTimer = activeTimerRef.current;
					if (!serverTimer && localTimer) {
						hasSyncedInitialTimerRef.current = true;
						activeTimerRef.current = null;
						setActiveTimer(null);
						void saveActiveWerkbonTimer(null, activeTimerUserKey);
					} else if (serverTimer && JSON.stringify(serverTimer) !== JSON.stringify(localTimer)) {
						hasSyncedInitialTimerRef.current = true;
						activeTimerRef.current = serverTimer;
						setActiveTimer(serverTimer);
						void saveActiveWerkbonTimer(serverTimer, activeTimerUserKey);
					}
				}
			}
		} catch {
			// Retain cached state on offline error
		} finally {
			setLoading(false);
			setRefreshing(false);
		}
	}, [activeDay, metadata.activeUserEmail, metadata.activeUserId, metadata.activeUserName, metadata.domain]);

	useEffect(() => {
		void loadCalendar();
	}, [loadCalendar]);

	useEffect(() => {
		if (refreshAgendaSignal && refreshAgendaSignal > 0) {
			void loadCalendar();
		}
	}, [refreshAgendaSignal, loadCalendar]);

	useEffect(() => {
		return subscribeOfflineQueueCount((count) => {
			setPendingOfflineCount(count);
		});
	}, []);

	const handleFlushOfflineQueue = useCallback(async () => {
		if (syncingOffline) return;
		setSyncingOffline(true);
		try {
			const res = await flushCalendarOfflineQueue(metadata.domain);
			if (res.synced > 0) {
				await loadCalendar();
			}
		} catch {
		} finally {
			setSyncingOffline(false);
		}
	}, [loadCalendar, metadata.domain, syncingOffline]);

	useEffect(() => {
		if (!isLoggedIn || pendingOfflineCount === 0) return;
		const timer = setInterval(() => {
			void handleFlushOfflineQueue();
		}, 12000);
		return () => clearInterval(timer);
	}, [isLoggedIn, pendingOfflineCount, handleFlushOfflineQueue]);

	useEffect(() => {
		const sub = AppState.addEventListener('change', (state) => {
			if (state === 'active' && isLoggedIn) {
				void handleFlushOfflineQueue();
			}
		});
		return () => sub.remove();
	}, [isLoggedIn, handleFlushOfflineQueue]);

	useEffect(() => {
		if (!isLoggedIn) return;
		const poll = setInterval(() => {
			if (!modalOpen && !startModalOpen && !pauseConfirmModalOpen && !stopModalOpen && !dragState) {
				void loadCalendar();
			}
		}, 10000);
		return () => clearInterval(poll);
	}, [isLoggedIn, modalOpen, startModalOpen, pauseConfirmModalOpen, stopModalOpen, dragState, loadCalendar]);

	const handleCheckLoginAccount = async () => {
		const trimmed = loginEmail.trim();
		if (!trimmed) {
			setLoginError('Vul je e-mailadres of login in.');
			return;
		}
		setCheckingLoginAccount(true);
		setLoginError(null);
		try {
			const res = await lookupLoginAccount(trimmed, metadata.domain);
			if (!res?.exists) {
				setLoginError('Geen account gevonden voor dit e-mailadres of deze login.');
				void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
				return;
			}
			setMatchedLoginAccount(
				res.data || {
					identifier: trimmed,
					displayName: trimmed,
					firstName: trimmed.split('@')[0] || trimmed,
					email: trimmed,
				}
			);
			setLoginPassword('');
			setLoginStep('password');
			setTimeout(() => loginPasswordInputRef.current?.focus?.(), 60);
			void Haptics.selectionAsync().catch(() => {});
		} catch {
			setLoginError('Geen account gevonden voor dit e-mailadres of deze login.');
		} finally {
			setCheckingLoginAccount(false);
		}
	};

	const handleSignIn = async () => {
		if (!loginEmail.trim() || !loginPassword.trim()) {
			setLoginError('Vul je wachtwoord in.');
			return;
		}
		setLoginBusy(true);
		setLoginError(null);
		try {
			const user = await loginWithEmailPassword(loginEmail.trim(), loginPassword, metadata.domain);
			const nextEmail = user.email || loginEmail.trim().toLowerCase();
			const remoteApp = await fetchUserAppearance(nextEmail, metadata.domain);
			const saved = await saveMobileMetadata({
				activeUserId: user.id || user.userId || loginEmail.trim(),
				activeUserName: user.name || loginEmail.split('@')[0],
				activeUserEmail: nextEmail,
				activeUserRole: user.roleId === 'admin' ? 'Administrator' : 'Team Member',
				...(remoteApp?.accent && /^#[0-9a-f]{6}$/i.test(remoteApp.accent) ? { accentColor: remoteApp.accent } : {}),
			});
			onMetadataChange(saved);
			setLoginPassword('');
			setLoginStep('email');
			setMatchedLoginAccount(null);
			setAccountModalOpen(false);
			setLoading(true);
			void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
		} catch (err: any) {
			setLoginError(err?.message === 'Invalid credentials' ? 'Onjuist wachtwoord. Probeer het opnieuw.' : err?.message || 'Onjuist wachtwoord. Probeer het opnieuw.');
		} finally {
			setLoginBusy(false);
		}
	};

	const handleSelectTeamMember = async (member: StudioTeamMember) => {
		const cleanName = member.name.replace(/\b(?:crea[\s-]*accent|bvba|bv)\b/gi, '').trim() || member.name;
		const remoteApp = await fetchUserAppearance(member.email || member.id, metadata.domain);
		const saved = await saveMobileMetadata({
			activeUserId: member.id,
			activeUserName: cleanName,
			activeUserEmail: member.email,
			activeUserRole: member.roleLabel || 'Team Member',
			...(remoteApp?.accent && /^#[0-9a-f]{6}$/i.test(remoteApp.accent) ? { accentColor: remoteApp.accent } : {}),
		});
		onMetadataChange(saved);
		setLoginEmail(member.email);
		setAccountModalOpen(false);
		setLoading(true);
		void Haptics.selectionAsync().catch(() => {});
	};

	const handleSignOut = async () => {
		const saved = await saveMobileMetadata({
			activeUserId: '',
			activeUserName: '',
			activeUserEmail: '',
			activeUserRole: '',
		});
		onMetadataChange(saved);
		setEvents([]);
		setQueuedTasks([]);
		setLoginStep('email');
		setMatchedLoginAccount(null);
		setLoginPassword('');
		setLoginError(null);
		setAccountModalOpen(false);
	};

	// 7-day week strip around activeDay
	const weekStripDays = useMemo(() => {
		const start = new Date(activeDay);
		const dayOfWeek = (start.getDay() + 6) % 7;
		start.setDate(start.getDate() - dayOfWeek);
		const list: Array<{ date: Date; dateKey: string; weekdayShort: string; dayNum: number; hasItems: boolean }> = [];
		for (let i = 0; i < 7; i++) {
			const d = new Date(start);
			d.setDate(start.getDate() + i);
			const dk = toDateKey(d);
			const hasItems = events.some((ev) => isDayInEventSpan(d, ev));
			list.push({
				date: d,
				dateKey: dk,
				weekdayShort: WEEKDAY_LABELS[i],
				dayNum: d.getDate(),
				hasItems,
			});
		}
		return list;
	}, [activeDay, events]);

	// Items scheduled on activeDay
	const dayEvents = useMemo(() => events.filter((ev) => isDayInEventSpan(activeDay, ev)), [activeDay, events]);

	const allDayEvents = useMemo(() => dayEvents.filter((ev) => Boolean(ev.isAllDay || ev.hasSpecificTime === false)), [dayEvents]);

	const dayDeadlineEvents = useMemo(() => {
		const seen = new Set(allDayEvents.map((ev) => ev.id));
		return [...events, ...queuedTasks].filter((ev) => {
			if (!ev.deadlineAt || seen.has(ev.id)) return false;
			if (toDateKey(ev.deadlineAt) === activeDayKey) {
				seen.add(ev.id);
				return true;
			}
			return false;
		});
	}, [activeDayKey, allDayEvents, events, queuedTasks]);

	const timedDayEvents = useMemo(() => dayEvents.filter((ev) => !ev.isAllDay && ev.hasSpecificTime !== false), [dayEvents]);

	// Dynamic hour range for the day/week grid (defaults to 06:00 - 21:00)
	const { gridStartHour, gridEndHour, hoursList } = useMemo(() => {
		let minH = 6;
		let maxH = 21;

		if (isTodaySelected || (viewMode === 'week' && weekStripDays.some((wd) => wd.dateKey === todayKey))) {
			const curH = now.getHours();
			if (curH < minH) minH = Math.max(0, curH - 1);
			if (curH + 1 > maxH) maxH = Math.min(24, curH + 2);
		}

		const sourceDays = viewMode === 'week' ? weekStripDays.map((w) => w.date) : [activeDay];
		for (const d of sourceDays) {
			const dayStartMs = getDayStartMs(d);
			const dayEndMs = dayStartMs + 86400000;
			const dayTimed = events.filter((ev) => isDayInEventSpan(d, ev) && !ev.isAllDay && ev.hasSpecificTime !== false);
			for (const ev of dayTimed) {
				const s = Math.max(dayStartMs, new Date(ev.startAt).getTime());
				const e = Math.min(dayEndMs, new Date(ev.endAt).getTime());
				const sHour = new Date(s).getHours();
				const eHour = Math.ceil((new Date(e).getHours() * 60 + new Date(e).getMinutes()) / 60);
				if (sHour < minH) minH = Math.max(0, sHour);
				if (eHour > maxH) maxH = Math.min(24, eHour + 1);
			}
		}

		const list: number[] = [];
		for (let h = minH; h <= maxH; h++) {
			list.push(h);
		}
		return { gridStartHour: minH, gridEndHour: maxH, hoursList: list };
	}, [activeDay, events, isTodaySelected, now, todayKey, viewMode, weekStripDays]);

	const buildPositionedEventsForDay = useCallback(
		(targetDay: Date, items: StudioCalendarEvent[], minHeightPx = 28): PositionedDayEvent[] => {
			const dayStartMs = getDayStartMs(targetDay);
			const dayEndMs = dayStartMs + 86400000;
			const baseMins = gridStartHour * 60;

			const raw = items
				.map((ev) => {
					const sMs = Math.max(dayStartMs, new Date(ev.startAt).getTime());
					const eMs = Math.min(dayEndMs, Math.max(sMs + 25 * 60000, new Date(ev.endAt).getTime()));
					const startMins = Math.round((sMs - dayStartMs) / 60000);
					const endMins = Math.max(startMins + 25, Math.round((eMs - dayStartMs) / 60000));
					const top = Math.max(0, ((startMins - baseMins) * hourHeight) / 60);
					const height = Math.max(minHeightPx, ((endMins - startMins) * hourHeight) / 60);
					return {
						event: ev,
						startMins,
						endMins,
						top,
						height,
						colIndex: 0,
						totalCols: 1,
					};
				})
				.sort((a, b) => a.startMins - b.startMins || b.endMins - a.endMins);

			let cluster: PositionedDayEvent[] = [];
			let clusterMaxEnd = -1;

			const finalizeCluster = (clusterItems: PositionedDayEvent[]) => {
				if (clusterItems.length <= 1) return;
				const colEnds: number[] = [];
				for (const item of clusterItems) {
					let placedCol = -1;
					for (let c = 0; c < colEnds.length; c++) {
						if (colEnds[c] <= item.startMins) {
							placedCol = c;
							colEnds[c] = item.endMins;
							break;
						}
					}
					if (placedCol === -1) {
						placedCol = colEnds.length;
						colEnds.push(item.endMins);
					}
					item.colIndex = placedCol;
				}
				const total = Math.max(1, colEnds.length);
				for (const item of clusterItems) {
					item.totalCols = total;
				}
			};

			for (const item of raw) {
				if (cluster.length === 0 || item.startMins < clusterMaxEnd) {
					cluster.push(item);
					clusterMaxEnd = Math.max(clusterMaxEnd, item.endMins);
				} else {
					finalizeCluster(cluster);
					cluster = [item];
					clusterMaxEnd = item.endMins;
				}
			}
			if (cluster.length > 0) finalizeCluster(cluster);

			return raw;
		},
		[gridStartHour, hourHeight]
	);

	// Position timed events on the Day Grid
	const positionedTimedEvents = useMemo<PositionedDayEvent[]>(() => {
		return buildPositionedEventsForDay(activeDay, timedDayEvents, 28);
	}, [activeDay, buildPositionedEventsForDay, timedDayEvents]);

	// Position timed events per day column for the 7-day Week Grid
	const positionedWeekEventsByDay = useMemo(() => {
		return weekStripDays.map((wd) => {
			const dayTimed = events.filter((ev) => isDayInEventSpan(wd.date, ev) && !ev.isAllDay && ev.hasSpecificTime !== false);
			return {
				...wd,
				positioned: buildPositionedEventsForDay(wd.date, dayTimed, 22),
			};
		});
	}, [buildPositionedEventsForDay, events, weekStripDays]);

	// Build Month Calendar Weeks matrix (Monday-first, 5 or 6 rows of 7 days)
	const monthCalendarWeeks = useMemo(() => {
		const year = activeDay.getFullYear();
		const month = activeDay.getMonth();
		const firstOfMonth = new Date(year, month, 1);
		const startOffset = (firstOfMonth.getDay() + 6) % 7;
		const cursor = new Date(year, month, 1 - startOffset);

		const weeks: Array<
			Array<{
				date: Date;
				dateKey: string;
				dayNum: number;
				isCurrentMonth: boolean;
				isToday: boolean;
				isSelected: boolean;
				items: StudioCalendarEvent[];
			}>
		> = [];

		for (let w = 0; w < 6; w++) {
			const row: Array<{
				date: Date;
				dateKey: string;
				dayNum: number;
				isCurrentMonth: boolean;
				isToday: boolean;
				isSelected: boolean;
				items: StudioCalendarEvent[];
			}> = [];
			for (let d = 0; d < 7; d++) {
				const cellDate = new Date(cursor);
				cellDate.setHours(0, 0, 0, 0);
				const dk = toDateKey(cellDate);
				const cellItems = events.filter((ev) => isDayInEventSpan(cellDate, ev) || (ev.deadlineAt && toDateKey(ev.deadlineAt) === dk));
				row.push({
					date: cellDate,
					dateKey: dk,
					dayNum: cellDate.getDate(),
					isCurrentMonth: cellDate.getMonth() === month,
					isToday: dk === todayKey,
					isSelected: dk === activeDayKey,
					items: cellItems,
				});
				cursor.setDate(cursor.getDate() + 1);
			}
			// Skip 6th week row if none of its days belong to the current month
			if (w === 5 && !row.some((c) => c.isCurrentMonth)) {
				break;
			}
			weeks.push(row);
		}
		return weeks;
	}, [activeDay, activeDayKey, events, todayKey]);

	const nowMinutesOfDay = now.getHours() * 60 + now.getMinutes();
	const redLineTop = ((nowMinutesOfDay - gridStartHour * 60) * hourHeight) / 60;
	const nowTimeLabel = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
	const totalGridHeight = (gridEndHour - gridStartHour) * hourHeight;

	useEffect(() => {
		if (!loading && !hasInitialScrolled.current && isTodaySelected && scrollRef.current) {
			hasInitialScrolled.current = true;
			const targetY = Math.max(0, redLineTop - 130);
			setTimeout(() => {
				try {
					scrollRef.current?.scrollTo?.({ y: targetY, animated: false });
				} catch {}
			}, 60);
		}
	}, [isTodaySelected, loading, redLineTop]);

	// Strictly ONLY the Wachtrij (queuedTasks)
	const openQueuedTasks = useMemo(() => queuedTasks.filter((t) => !t.isCompleted), [queuedTasks]);

	// Driving time estimates from current user location to appointments / werkbonnen with a location
	const [drivingByEventId, setDrivingByEventId] = useState<Record<string, DrivingTimeEstimate>>({});

	useEffect(() => {
		let cancelled = false;
		const visibleCandidates = [...dayEvents, ...openQueuedTasks].filter((ev) => shouldShowDrivingTimeForEvent(ev, dossiers));
		if (visibleCandidates.length === 0) return;

		(async () => {
			try {
				const origin = await getUserCurrentCoords();
				if (cancelled) return;
				const nextEntries: Array<[string, DrivingTimeEstimate]> = [];
				for (const ev of visibleCandidates) {
					if (cancelled) return;
					const destAddr = getEffectiveEventLocation(ev, dossiers);
					if (!destAddr) continue;
					const est = await getDrivingEstimateToAddress(origin, destAddr);
					if (est) {
						nextEntries.push([ev.id, est]);
					}
				}
				if (!cancelled && nextEntries.length > 0) {
					setDrivingByEventId((prev) => {
						const copy = { ...prev };
						for (const [id, est] of nextEntries) {
							copy[id] = est;
						}
						return copy;
					});
				}
			} catch {}
		})();

		return () => {
			cancelled = true;
		};
	}, [dayEvents, openQueuedTasks, dossiers]);

	// Compute snapped time slot from finger pageY
	const computeSnappedMinsFromPageY = useCallback(
		(pageY: number, durationMins: number): number => {
			const viewportTop = gridViewportBoundsRef.current.top;
			const relY = pageY - viewportTop + scrollOffsetRef.current - GRID_TOP_OFFSET;
			const rawMins = gridStartHour * 60 + (relY / hourHeight) * 60 - durationMins / 3;
			const snapped = Math.round(rawMins / 15) * 15;
			return Math.max(gridStartHour * 60, Math.min(gridEndHour * 60 - 15, snapped));
		},
		[gridEndHour, gridStartHour, hourHeight]
	);

	const beginDrag = useCallback(
		(ev: StudioCalendarEvent, source: 'grid' | 'queue', initialPageY?: number) => {
			if (pinchRef.current.active) return;
			measureDropZones();
			void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
			const pageY = initialPageY && initialPageY > 0 ? initialPageY : lastTouchYRef.current || 300;
			const durationMins = getEventDurationMinutes(ev);
			const isOverQueue = pageY >= queueTrayTopRef.current - 12;
			const snappedStartMins = computeSnappedMinsFromPageY(pageY, durationMins);
			lastSnappedMinsRef.current = snappedStartMins;

			setDragState({
				event: ev,
				source,
				durationMins,
				pageY,
				dropTarget: isOverQueue ? 'queue' : 'grid',
				snappedStartMins,
			});
		},
		[computeSnappedMinsFromPageY, measureDropZones]
	);

	const handleRootTouchStart = useCallback(
		(e: any) => {
			const touches = e?.nativeEvent?.touches;
			if (Array.isArray(touches) && touches.length >= 2) {
				setDragState(null);
				const dist = getTwoFingerDistance(touches);
				if (dist > 20) {
					pinchRef.current = {
						active: true,
						initialDistance: dist,
						initialHourHeight: hourHeight,
						initialMode: viewMode,
						lastMode: viewMode,
					};
					setIsPinching(true);
				}
				return;
			}
			const y = e?.nativeEvent?.pageY;
			if (typeof y === 'number') {
				lastTouchYRef.current = y;
			}
		},
		[hourHeight, viewMode]
	);

	const handleRootTouchMove = useCallback(
		(e: any) => {
			const touches = e?.nativeEvent?.touches;
			if (Array.isArray(touches) && touches.length >= 2) {
				const dist = getTwoFingerDistance(touches);
				if (!pinchRef.current.active && dist > 20) {
					setDragState(null);
					pinchRef.current = {
						active: true,
						initialDistance: dist,
						initialHourHeight: hourHeight,
						initialMode: viewMode,
						lastMode: viewMode,
					};
					setIsPinching(true);
					return;
				}
				if (pinchRef.current.active && pinchRef.current.initialDistance > 20 && dist > 10) {
					const scale = dist / pinchRef.current.initialDistance;
					const initMode = pinchRef.current.initialMode;
					let nextMode: CalendarViewMode = initMode;

					if (initMode === 'day') {
						if (scale < 0.44) {
							nextMode = 'month';
						} else if (scale < 0.68) {
							nextMode = 'week';
						} else {
							nextMode = 'day';
							const nextH = Math.round(Math.max(44, Math.min(112, pinchRef.current.initialHourHeight * scale)));
							setHourHeight(nextH);
						}
					} else if (initMode === 'week') {
						if (scale > 1.32) {
							nextMode = 'day';
						} else if (scale < 0.68) {
							nextMode = 'month';
						} else {
							nextMode = 'week';
							const nextH = Math.round(Math.max(40, Math.min(86, pinchRef.current.initialHourHeight * scale)));
							setHourHeight(nextH);
						}
					} else if (initMode === 'month') {
						if (scale > 1.72) {
							nextMode = 'day';
						} else if (scale > 1.26) {
							nextMode = 'week';
						} else {
							nextMode = 'month';
						}
					}

					if (nextMode !== pinchRef.current.lastMode) {
						pinchRef.current.lastMode = nextMode;
						setViewMode(nextMode);
						void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
					}
				}
				return;
			}

			if (pinchRef.current.active) return;

			const pageY = e?.nativeEvent?.pageY;
			if (typeof pageY === 'number') {
				lastTouchYRef.current = pageY;
			}
			if (!dragState || typeof pageY !== 'number') return;

			const isOverQueue = pageY >= queueTrayTopRef.current - 12;
			const nextTarget: 'grid' | 'queue' = isOverQueue ? 'queue' : 'grid';
			const nextSnapped = computeSnappedMinsFromPageY(pageY, dragState.durationMins);

			if (nextTarget === 'grid' && nextSnapped !== lastSnappedMinsRef.current) {
				lastSnappedMinsRef.current = nextSnapped;
				void Haptics.selectionAsync().catch(() => {});
			}

			// Auto-scroll Day Grid when dragging near top or bottom of the grid viewport
			if (nextTarget === 'grid') {
				const vpTop = gridViewportBoundsRef.current.top;
				const vpBottom = vpTop + gridViewportBoundsRef.current.height;
				if (pageY < vpTop + 42 && scrollOffsetRef.current > 0) {
					const nextScroll = Math.max(0, scrollOffsetRef.current - 14);
					scrollOffsetRef.current = nextScroll;
					scrollRef.current?.scrollTo?.({ y: nextScroll, animated: false });
				} else if (pageY > vpBottom - 42 && scrollOffsetRef.current < totalGridHeight - 180) {
					const nextScroll = Math.min(totalGridHeight, scrollOffsetRef.current + 14);
					scrollOffsetRef.current = nextScroll;
					scrollRef.current?.scrollTo?.({ y: nextScroll, animated: false });
				}
			}

			setDragState((prev) =>
				prev
					? {
							...prev,
							pageY,
							dropTarget: nextTarget,
							snappedStartMins: nextSnapped,
						}
					: null
			);
		},
		[computeSnappedMinsFromPageY, dragState, hourHeight, totalGridHeight, viewMode]
	);

	const commitDragDrop = useCallback(async () => {
		if (!dragState) return;
		const { event: ev, source, durationMins, dropTarget, snappedStartMins } = dragState;
		setDragState(null);

		const userId = metadata.activeUserEmail || metadata.activeUserId;

		// 1. Dropped onto Wachtrij (from Day Grid -> Wachtrij)
		if (dropTarget === 'queue') {
			if (source === 'queue') return;
			void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
			const queuedItem: StudioCalendarEvent = {
				...ev,
				isQueued: true,
			};
			setEvents((prev) => prev.filter((item) => item.id !== ev.id));
			setQueuedTasks((prev) => {
				const exists = prev.some((item) => item.id === ev.id);
				return exists ? prev.map((item) => (item.id === ev.id ? queuedItem : item)) : [queuedItem, ...prev];
			});

			try {
				const saved = await updateCalendarItem(
					{
						eventId: ev.id,
						graphEventId: ev.graphEventId,
						userId,
						isQueued: true,
						eventSnapshot: queuedItem,
					},
					metadata.domain
				);
				if (saved) {
					setQueuedTasks((prev) => prev.map((item) => (item.id === ev.id ? { ...item, ...saved, isQueued: true } : item)));
				}
			} catch {}
			return;
		}

		// 2. Dropped onto Day Grid (from Wachtrij -> Day Grid OR Day Grid -> new time slot)
		void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
		const newStart = new Date(activeDay);
		newStart.setHours(Math.floor(snappedStartMins / 60), snappedStartMins % 60, 0, 0);
		const newEnd = new Date(newStart.getTime() + durationMins * 60000);
		const startIso = newStart.toISOString();
		const endIso = newEnd.toISOString();

		const scheduledItem: StudioCalendarEvent = {
			...ev,
			isQueued: false,
			isAllDay: false,
			hasSpecificTime: true,
			startAt: startIso,
			endAt: endIso,
		};

		if (source === 'queue') {
			setQueuedTasks((prev) => prev.filter((item) => item.id !== ev.id));
		}
		setEvents((prev) => {
			const exists = prev.some((item) => item.id === ev.id);
			return exists ? prev.map((item) => (item.id === ev.id ? scheduledItem : item)) : [scheduledItem, ...prev];
		});

		try {
			const saved = await updateCalendarItem(
				{
					eventId: ev.id,
					graphEventId: ev.graphEventId,
					userId,
					startAt: startIso,
					endAt: endIso,
					isQueued: false,
					isAllDay: false,
					hasSpecificTime: true,
					eventSnapshot: scheduledItem,
				},
				metadata.domain
			);
			if (saved) {
				setEvents((prev) => prev.map((item) => (item.id === ev.id ? { ...item, ...saved, isQueued: false } : item)));
			}
		} catch {}
	}, [activeDay, dragState, metadata.activeUserEmail, metadata.activeUserId, metadata.domain]);

	const toggleCompletion = async (ev: StudioCalendarEvent) => {
		void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
		const next = !ev.isCompleted;
		const isWb = ev.eventType === 'werkbon' || Boolean(ev.werkbon?.isWerkbon);
		const nextWb = isWb
			? {
					...(ev.werkbon || {}),
					isWerkbon: true,
					status: next ? 'signed' : 'in_progress',
				}
			: ev.werkbon;
		setEvents((prev) => prev.map((e) => (e.id === ev.id ? { ...e, isCompleted: next, ...(nextWb ? { werkbon: nextWb } : {}) } : e)));
		setQueuedTasks((prev) => prev.map((e) => (e.id === ev.id ? { ...e, isCompleted: next, ...(nextWb ? { werkbon: nextWb } : {}) } : e)));
		try {
			const saved = await updateCalendarItem(
				{
					eventId: ev.id,
					graphEventId: ev.graphEventId,
					userId: metadata.activeUserEmail || metadata.activeUserId,
					isCompleted: next,
					...(isWb && nextWb ? { eventType: 'werkbon', isWerkbon: true, werkbon: nextWb } : {}),
					eventSnapshot: ev,
				},
				metadata.domain
			);
			if (saved) {
				setEvents((prev) => prev.map((e) => (e.id === ev.id ? { ...e, ...saved } : e)));
				setQueuedTasks((prev) => prev.map((e) => (e.id === ev.id ? { ...e, ...saved } : e)));
			}
		} catch {}
	};

	const openMaps = (loc: string) => {
		openDrivingNavigation(loc);
	};

	if (!isLoggedIn) {
		return (
			<View style={[styles.loginScreen, { backgroundColor: theme.background }]}>
				<View style={[styles.loginCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
					{loginStep === 'email' ? (
						<>
							<Text style={[styles.loginTitle, { color: theme.text, textAlign: 'center' }]}>
								Login op <Text style={{ color: theme.accent }}>Studio</Text>
							</Text>

							{loginError && <Text style={[styles.errorText, { color: theme.accentRed }]}>{loginError}</Text>}

							<View style={{ gap: 6 }}>
								<Text style={{ fontSize: 10, fontWeight: '800', letterSpacing: 0.8, color: theme.textMuted }}>
									E-MAIL OF LOGIN <Text style={{ color: theme.accentRed }}>*</Text>
								</Text>
								<TextInput
									value={loginEmail}
									onChangeText={(txt) => {
										setLoginEmail(txt);
										if (loginError) setLoginError(null);
									}}
									placeholder="naam@crea-accent.be of Cafca-login"
									placeholderTextColor={theme.textMuted}
									autoCapitalize="none"
									autoCorrect={false}
									returnKeyType="next"
									onSubmitEditing={() => void handleCheckLoginAccount()}
									style={[styles.input, { backgroundColor: theme.recessed, color: theme.text, borderColor: theme.border }]}
								/>
							</View>

							<TouchableOpacity
								activeOpacity={0.85}
								onPress={() => void handleCheckLoginAccount()}
								disabled={checkingLoginAccount}
								style={[styles.primaryBtn, { backgroundColor: theme.accent }]}
							>
								{checkingLoginAccount ? (
									<ActivityIndicator size="small" color={theme.accentOnPrimary} />
								) : (
									<Text style={[styles.primaryBtnText, { color: theme.accentOnPrimary }]}>Volgende</Text>
								)}
							</TouchableOpacity>
						</>
					) : (
						<>
							<View style={{ alignItems: 'center', gap: 3 }}>
								<Text style={[styles.loginTitle, { color: theme.text, textAlign: 'center' }]}>
									{matchedLoginAccount?.firstName ? `Hey ${matchedLoginAccount.firstName.charAt(0).toUpperCase()}${matchedLoginAccount.firstName.slice(1)}!` : 'Hey daar!'}
								</Text>
								<Text style={[styles.loginSub, { color: theme.textMuted, textAlign: 'center' }]}>Herinner je je wachtwoord nog?</Text>
							</View>

							<View
								style={{
									flexDirection: 'row',
									alignItems: 'center',
									justifyContent: 'space-between',
									gap: 10,
									paddingHorizontal: 11,
									paddingVertical: 8,
									borderRadius: 10,
									borderWidth: 1,
									borderColor: theme.border,
									backgroundColor: theme.recessed,
								}}
							>
								<View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, flex: 1 }}>
									<View
										style={{
											width: 28,
											height: 28,
											borderRadius: 14,
											borderWidth: 1,
											borderColor: theme.accentBorder,
											backgroundColor: theme.accentSoft,
											alignItems: 'center',
											justifyContent: 'center',
										}}
									>
										<Text style={{ fontSize: 10, fontWeight: '800', color: theme.accent }}>{getInitials(matchedLoginAccount?.displayName || loginEmail)}</Text>
									</View>
									<View style={{ flex: 1 }}>
										<Text style={{ fontSize: 12, fontWeight: '700', color: theme.text }} numberOfLines={1}>
											{matchedLoginAccount?.displayName || loginEmail}
										</Text>
										{Boolean(matchedLoginAccount?.email && matchedLoginAccount.email.toLowerCase() !== (matchedLoginAccount.displayName || '').toLowerCase()) && (
											<Text style={{ fontSize: 11, color: theme.textMuted }} numberOfLines={1}>
												{matchedLoginAccount?.email}
											</Text>
										)}
									</View>
								</View>
								<TouchableOpacity
									activeOpacity={0.75}
									onPress={() => {
										setLoginError(null);
										setLoginPassword('');
										setLoginStep('email');
									}}
								>
									<Text style={{ fontSize: 12, fontWeight: '700', color: theme.accent }}>Wijzig</Text>
								</TouchableOpacity>
							</View>

							{loginError && <Text style={[styles.errorText, { color: theme.accentRed }]}>{loginError}</Text>}

							<View style={{ gap: 6 }}>
								<Text style={{ fontSize: 10, fontWeight: '800', letterSpacing: 0.8, color: theme.textMuted }}>
									WACHTWOORD <Text style={{ color: theme.accentRed }}>*</Text>
								</Text>
								<View style={{ position: 'relative', justifyContent: 'center' }}>
									<TextInput
										ref={loginPasswordInputRef}
										value={loginPassword}
										onChangeText={(txt) => {
											setLoginPassword(txt);
											if (loginError) setLoginError(null);
										}}
										placeholder="••••••••"
										placeholderTextColor={theme.textMuted}
										secureTextEntry={!showLoginPassword}
										returnKeyType="go"
										onSubmitEditing={() => void handleSignIn()}
										style={[styles.input, { backgroundColor: theme.recessed, color: theme.text, borderColor: theme.border, paddingRight: 40 }]}
									/>
									<TouchableOpacity
										activeOpacity={0.75}
										onPress={() => setShowLoginPassword((v) => !v)}
										style={{ position: 'absolute', right: 10, height: '100%', justifyContent: 'center', paddingHorizontal: 4 }}
									>
										{showLoginPassword ? <EyeOff size={16} color={theme.textMuted} strokeWidth={2.1} /> : <Eye size={16} color={theme.textMuted} strokeWidth={2.1} />}
									</TouchableOpacity>
								</View>
							</View>

							<TouchableOpacity activeOpacity={0.85} onPress={() => void handleSignIn()} disabled={loginBusy} style={[styles.primaryBtn, { backgroundColor: theme.accent }]}>
								{loginBusy ? <ActivityIndicator size="small" color={theme.accentOnPrimary} /> : <Text style={[styles.primaryBtnText, { color: theme.accentOnPrimary }]}>Inloggen</Text>}
							</TouchableOpacity>
						</>
					)}

					<View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 2 }}>
						<View style={{ flex: 1, height: 1, backgroundColor: theme.border }} />
						<Text style={{ fontSize: 10, fontWeight: '800', letterSpacing: 0.8, color: theme.textMuted }}>OF INLOGGEN MET QR</Text>
						<View style={{ flex: 1, height: 1, backgroundColor: theme.border }} />
					</View>

					<View style={{ flexDirection: 'row', gap: 8 }}>
						<TouchableOpacity
							activeOpacity={0.85}
							onPress={() => {
								void Haptics.selectionAsync().catch(() => {});
								onOpenQrModal?.({ tab: 'scan' });
							}}
							style={{
								flex: 1.2,
								height: 40,
								borderRadius: 10,
								borderWidth: 1,
								borderColor: theme.accentBorder,
								backgroundColor: theme.accentSoft,
								flexDirection: 'row',
								alignItems: 'center',
								justifyContent: 'center',
								gap: 7,
							}}
						>
							<QrCode size={15} color={theme.accent} strokeWidth={2.3} />
							<Text style={{ fontSize: 12, fontWeight: '800', color: theme.accent }}>Scan QR / Code</Text>
						</TouchableOpacity>

						<TouchableOpacity
							activeOpacity={0.85}
							onPress={() => {
								void Haptics.selectionAsync().catch(() => {});
								onOpenQrModal?.({ tab: 'show' });
							}}
							style={{
								flex: 1,
								height: 40,
								borderRadius: 10,
								borderWidth: 1,
								borderColor: theme.border,
								backgroundColor: theme.recessed,
								flexDirection: 'row',
								alignItems: 'center',
								justifyContent: 'center',
								gap: 6,
							}}
						>
							<KeyRound size={14} color={theme.text} strokeWidth={2.2} />
							<Text style={{ fontSize: 12, fontWeight: '700', color: theme.text }}>Toon QR</Text>
						</TouchableOpacity>
					</View>
				</View>
			</View>
		);
	}

	const getISOWeekNumber = (date: Date): number => {
		const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
		const dayNum = d.getUTCDay() || 7;
		d.setUTCDate(d.getUTCDate() + 4 - dayNum);
		const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
		return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
	};

	const activeWeekNumber = getISOWeekNumber(activeDay);
	const rawDateLabel = activeDay.toLocaleDateString('nl-BE', { weekday: 'long', day: 'numeric', month: 'long' });
	const rawMonthLabel = activeDay.toLocaleDateString('nl-BE', { month: 'long', year: 'numeric' });
	const weekFirst = weekStripDays[0]?.date;
	const weekLast = weekStripDays[6]?.date;
	const weekRangeLabel =
		weekFirst && weekLast
			? weekFirst.getMonth() === weekLast.getMonth()
				? `${weekFirst.getDate()} – ${weekLast.getDate()} ${weekLast.toLocaleDateString('nl-BE', { month: 'long' })}`
				: `${weekFirst.getDate()} ${weekFirst.toLocaleDateString('nl-BE', { month: 'long' })} – ${weekLast.getDate()} ${weekLast.toLocaleDateString('nl-BE', { month: 'long' })}`
			: '';
	const headerTitle =
		viewMode === 'month'
			? rawMonthLabel.charAt(0).toUpperCase() + rawMonthLabel.slice(1)
			: viewMode === 'week'
				? weekRangeLabel
				: isTodaySelected
					? `Vandaag, ${activeDay.toLocaleDateString('nl-BE', { day: 'numeric', month: 'long' })}`
					: rawDateLabel.charAt(0).toUpperCase() + rawDateLabel.slice(1);

	const ghostTop = dragState ? ((dragState.snappedStartMins - gridStartHour * 60) * hourHeight) / 60 : 0;
	const ghostHeight = dragState ? Math.max(28, (dragState.durationMins * hourHeight) / 60) : 40;
	const ghostTimeRange = dragState ? `${formatMinsToHHMM(dragState.snappedStartMins)} – ${formatMinsToHHMM(dragState.snappedStartMins + dragState.durationMins)}` : '';

	return (
		<View
			style={[styles.container, { backgroundColor: theme.background }]}
			onTouchStart={handleRootTouchStart}
			onTouchMove={handleRootTouchMove}
			onTouchEnd={() => {
				if (pinchRef.current.active) {
					pinchRef.current.active = false;
					setIsPinching(false);
				}
				void commitDragDrop();
			}}
			onTouchCancel={() => {
				pinchRef.current.active = false;
				setIsPinching(false);
				setDragState(null);
			}}
		>
			{/* Minimal Header: Date Title + Quick Actions + Slim Week/Month Strip */}
			<View style={[styles.topHeader, { backgroundColor: theme.foreground, borderBottomColor: theme.border }]}>
				<View style={styles.headerTopRow}>
					<TouchableOpacity
						activeOpacity={0.75}
						onPress={() => {
							const d = new Date();
							d.setHours(0, 0, 0, 0);
							setActiveDay(d);
							const targetY = Math.max(0, redLineTop - 130);
							try {
								scrollRef.current?.scrollTo?.({ y: targetY, animated: true });
							} catch {}
						}}
						style={{ flex: 1 }}
					>
						<Text style={[styles.title, { color: theme.text }]} numberOfLines={1}>
							{headerTitle}
						</Text>
						<View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 }}>
							<View
								style={{
									paddingHorizontal: 6,
									paddingVertical: 1,
									borderRadius: 5,
									backgroundColor: theme.recessed,
									borderWidth: 1,
									borderColor: theme.border,
								}}
							>
								<Text style={{ fontSize: 10, fontWeight: '700', color: theme.textMuted }}>W{activeWeekNumber}</Text>
							</View>
							{!isTodaySelected && <Text style={[styles.backToTodayHint, { color: theme.accent, marginTop: 0 }]}>Tik voor vandaag</Text>}
						</View>
					</TouchableOpacity>

					<View style={styles.headerActions}>
						{!activeTimer && (
							<TouchableOpacity
								activeOpacity={0.85}
								onPress={() => setStartModalOpen(true)}
								style={[styles.startStopHeaderBtn, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}
							>
								<Play size={12} color={theme.accent} strokeWidth={2.5} />
								<Text style={[styles.startStopHeaderText, { color: theme.accent }]}>Start</Text>
							</TouchableOpacity>
						)}

						<TouchableOpacity
							activeOpacity={0.8}
							onPress={() => {
								void Haptics.selectionAsync().catch(() => {});
								setQueueExpanded((v) => !v);
							}}
							style={[
								styles.queueHeaderBtn,
								{
									backgroundColor: queueExpanded || dragState?.dropTarget === 'queue' ? theme.accentSoft : theme.recessed,
									borderColor: queueExpanded || dragState?.dropTarget === 'queue' ? theme.accent : theme.border,
								},
							]}
						>
							<ClipboardList size={16} color={queueExpanded || dragState?.dropTarget === 'queue' ? theme.accent : theme.text} strokeWidth={2.2} />
							{openQueuedTasks.length > 0 && (
								<View style={[styles.queueHeaderBadge, { backgroundColor: theme.accent }]}>
									<Text style={[styles.queueHeaderBadgeText, { color: theme.accentOnPrimary }]}>{openQueuedTasks.length}</Text>
								</View>
							)}
						</TouchableOpacity>

						<TouchableOpacity
							activeOpacity={0.8}
							onPress={() => {
								setSelectedEvent(null);
								setModalMode('create');
								setModalDefaultIsQueued(false);
								setModalDefaultUnassigned(false);
								setModalOpen(true);
							}}
							style={[styles.iconActionBtn, { backgroundColor: theme.accent }]}
						>
							<Plus size={17} color={theme.accentOnPrimary} strokeWidth={2.4} />
						</TouchableOpacity>

						<MobileDevHeaderButton metadata={metadata} theme={theme} />
						<TouchableOpacity
							activeOpacity={0.8}
							onPress={() => setAccountModalOpen(true)}
							style={[styles.userAvatarBtn, { backgroundColor: theme.accentSoft, borderColor: updateInfo?.outdated ? theme.accent : theme.accentBorder }]}
						>
							<Text style={[styles.userAvatarText, { color: theme.accent }]}>{getInitials(metadata.activeUserName)}</Text>
							{Boolean(updateInfo?.outdated) && <View style={[styles.updateAvatarDot, { backgroundColor: theme.accentOrange, borderColor: theme.foreground }]} />}
						</TouchableOpacity>
					</View>
				</View>

				{pendingOfflineCount > 0 && (
					<TouchableOpacity
						activeOpacity={0.8}
						onPress={() => void handleFlushOfflineQueue()}
						style={{
							marginTop: 6,
							paddingHorizontal: 10,
							paddingVertical: 5,
							borderRadius: 8,
							borderWidth: 1,
							borderColor: theme.border,
							backgroundColor: theme.recessed,
							flexDirection: 'row',
							alignItems: 'center',
							justifyContent: 'space-between',
						}}
					>
						<Text style={{ fontSize: 11, fontWeight: '600', color: theme.accentOrange }}>
							{pendingOfflineCount} {pendingOfflineCount === 1 ? 'wijziging' : 'wijzigingen'} offline wachtend
						</Text>
						<Text style={{ fontSize: 11, fontWeight: '700', color: theme.accent }}>{syncingOffline ? 'Syncen...' : 'Nu syncen'}</Text>
					</TouchableOpacity>
				)}

				{/* Slim Week Strip (Dag & Week view) OR Month Navigation Bar (Maand view) */}
				{viewMode === 'month' ? (
					<View style={styles.monthHeaderBar}>
						<TouchableOpacity
							activeOpacity={0.75}
							onPress={() => {
								void Haptics.selectionAsync().catch(() => {});
								setActiveDay((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
							}}
							style={[styles.monthNavArrowBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}
						>
							<ChevronLeft size={15} color={theme.text} strokeWidth={2.2} />
						</TouchableOpacity>

						<View style={styles.monthWeekdayRow}>
							{WEEKDAY_LABELS.map((lbl) => (
								<View key={lbl} style={styles.monthWeekdayCell}>
									<Text style={[styles.monthWeekdayText, { color: theme.textMuted }]}>{lbl}</Text>
								</View>
							))}
						</View>

						<TouchableOpacity
							activeOpacity={0.75}
							onPress={() => {
								void Haptics.selectionAsync().catch(() => {});
								setActiveDay((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
							}}
							style={[styles.monthNavArrowBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}
						>
							<ChevronRight size={15} color={theme.text} strokeWidth={2.2} />
						</TouchableOpacity>
					</View>
				) : (
					<View style={styles.weekBar}>
						<TouchableOpacity
							activeOpacity={0.7}
							onPress={() =>
								setActiveDay((prev) => {
									const d = new Date(prev);
									d.setDate(d.getDate() - 7);
									return d;
								})
							}
							style={styles.weekArrowBtn}
						>
							<ChevronLeft size={16} color={theme.textMuted} strokeWidth={2.2} />
						</TouchableOpacity>

						<View style={styles.weekStripRow}>
							{weekStripDays.map((wd) => {
								const isSelected = wd.dateKey === activeDayKey;
								const isToday = wd.dateKey === todayKey;
								return (
									<TouchableOpacity
										key={wd.dateKey}
										activeOpacity={0.75}
										onPress={() => {
											void Haptics.selectionAsync().catch(() => {});
											if (viewMode === 'week' && isSelected) {
												setViewMode('day');
											} else {
												setActiveDay(wd.date);
											}
										}}
										style={[styles.weekStripCell, isSelected && { backgroundColor: theme.accent }, !isSelected && isToday && { backgroundColor: theme.accentSoft }]}
									>
										<Text style={[styles.weekStripDayLabel, { color: isSelected ? theme.accentOnPrimary : theme.textMuted }]}>{wd.weekdayShort}</Text>
										<Text style={[styles.weekStripDayNum, { color: isSelected ? theme.accentOnPrimary : isToday ? theme.accent : theme.text }]}>{wd.dayNum}</Text>
										<View style={styles.dotRow}>{wd.hasItems && <View style={[styles.eventDot, { backgroundColor: isSelected ? theme.accentOnPrimary : theme.accent }]} />}</View>
									</TouchableOpacity>
								);
							})}
						</View>

						<TouchableOpacity
							activeOpacity={0.7}
							onPress={() =>
								setActiveDay((prev) => {
									const d = new Date(prev);
									d.setDate(d.getDate() + 7);
									return d;
								})
							}
							style={styles.weekArrowBtn}
						>
							<ChevronRight size={16} color={theme.textMuted} strokeWidth={2.2} />
						</TouchableOpacity>
					</View>
				)}

				{/* All-day & Deadlines strip (shown in Day view) */}
				{viewMode === 'day' && (allDayEvents.length > 0 || dayDeadlineEvents.length > 0) && (
					<View style={[styles.allDayBar, { borderTopColor: theme.border }]}>
						<Text style={[styles.allDayLabel, { color: theme.textMuted }]}>{dayDeadlineEvents.length > 0 && allDayEvents.length === 0 ? 'Deadlines' : 'Hele dag'}</Text>
						<View style={styles.allDayChipsWrap}>
							{dayDeadlineEvents.map((ev) => (
								<TouchableOpacity
									key={`dl-${ev.id}`}
									activeOpacity={0.8}
									onPress={() => {
										setSelectedEvent(ev);
										setModalMode('view');
										setModalOpen(true);
									}}
									style={[
										styles.allDayChip,
										{
											backgroundColor: theme.accentSoft,
											borderColor: theme.accent,
											opacity: ev.isCompleted ? 0.55 : 1,
										},
									]}
								>
									<Text
										style={[
											styles.allDayChipText,
											{
												color: theme.accent,
												textDecorationLine: ev.isCompleted ? 'line-through' : 'none',
											},
										]}
										numberOfLines={1}
									>
										⚑ Deadline: {ev.subject}
									</Text>
								</TouchableOpacity>
							))}
							{allDayEvents.map((ev) => {
								const typeVisual = getEventTypeVisual(ev, theme);
								return (
									<TouchableOpacity
										key={ev.id}
										activeOpacity={0.8}
										onPress={() => {
											setSelectedEvent(ev);
											setModalMode('view');
											setModalOpen(true);
										}}
										onLongPress={(e) => beginDrag(ev, 'grid', e.nativeEvent.pageY)}
										delayLongPress={200}
										style={[
											styles.allDayChip,
											{
												backgroundColor: typeVisual.softBg,
												borderColor: typeVisual.borderColor,
												borderLeftWidth: 3,
												borderLeftColor: typeVisual.hex,
												opacity: ev.isCompleted ? 0.55 : 1,
											},
										]}
									>
										<Text
											style={[
												styles.allDayChipText,
												{
													color: theme.text,
													textDecorationLine: ev.isCompleted ? 'line-through' : 'none',
												},
											]}
											numberOfLines={1}
										>
											{ev.subject}
										</Text>
									</TouchableOpacity>
								);
							})}
						</View>
					</View>
				)}
			</View>

			{/* Main Calendar Viewport: Day Grid / 7-Day Week Grid / Month Matrix */}
			<View ref={gridViewportRef} onLayout={measureDropZones} style={styles.dayGridViewport}>
				{loading ? (
					<View style={styles.centerBox}>
						<ActivityIndicator size="small" color={theme.accent} />
					</View>
				) : (
					<ScrollView
						ref={scrollRef}
						scrollEnabled={!dragState && !isPinching}
						scrollEventThrottle={16}
						onScroll={(e) => {
							scrollOffsetRef.current = e.nativeEvent.contentOffset.y;
						}}
						contentContainerStyle={[styles.scrollContent, activeTimer && { paddingBottom: 108 }, queueExpanded && { paddingBottom: activeTimer ? 280 : 204 }]}
						refreshControl={
							<RefreshControl
								refreshing={refreshing}
								onRefresh={() => {
									setRefreshing(true);
									void loadCalendar();
								}}
								tintColor={theme.accent}
							/>
						}
					>
						{viewMode === 'month' ? (
							<View style={styles.monthViewContainer}>
								{/* Month Matrix (5 or 6 week rows of 7 day cells) */}
								<View style={[styles.monthMatrixCard, { backgroundColor: theme.foreground, borderColor: theme.border }]}>
									{monthCalendarWeeks.map((weekRow, wIdx) => (
										<View key={`mw-${wIdx}`} style={[styles.monthWeekRow, wIdx > 0 && { borderTopWidth: 1, borderTopColor: theme.border }]}>
											{weekRow.map((cell, dIdx) => {
												const visiblePills = cell.items.slice(0, 3);
												const extraCount = Math.max(0, cell.items.length - visiblePills.length);
												return (
													<TouchableOpacity
														key={cell.dateKey}
														activeOpacity={0.8}
														onPress={() => {
															void Haptics.selectionAsync().catch(() => {});
															if (cell.isSelected) {
																setViewMode('day');
															} else {
																setActiveDay(cell.date);
															}
														}}
														style={[
															styles.monthDayCell,
															dIdx > 0 && { borderLeftWidth: 1, borderLeftColor: theme.border },
															cell.isSelected && { backgroundColor: theme.accentSoft },
															!cell.isCurrentMonth && { opacity: 0.42 },
														]}
													>
														<View style={styles.monthDayHeaderRow}>
															<View
																style={[
																	styles.monthDayNumBadge,
																	cell.isToday && { backgroundColor: theme.accent },
																	!cell.isToday && cell.isSelected && { borderWidth: 1, borderColor: theme.accent },
																]}
															>
																<Text
																	style={[
																		styles.monthDayNumText,
																		{
																			color: cell.isToday ? theme.accentOnPrimary : cell.isSelected ? theme.accent : theme.text,
																		},
																	]}
																>
																	{cell.dayNum}
																</Text>
															</View>
														</View>

														<View style={styles.monthDayPillsCol}>
															{visiblePills.map((ev) => {
																const isWb = ev.eventType === 'werkbon' || Boolean(ev.werkbon?.isWerkbon);
																const pillLabel = isWb && ev.werkbon?.code ? `${ev.werkbon.code}` : ev.subject;
																const typeVisual = getEventTypeVisual(ev, theme);
																return (
																	<TouchableOpacity
																		key={`mp-${cell.dateKey}-${ev.id}`}
																		activeOpacity={0.85}
																		onPress={() => {
																			setActiveDay(cell.date);
																			setSelectedEvent(ev);
																			setModalMode('view');
																			setModalOpen(true);
																		}}
																		style={[
																			styles.monthEventPill,
																			{
																				backgroundColor: typeVisual.softBg,
																				borderColor: typeVisual.borderColor,
																				borderLeftWidth: 2.5,
																				borderLeftColor: typeVisual.hex,
																				opacity: ev.isCompleted ? 0.5 : 1,
																			},
																		]}
																	>
																		<Text
																			style={[
																				styles.monthEventPillText,
																				{
																					color: theme.text,
																					textDecorationLine: ev.isCompleted ? 'line-through' : 'none',
																				},
																			]}
																			numberOfLines={1}
																		>
																			{pillLabel}
																		</Text>
																	</TouchableOpacity>
																);
															})}
															{extraCount > 0 && <Text style={[styles.monthMoreCountText, { color: theme.accent }]}>+{extraCount} meer</Text>}
														</View>
													</TouchableOpacity>
												);
											})}
										</View>
									))}
								</View>

								{/* Selected Day Detail List Below Month Grid */}
								<View style={styles.monthSelectedDaySection}>
									<View style={styles.monthSelectedDayHeader}>
										<Text style={[styles.monthSelectedDayTitle, { color: theme.text }]}>
											{activeDay.toLocaleDateString('nl-BE', { weekday: 'long', day: 'numeric', month: 'long' })} ({dayEvents.length})
										</Text>
										<TouchableOpacity
											activeOpacity={0.8}
											onPress={() => {
												void Haptics.selectionAsync().catch(() => {});
												setViewMode('day');
											}}
										>
											<Text style={{ fontSize: 12, fontWeight: '800', color: theme.accent }}>Open daggrid →</Text>
										</TouchableOpacity>
									</View>

									{dayEvents.length === 0 ? (
										<Text style={[styles.emptyQueueText, { color: theme.textMuted }]}>Geen afspraken of werkbonnen op deze dag.</Text>
									) : (
										dayEvents.map((ev) => {
											const linked = ev.linkedTargets?.[0];
											const effectiveLoc = getEffectiveEventLocation(ev, dossiers);
											const timeRange = ev.isAllDay
												? 'Hele dag'
												: `${new Date(ev.startAt).toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' })} – ${new Date(ev.endAt).toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' })}`;
											const spanHours = Math.max(0.25, Math.round(((new Date(ev.endAt).getTime() - new Date(ev.startAt).getTime()) / 3600000) * 100) / 100);
											const wbHoursVal = ev.eventType === 'werkbon' || ev.werkbon?.isWerkbon ? Number(ev.werkbon?.workedHours || 0) || spanHours : 0;
											const wbInfoLabel =
												ev.eventType === 'werkbon' || ev.werkbon?.isWerkbon
													? `${ev.werkbon?.code || 'Werkbon'}${wbHoursVal > 0 ? ` (${String(wbHoursVal).replace('.', ',')}u)` : ''}`
													: '';
											const checklistInfo = getEventChecklistSummary(ev);
											const typeVisual = getEventTypeVisual(ev, theme);
											const typeShort = !wbInfoLabel && ev.eventType ? typeVisual.label : '';

											return (
												<TouchableOpacity
													key={`msd-${ev.id}`}
													activeOpacity={0.85}
													onPress={() => {
														setSelectedEvent(ev);
														setModalMode('view');
														setModalOpen(true);
													}}
													style={[
														styles.taskRow,
														{
															backgroundColor: theme.card,
															borderColor: theme.border,
															borderLeftWidth: 3,
															borderLeftColor: typeVisual.hex,
															opacity: ev.isCompleted ? 0.55 : 1,
														},
													]}
												>
													<View style={styles.rowMain}>
														<View style={styles.eventTitleWithDriveRow}>
															<Text
																style={[styles.subjectText, { flex: 1, color: theme.text, textDecorationLine: ev.isCompleted ? 'line-through' : 'none' }]}
																numberOfLines={1}
															>
																{ev.subject}
															</Text>
															{checklistInfo && (
																<View style={styles.driveInlineBadge}>
																	<ListChecks size={10} color={theme.accent} strokeWidth={2.2} />
																	<Text style={[styles.driveInlineText, { color: theme.accent }]}>{checklistInfo.label}</Text>
																</View>
															)}
														</View>
														<Text style={[styles.subLineText, { color: theme.textMuted }]} numberOfLines={1}>
															{[wbInfoLabel || typeShort, timeRange, linked?.dossierName || '', effectiveLoc].filter(Boolean).join(' · ')}
														</Text>
													</View>

													<TouchableOpacity
														activeOpacity={0.8}
														onPress={() => void toggleCompletion(ev)}
														style={[
															styles.checkCircle,
															{
																backgroundColor: ev.isCompleted ? theme.accent : 'transparent',
																borderColor: ev.isCompleted ? theme.accent : theme.border,
															},
														]}
													>
														{ev.isCompleted && <Check size={12} color={theme.accentOnPrimary} strokeWidth={2.8} />}
													</TouchableOpacity>
												</TouchableOpacity>
											);
										})
									)}
								</View>
							</View>
						) : viewMode === 'week' ? (
							<View style={[styles.dayGridContainer, { height: totalGridHeight }]}>
								{/* Vertical Time Axis Divider */}
								<View style={[styles.timeAxisLine, { backgroundColor: theme.border }]} />

								{/* Horizontal Hour Lines & Hour Labels */}
								{hoursList.map((hour) => {
									const top = (hour - gridStartHour) * hourHeight;
									const label = `${String(hour).padStart(2, '0')}:00`;
									return (
										<View key={hour} style={[styles.hourRow, { top }]} pointerEvents="none">
											<View style={styles.hourLabelCol}>
												<Text style={[styles.hourLabelText, { color: theme.textMuted }]}>{label}</Text>
											</View>
											<View style={[styles.hourGridLine, { backgroundColor: theme.border }]} />
										</View>
									);
								})}

								{/* 7-Day Columns Canvas */}
								<View style={styles.weekColumnsCanvas}>
									{positionedWeekEventsByDay.map((dayCol, dayIdx) => {
										const isSelectedCol = dayCol.dateKey === activeDayKey;
										const isTodayCol = dayCol.dateKey === todayKey;
										return (
											<View
												key={dayCol.dateKey}
												style={[
													styles.weekDayColumn,
													dayIdx > 0 && { borderLeftWidth: 1, borderLeftColor: theme.border },
													isSelectedCol && { backgroundColor: 'rgba(164, 183, 149, 0.05)' },
												]}
											>
												{dayCol.positioned.map((pos) => {
													const { event: ev, top, height, colIndex, totalCols } = pos;
													const widthPct = 100 / totalCols;
													const leftPct = colIndex * widthPct;
													const isWb = ev.eventType === 'werkbon' || Boolean(ev.werkbon?.isWerkbon);
													const spanHours = Math.max(0.25, Math.round(((new Date(ev.endAt).getTime() - new Date(ev.startAt).getTime()) / 3600000) * 100) / 100);
													const wbHoursVal = isWb ? Number(ev.werkbon?.workedHours || 0) || spanHours : 0;
													const typeVisual = getEventTypeVisual(ev, theme);

													return (
														<TouchableOpacity
															key={`wk-${dayCol.dateKey}-${ev.id}`}
															activeOpacity={0.85}
															onPress={() => {
																setActiveDay(dayCol.date);
																setSelectedEvent(ev);
																setModalMode('view');
																setModalOpen(true);
															}}
															style={[
																styles.weekEventBlock,
																{
																	top,
																	height: Math.max(20, height - 2),
																	left: `${leftPct}%`,
																	width: `${widthPct}%`,
																	backgroundColor: typeVisual.softBg,
																	borderColor: typeVisual.borderColor,
																	borderLeftColor: typeVisual.hex,
																	opacity: ev.isCompleted ? 0.55 : 1,
																},
															]}
														>
															<Text
																style={[
																	styles.weekEventBlockTitle,
																	{
																		color: theme.text,
																		textDecorationLine: ev.isCompleted ? 'line-through' : 'none',
																	},
																]}
																numberOfLines={height >= 44 ? 2 : 1}
															>
																{ev.subject}
															</Text>
															{height >= 34 && isWb && (
																<Text style={[styles.weekEventBlockSub, { color: typeVisual.textColor }]} numberOfLines={1}>
																	{ev.werkbon?.code || 'WB'}
																	{wbHoursVal > 0 ? ` (${String(wbHoursVal).replace('.', ',')}u)` : ''}
																</Text>
															)}
														</TouchableOpacity>
													);
												})}

												{isTodayCol && redLineTop >= 0 && redLineTop <= totalGridHeight && (
													<View style={[styles.weekTodayRedLine, { top: redLineTop }]} pointerEvents="none">
														<View style={styles.redNowDot} />
														<View style={styles.redNowLine} />
													</View>
												)}
											</View>
										);
									})}
								</View>
							</View>
						) : (
							<View style={[styles.dayGridContainer, { height: totalGridHeight }]}>
								{/* Vertical Time Axis Divider */}
								<View style={[styles.timeAxisLine, { backgroundColor: theme.border }]} />

								{/* Horizontal Hour Lines & Hour Labels */}
								{hoursList.map((hour) => {
									const top = (hour - gridStartHour) * hourHeight;
									const label = `${String(hour).padStart(2, '0')}:00`;
									return (
										<View key={hour} style={[styles.hourRow, { top }]} pointerEvents="none">
											<View style={styles.hourLabelCol}>
												<Text style={[styles.hourLabelText, { color: theme.textMuted }]}>{label}</Text>
											</View>
											<View style={[styles.hourGridLine, { backgroundColor: theme.border }]} />
										</View>
									);
								})}

								{/* Positioned Day Event Blocks */}
								<View style={styles.eventsCanvas}>
									{/* Live Ghost Drop Slot Preview on the Day Grid */}
									{dragState && dragState.dropTarget === 'grid' && (
										<View
											pointerEvents="none"
											style={[
												styles.ghostSlotBlock,
												{
													top: ghostTop,
													height: ghostHeight,
													backgroundColor: theme.accentSoft,
													borderColor: theme.accent,
												},
											]}
										>
											<Text style={[styles.ghostSlotTime, { color: theme.accent }]}>{ghostTimeRange}</Text>
											<Text style={[styles.ghostSlotTitle, { color: theme.text }]} numberOfLines={1}>
												{dragState.event.subject}
											</Text>
										</View>
									)}

									{positionedTimedEvents.map((pos) => {
										const { event: ev, top, height, colIndex, totalCols } = pos;
										const isBeingDragged = dragState?.event.id === ev.id;
										const widthPct = 100 / totalCols;
										const leftPct = colIndex * widthPct;
										const linked = ev.linkedTargets?.[0];
										const driving = drivingByEventId[ev.id];
										const effectiveLoc = getEffectiveEventLocation(ev, dossiers);
										const timeRange = `${new Date(ev.startAt).toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' })} – ${new Date(ev.endAt).toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' })}`;
										const spanHours = Math.max(0.25, Math.round(((new Date(ev.endAt).getTime() - new Date(ev.startAt).getTime()) / 3600000) * 100) / 100);
										const wbHoursVal = ev.eventType === 'werkbon' || ev.werkbon?.isWerkbon ? Number(ev.werkbon?.workedHours || 0) || spanHours : 0;
										const wbInfoLabel =
											ev.eventType === 'werkbon' || ev.werkbon?.isWerkbon
												? `${ev.werkbon?.code || 'Werkbon'}${wbHoursVal > 0 ? ` (${String(wbHoursVal).replace('.', ',')}u)` : ''}`
												: '';
										const checklistInfo = getEventChecklistSummary(ev);
										const typeVisual = getEventTypeVisual(ev, theme);
										const typeShort = !wbInfoLabel && ev.eventType ? typeVisual.label : '';
										const subInfo = [wbInfoLabel || typeShort, timeRange, driving?.shortLabel || '', linked?.dossierName || '', effectiveLoc].filter(Boolean).join(' · ');

										return (
											<TouchableOpacity
												key={ev.id}
												activeOpacity={0.85}
												onPress={() => {
													if (dragState) return;
													setSelectedEvent(ev);
													setModalMode('view');
													setModalOpen(true);
												}}
												onLongPress={(e) => beginDrag(ev, 'grid', e.nativeEvent.pageY)}
												delayLongPress={200}
												style={[
													styles.dayEventBlock,
													{
														top,
														height: Math.max(28, height - 2),
														left: `${leftPct}%`,
														width: `${widthPct}%`,
														backgroundColor: typeVisual.softBg,
														borderColor: isBeingDragged ? theme.accent : typeVisual.borderColor,
														borderLeftColor: typeVisual.hex,
														opacity: isBeingDragged ? 0.35 : ev.isCompleted ? 0.55 : 1,
													},
												]}
											>
												<View onTouchStart={(e) => beginDrag(ev, 'grid', e.nativeEvent.pageY)} style={styles.gripHandleHitbox}>
													<GripVertical size={13} color={typeVisual.textColor} strokeWidth={2.2} />
												</View>

												<View style={{ flex: 1 }}>
													<View style={styles.eventTitleWithDriveRow}>
														<Text
															style={[
																styles.eventBlockTitle,
																{
																	flex: 1,
																	color: theme.text,
																	textDecorationLine: ev.isCompleted ? 'line-through' : 'none',
																},
															]}
															numberOfLines={height >= 54 ? 2 : 1}
														>
															{ev.subject}
														</Text>
														{checklistInfo && (
															<View style={styles.driveInlineBadge}>
																<ListChecks size={10} color={theme.accent} strokeWidth={2.2} />
																<Text style={[styles.driveInlineText, { color: theme.accent }]}>{checklistInfo.label}</Text>
															</View>
														)}
														{driving && (
															<TouchableOpacity
																activeOpacity={0.8}
																onPress={() => effectiveLoc && openDrivingNavigation(effectiveLoc)}
																onLongPress={() => effectiveLoc && openNavigationAppPicker(effectiveLoc)}
																style={styles.driveInlineBadge}
															>
																<Car size={10} color={theme.accent} strokeWidth={2.2} />
																<Text style={[styles.driveInlineText, { color: theme.accent }]}>{driving.shortLabel}</Text>
															</TouchableOpacity>
														)}
													</View>
													{height >= 42 && (
														<Text style={[styles.eventBlockSub, { color: theme.textMuted }]} numberOfLines={1}>
															{subInfo}
														</Text>
													)}
												</View>

												<TouchableOpacity
													activeOpacity={0.8}
													onPress={() => void toggleCompletion(ev)}
													style={[
														styles.blockCheckCircle,
														{
															backgroundColor: ev.isCompleted ? typeVisual.hex : 'transparent',
															borderColor: ev.isCompleted ? typeVisual.hex : typeVisual.borderColor,
														},
													]}
												>
													{ev.isCompleted && <Check size={11} color={typeVisual.onSolidText} strokeWidth={2.8} />}
												</TouchableOpacity>
											</TouchableOpacity>
										);
									})}
								</View>

								{/* Live Red Current-Time Line ("waar we nu zitten") */}
								{isTodaySelected && redLineTop >= 0 && redLineTop <= totalGridHeight && (
									<View style={[styles.redNowRow, { top: redLineTop }]} pointerEvents="none">
										<View style={styles.redNowTimeWrap}>
											<View style={styles.redNowBadge}>
												<Text style={styles.redNowBadgeText}>{nowTimeLabel}</Text>
											</View>
										</View>
										<View style={styles.redNowDot} />
										<View style={styles.redNowLine} />
									</View>
								)}
							</View>
						)}
					</ScrollView>
				)}

				{/* Floating Wachtrij Card in Agenda (Opened via Clipboard icon next to +, or shown as drop zone while dragging) */}
				{(queueExpanded || Boolean(dragState)) && (
					<View
						ref={queueTrayRef}
						onLayout={measureDropZones}
						style={[
							styles.floatingQueueCard,
							{
								bottom: activeTimer ? 92 : 12,
								backgroundColor: dragState?.dropTarget === 'queue' ? theme.accentSoft : theme.foreground,
								borderColor: dragState?.dropTarget === 'queue' ? theme.accent : theme.border,
							},
						]}
					>
						<TouchableOpacity activeOpacity={0.85} onPress={() => setQueueExpanded((v) => !v)} style={styles.queueTrayHeader}>
							<View style={styles.queueTrayHeaderLeft}>
								<ClipboardList size={14} color={dragState?.dropTarget === 'queue' ? theme.accent : theme.textMuted} strokeWidth={2.2} />
								<Text style={[styles.queueTrayTitle, { color: dragState?.dropTarget === 'queue' ? theme.accent : theme.text }]}>
									{dragState?.dropTarget === 'queue' ? 'Loslaten om in Wachtrij te plaatsen' : `Wachtrij (${openQueuedTasks.length})`}
								</Text>
							</View>
							<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
								<TouchableOpacity
									activeOpacity={0.8}
									onPress={() => {
										void Haptics.selectionAsync().catch(() => {});
										setSelectedEvent(null);
										setModalMode('create');
										setModalDefaultIsQueued(true);
										setModalDefaultUnassigned(true);
										setModalOpen(true);
									}}
									style={{
										flexDirection: 'row',
										alignItems: 'center',
										gap: 4,
										paddingHorizontal: 8,
										paddingVertical: 4,
										borderRadius: 7,
										backgroundColor: theme.accentSoft,
										borderWidth: 1,
										borderColor: theme.accentBorder,
									}}
								>
									<Plus size={12} color={theme.accent} strokeWidth={2.5} />
									<Text style={{ fontSize: 11, fontWeight: '700', color: theme.accent }}>Ticket</Text>
								</TouchableOpacity>
								{queueExpanded ? (
									<View style={[styles.floatingQueueClosePill, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
										<X size={13} color={theme.textMuted} strokeWidth={2.3} />
									</View>
								) : (
									<ChevronUp size={15} color={theme.textMuted} />
								)}
							</View>
						</TouchableOpacity>

						{queueExpanded && (
							<ScrollView scrollEnabled={!dragState} style={styles.queueScroll} contentContainerStyle={styles.queueListContent}>
								{openQueuedTasks.length === 0 ? (
									<Text style={[styles.emptyQueueText, { color: theme.textMuted }]}>Sleep een afspraak hierheen om terug in de wachtrij te zetten.</Text>
								) : (
									openQueuedTasks.map((ev) => {
										const isBeingDragged = dragState?.event.id === ev.id;
										const linked = ev.linkedTargets?.[0];
										const driving = drivingByEventId[ev.id];
										const effectiveLoc = getEffectiveEventLocation(ev, dossiers);
										const checklistInfo = getEventChecklistSummary(ev);
										const typeVisual = getEventTypeVisual(ev, theme);
										const typeShort = ev.eventType ? typeVisual.label : '';

										return (
											<TouchableOpacity
												key={ev.id}
												activeOpacity={0.85}
												onPress={() => {
													if (dragState) return;
													setSelectedEvent(ev);
													setModalMode('view');
													setModalOpen(true);
												}}
												onLongPress={(e) => beginDrag(ev, 'queue', e.nativeEvent.pageY)}
												delayLongPress={200}
												style={[
													styles.taskRow,
													{
														backgroundColor: theme.card,
														borderColor: isBeingDragged ? theme.accent : theme.border,
														borderLeftWidth: 3,
														borderLeftColor: typeVisual.hex,
														opacity: isBeingDragged ? 0.35 : 1,
													},
												]}
											>
												<View onTouchStart={(e) => beginDrag(ev, 'queue', e.nativeEvent.pageY)} style={styles.gripHandleHitbox}>
													<GripVertical size={14} color={theme.textMuted} strokeWidth={2.2} />
												</View>

												<View style={styles.rowMain}>
													<View style={styles.eventTitleWithDriveRow}>
														<Text style={[styles.subjectText, { flex: 1, color: theme.text }]} numberOfLines={1}>
															{ev.subject}
														</Text>
														{checklistInfo && (
															<View style={styles.driveInlineBadge}>
																<ListChecks size={10} color={theme.accent} strokeWidth={2.2} />
																<Text style={[styles.driveInlineText, { color: theme.accent }]}>{checklistInfo.label}</Text>
															</View>
														)}
														{driving && (
															<TouchableOpacity
																activeOpacity={0.8}
																onPress={() => effectiveLoc && openDrivingNavigation(effectiveLoc)}
																onLongPress={() => effectiveLoc && openNavigationAppPicker(effectiveLoc)}
																style={styles.driveInlineBadge}
															>
																<Car size={10} color={theme.accent} strokeWidth={2.2} />
																<Text style={[styles.driveInlineText, { color: theme.accent }]}>{driving.shortLabel}</Text>
															</TouchableOpacity>
														)}
													</View>
													{(ev.isUnassigned || !ev.ownerId || typeShort || linked || effectiveLoc || ev.deadlineAt) && (
														<TouchableOpacity
															activeOpacity={0.8}
															disabled={!effectiveLoc}
															onPress={() => effectiveLoc && openMaps(effectiveLoc)}
															onLongPress={() => effectiveLoc && openNavigationAppPicker(effectiveLoc)}
															style={styles.subLineRow}
														>
															{Boolean(effectiveLoc) && <MapPin size={10} color={theme.textMuted} strokeWidth={2} />}
															<Text style={[styles.subLineText, { color: theme.textMuted }]} numberOfLines={1}>
																{[
																	ev.isUnassigned || (!ev.ownerId && !ev.ownerEmail) ? 'Niet toegewezen' : '',
																	typeShort,
																	ev.deadlineAt ? `⚑ Deadline ${new Date(ev.deadlineAt).toLocaleDateString('nl-BE', { day: 'numeric', month: 'short' })}` : '',
																	linked?.dossierName || '',
																	effectiveLoc,
																]
																	.filter(Boolean)
																	.join(' · ')}
															</Text>
														</TouchableOpacity>
													)}
												</View>

												<TouchableOpacity
													activeOpacity={0.8}
													onPress={() => void toggleCompletion(ev)}
													style={[
														styles.checkCircle,
														{
															backgroundColor: ev.isCompleted ? theme.accent : 'transparent',
															borderColor: ev.isCompleted ? theme.accent : theme.border,
														},
													]}
												>
													{ev.isCompleted && <Check size={12} color={theme.accentOnPrimary} strokeWidth={2.8} />}
												</TouchableOpacity>
											</TouchableOpacity>
										);
									})
								)}
							</ScrollView>
						)}
					</View>
				)}

				{/* Floating Active Session Card rendered directly inside the Agenda */}
				{activeTimer && (
					<EasyParkBottomSessionBar
						timer={activeTimer}
						nowMs={timerTickMs}
						theme={theme}
						onOpenSheet={() => setSessionSheetOpen(true)}
						onRequestPause={() => setPauseConfirmModalOpen(true)}
						onRequestStop={() => setStopModalOpen(true)}
					/>
				)}
			</View>

			{/* Floating Drag Overlay Pill Following Finger */}
			{dragState && (
				<View
					pointerEvents="none"
					style={[
						styles.floatingDragCard,
						{
							top: Math.max(60, dragState.pageY - 58),
							backgroundColor: theme.cardElevated,
							borderColor: theme.accent,
						},
					]}
				>
					<Text style={[styles.floatingDragTime, { color: theme.accent }]}>{dragState.dropTarget === 'queue' ? 'Naar Wachtrij' : ghostTimeRange}</Text>
					<Text style={[styles.floatingDragTitle, { color: theme.text }]} numberOfLines={1}>
						{dragState.event.subject}
					</Text>
				</View>
			)}

			{/* Item Detail / Create / Edit Modal */}
			<CalendarEventModal
				visible={modalOpen}
				mode={modalMode}
				event={selectedEvent}
				dossiers={dossiers}
				teamMembers={teamMembers}
				currentUserName={metadata.activeUserName}
				defaultType={modalDefaultIsQueued ? 'taak' : 'afspraak'}
				defaultIsQueued={modalDefaultIsQueued}
				defaultUnassigned={modalDefaultUnassigned}
				defaultDateStr={activeDayKey}
				userId={metadata.activeUserEmail || metadata.activeUserId}
				domain={metadata.domain}
				theme={theme}
				onClose={() => setModalOpen(false)}
				onSaved={(saved) => {
					if (saved.isQueued) {
						setQueueExpanded(true);
						setEvents((prev) => prev.filter((e) => e.id !== saved.id));
						setQueuedTasks((prev) => {
							const exists = prev.some((e) => e.id === saved.id);
							return exists ? prev.map((e) => (e.id === saved.id ? { ...e, ...saved, isQueued: true } : e)) : [{ ...saved, isQueued: true }, ...prev];
						});
					} else {
						setQueuedTasks((prev) => prev.filter((e) => e.id !== saved.id));
						setEvents((prev) => {
							const exists = prev.some((e) => e.id === saved.id);
							return exists ? prev.map((e) => (e.id === saved.id ? { ...e, ...saved, isQueued: false } : e)) : [{ ...saved, isQueued: false }, ...prev];
						});
					}
				}}
				onDeleted={(deletedId) => {
					setEvents((prev) => prev.filter((e) => e.id !== deletedId));
					setQueuedTasks((prev) => prev.filter((e) => e.id !== deletedId));
					if (activeTimer?.eventId === deletedId) {
						lastLocalTimerMutationMsRef.current = Date.now();
						activeTimerRef.current = null;
						setActiveTimer(null);
						void saveActiveWerkbonTimer(null, activeTimerUserKey);
						void syncActiveWerkbonTimerToServer(metadata.activeUserEmail || metadata.activeUserId, null, metadata.domain);
					}
				}}
			/>

			{/* Start Werkbon Modal (pick bon of activeDay, recommended from Wachtrij, or create new bon on the spot) */}
			<StartWerkbonModal
				visible={startModalOpen}
				activeDay={activeDay}
				dayEvents={dayEvents}
				queuedTasks={openQueuedTasks}
				dossiers={dossiers}
				teamMembers={teamMembers}
				currentUserName={metadata.activeUserName}
				drivingByEventId={drivingByEventId}
				userId={metadata.activeUserEmail || metadata.activeUserId}
				domain={metadata.domain}
				theme={theme}
				excludeEventId={switchingIntervention ? activeTimer?.eventId : undefined}
				onClose={() => {
					setStartModalOpen(false);
					setSwitchingIntervention(false);
				}}
				onStartTimer={async (timer, updatedOrCreatedEvent) => {
					const prevTimer = switchingIntervention ? activeTimerRef.current : null;
					setSwitchingIntervention(false);
					let nextTimerToSave = timer;
					if (prevTimer && prevTimer.eventId !== updatedOrCreatedEvent.id) {
						const { pendelMins } = await finalizePreviousWerkbonForSwitch(prevTimer, Date.now(), Date.now());
						if (pendelMins > 0) {
							nextTimerToSave = { ...timer, outboundTravelMinutes: pendelMins };
						}
					}
					lastLocalTimerMutationMsRef.current = Date.now();
					activeTimerRef.current = nextTimerToSave;
					setActiveTimer(nextTimerToSave);
					setTimerTickMs(Date.now());
					void saveActiveWerkbonTimer(nextTimerToSave, activeTimerUserKey);
					void syncActiveWerkbonTimerToServer(metadata.activeUserEmail || metadata.activeUserId, nextTimerToSave, metadata.domain);
					setQueuedTasks((prev) => prev.filter((e) => e.id !== updatedOrCreatedEvent.id));
					setEvents((prev) => {
						const exists = prev.some((e) => e.id === updatedOrCreatedEvent.id);
						return exists
							? prev.map((e) => (e.id === updatedOrCreatedEvent.id ? { ...e, ...updatedOrCreatedEvent, isQueued: false } : e))
							: [{ ...updatedOrCreatedEvent, isQueued: false }, ...prev];
					});
				}}
			/>

			{/* EasyPark-Style Circular Active Werkbon Session Modal */}
			<ActiveWerkbonSessionModal
				visible={sessionSheetOpen && Boolean(activeTimer)}
				timer={activeTimer}
				existingEvent={events.find((e) => e.id === activeTimer?.eventId) || queuedTasks.find((e) => e.id === activeTimer?.eventId) || null}
				nowMs={timerTickMs}
				theme={theme}
				onClose={() => setSessionSheetOpen(false)}
				onRequestPause={() => setPauseConfirmModalOpen(true)}
				onRequestStop={() => setStopModalOpen(true)}
				onOpenChecklist={() => {
					setSessionSheetOpen(false);
					setTimeout(() => setSessionChecklistOpen(true), 160);
				}}
				onOpenMedia={() => {
					setSessionSheetOpen(false);
					setTimeout(() => setSessionMediaOpen(true), 160);
				}}
				onConfirmOnSiteNow={() => {
					if (activeTimer) void commitOnSiteArrival(activeTimer, Date.now());
				}}
				onStartReturnTripNow={() => {
					if (activeTimer) void commitReturnTripStart(activeTimer, Date.now());
				}}
				onSwitchToNextWerkbon={() => {
					setSwitchingIntervention(true);
					setStartModalOpen(true);
				}}
			/>

			{/* Dedicated To-do / Takenlijst Modal tapped directly from Active Session */}
			<ActiveSessionChecklistModal
				visible={sessionChecklistOpen && Boolean(activeTimer)}
				timer={activeTimer}
				existingEvent={events.find((e) => e.id === activeTimer?.eventId) || queuedTasks.find((e) => e.id === activeTimer?.eventId) || null}
				userId={metadata.activeUserEmail || metadata.activeUserId}
				domain={metadata.domain}
				theme={theme}
				onClose={() => setSessionChecklistOpen(false)}
				onBackToSession={() => {
					setSessionChecklistOpen(false);
					setTimeout(() => setSessionSheetOpen(true), 160);
				}}
				onEventUpdated={(updatedEv) => {
					setEvents((prev) => prev.map((e) => (e.id === updatedEv.id ? { ...e, ...updatedEv } : e)));
					setQueuedTasks((prev) => prev.map((e) => (e.id === updatedEv.id ? { ...e, ...updatedEv } : e)));
				}}
			/>

			{/* Dedicated Foto's & Schets Modal tapped directly from Active Session */}
			<ActiveSessionMediaModal
				visible={sessionMediaOpen && Boolean(activeTimer)}
				timer={activeTimer}
				existingEvent={events.find((e) => e.id === activeTimer?.eventId) || queuedTasks.find((e) => e.id === activeTimer?.eventId) || null}
				userId={metadata.activeUserEmail || metadata.activeUserId}
				userName={metadata.activeUserName}
				domain={metadata.domain}
				theme={theme}
				onClose={() => setSessionMediaOpen(false)}
				onBackToSession={() => {
					setSessionMediaOpen(false);
					setTimeout(() => setSessionSheetOpen(true), 160);
				}}
				onEventUpdated={(updatedEv) => {
					setEvents((prev) => prev.map((e) => (e.id === updatedEv.id ? { ...e, ...updatedEv } : e)));
					setQueuedTasks((prev) => prev.map((e) => (e.id === updatedEv.id ? { ...e, ...updatedEv } : e)));
				}}
			/>

			{/* Pause / Resume Werkbon Confirmation Modal */}
			<PauseWerkbonConfirmModal
				visible={pauseConfirmModalOpen}
				timer={activeTimer}
				theme={theme}
				onClose={() => setPauseConfirmModalOpen(false)}
				onConfirmTogglePause={(updatedTimer) => {
					lastLocalTimerMutationMsRef.current = Date.now();
					activeTimerRef.current = updatedTimer;
					setActiveTimer(updatedTimer);
					setTimerTickMs(Date.now());
					void saveActiveWerkbonTimer(updatedTimer, activeTimerUserKey);
					void syncActiveWerkbonTimerToServer(metadata.activeUserEmail || metadata.activeUserId, updatedTimer, metadata.domain);
				}}
			/>

			{/* Stop Werkbon Modal (confirm elapsed hours & save to Cafca Werkbon) */}
			<StopWerkbonModal
				visible={stopModalOpen}
				timer={activeTimer}
				existingEvent={events.find((e) => e.id === activeTimer?.eventId) || null}
				dossiers={dossiers}
				teamMembers={teamMembers}
				currentUserName={metadata.activeUserName}
				userId={metadata.activeUserEmail || metadata.activeUserId}
				domain={metadata.domain}
				theme={theme}
				onClose={() => setStopModalOpen(false)}
				onStopped={(updatedEvent) => {
					lastLocalTimerMutationMsRef.current = Date.now();
					activeTimerRef.current = null;
					setActiveTimer(null);
					setSessionSheetOpen(false);
					void saveActiveWerkbonTimer(null, activeTimerUserKey);
					void syncActiveWerkbonTimerToServer(metadata.activeUserEmail || metadata.activeUserId, null, metadata.domain);
					setEvents((prev) => prev.map((e) => (e.id === updatedEvent.id ? { ...e, ...updatedEvent } : e)));
				}}
			/>

			{/* Account & Settings Modal (Clean Minimal Flat Design) */}
			<Modal visible={accountModalOpen} transparent animationType="slide" onRequestClose={() => setAccountModalOpen(false)}>
				<View style={styles.modalBackdrop}>
					<View style={[styles.accountSheet, { backgroundColor: theme.background, borderColor: theme.border, padding: 0, overflow: 'hidden' }]}>
						<View
							style={{
								flexDirection: 'row',
								alignItems: 'center',
								justifyContent: 'space-between',
								paddingHorizontal: 18,
								paddingVertical: 14,
								borderBottomWidth: 1,
								borderBottomColor: theme.border,
							}}
						>
							<View style={{ flex: 1 }}>
								<Text style={{ fontSize: 16, fontWeight: '700', color: theme.text }} numberOfLines={1}>
									{metadata.activeUserName}
								</Text>
								<Text style={{ fontSize: 12, color: theme.textMuted }} numberOfLines={1}>
									{metadata.activeUserEmail}
								</Text>
							</View>
							<TouchableOpacity activeOpacity={0.8} onPress={() => setAccountModalOpen(false)} style={[styles.closeBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
								<X size={15} color={theme.text} strokeWidth={2.2} />
							</TouchableOpacity>
						</View>

						<ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingVertical: 14, gap: 12 }} showsVerticalScrollIndicator={false}>
							{/* QR Login & Toestelkoppeling */}
							<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
								<Text style={{ width: 90, fontSize: 10, fontWeight: '700', letterSpacing: 0.7, color: theme.textMuted }}>QR LOGIN</Text>
								<View style={{ flex: 1, flexDirection: 'row', gap: 6 }}>
									<TouchableOpacity
										activeOpacity={0.85}
										onPress={() => {
											void Haptics.selectionAsync().catch(() => {});
											setAccountModalOpen(false);
											setTimeout(() => onOpenQrModal?.({ tab: 'scan' }), 120);
										}}
										style={{
											flex: 1.2,
											height: 32,
											borderRadius: 8,
											backgroundColor: theme.accent,
											flexDirection: 'row',
											alignItems: 'center',
											justifyContent: 'center',
											gap: 6,
										}}
									>
										<QrCode size={13} color={theme.accentOnPrimary} strokeWidth={2.3} />
										<Text style={{ fontSize: 11, fontWeight: '800', color: theme.accentOnPrimary }}>Scan QR</Text>
									</TouchableOpacity>
									<TouchableOpacity
										activeOpacity={0.85}
										onPress={() => {
											void Haptics.selectionAsync().catch(() => {});
											setAccountModalOpen(false);
											setTimeout(() => onOpenQrModal?.({ tab: 'show' }), 120);
										}}
										style={{
											flex: 1,
											height: 32,
											borderRadius: 8,
											borderWidth: 1,
											borderColor: theme.border,
											backgroundColor: theme.card,
											alignItems: 'center',
											justifyContent: 'center',
										}}
									>
										<Text style={{ fontSize: 11, fontWeight: '600', color: theme.text }}>Deel sessie</Text>
									</TouchableOpacity>
								</View>
							</View>
							{/* Thema */}
							<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
								<Text style={{ width: 90, fontSize: 10, fontWeight: '700', letterSpacing: 0.7, color: theme.textMuted }}>THEMA</Text>
								<View style={{ flex: 1, flexDirection: 'row', gap: 6 }}>
									{[
										{ id: 'system' as const, label: 'Systeem' },
										{ id: 'dark' as const, label: 'Donker' },
										{ id: 'light' as const, label: 'Licht' },
									].map((opt) => {
										const active = metadata.themeMode === opt.id;
										return (
											<TouchableOpacity
												key={opt.id}
												activeOpacity={0.8}
												onPress={async () => {
													void Haptics.selectionAsync().catch(() => {});
													const saved = await saveMobileMetadata({ themeMode: opt.id });
													onMetadataChange(saved);
													void saveUserAppearance(metadata.activeUserEmail || metadata.activeUserId, { theme: opt.id }, metadata.domain);
												}}
												style={{
													flex: 1,
													height: 32,
													borderRadius: 8,
													borderWidth: 1,
													alignItems: 'center',
													justifyContent: 'center',
													backgroundColor: active ? theme.accentSoft : theme.card,
													borderColor: active ? theme.accent : theme.border,
												}}
											>
												<Text style={{ fontSize: 11, fontWeight: '600', color: active ? theme.accent : theme.textMuted }}>{opt.label}</Text>
											</TouchableOpacity>
										);
									})}
								</View>
							</View>

							{/* Kleurstijl */}
							<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
								<Text style={{ width: 90, fontSize: 10, fontWeight: '700', letterSpacing: 0.7, color: theme.textMuted }}>STIJL</Text>
								<View style={{ flex: 1, flexDirection: 'row', gap: 6 }}>
									{[
										{ id: 'system' as const, label: 'Kleur' },
										{ id: 'monochrome' as const, label: 'Zwart & Wit' },
									].map((opt) => {
										const active = metadata.colorStyle === opt.id;
										return (
											<TouchableOpacity
												key={opt.id}
												activeOpacity={0.8}
												onPress={async () => {
													void Haptics.selectionAsync().catch(() => {});
													const saved = await saveMobileMetadata({ colorStyle: opt.id });
													onMetadataChange(saved);
												}}
												style={{
													flex: 1,
													height: 32,
													borderRadius: 8,
													borderWidth: 1,
													alignItems: 'center',
													justifyContent: 'center',
													backgroundColor: active ? theme.accentSoft : theme.card,
													borderColor: active ? theme.accent : theme.border,
												}}
											>
												<Text style={{ fontSize: 11, fontWeight: '600', color: active ? theme.accent : theme.textMuted }}>{opt.label}</Text>
											</TouchableOpacity>
										);
									})}
								</View>
							</View>

							{/* Accentkleur */}
							<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
								<Text style={{ width: 90, fontSize: 10, fontWeight: '700', letterSpacing: 0.7, color: theme.textMuted }}>ACCENT</Text>
								<View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
									{STUDIO_ACCENT_PRESETS.map((preset) => {
										const isSelected = metadata.accentColor.toLowerCase() === preset.hex.toLowerCase();
										return (
											<TouchableOpacity
												key={preset.key}
												activeOpacity={0.8}
												onPress={async () => {
													void Haptics.selectionAsync().catch(() => {});
													const saved = await saveMobileMetadata({ accentColor: preset.hex });
													onMetadataChange(saved);
													void saveUserAppearance(metadata.activeUserEmail || metadata.activeUserId, { accent: preset.hex }, metadata.domain);
												}}
												style={{
													width: 26,
													height: 26,
													borderRadius: 13,
													borderWidth: 2,
													alignItems: 'center',
													justifyContent: 'center',
													borderColor: isSelected ? preset.hex : 'transparent',
													backgroundColor: isSelected ? theme.card : 'transparent',
												}}
											>
												<View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: preset.hex }} />
											</TouchableOpacity>
										);
									})}
								</View>
							</View>

							{/* Navigatie-app */}
							<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
								<Text style={{ width: 90, fontSize: 10, fontWeight: '700', letterSpacing: 0.7, color: theme.textMuted }}>NAVIGATIE</Text>
								<View style={{ flex: 1, flexDirection: 'row', gap: 6 }}>
									{[
										{ id: 'auto' as const, label: 'Standaard' },
										...(Platform.OS === 'ios' ? [{ id: 'apple' as const, label: 'Kaarten' }] : []),
										{ id: 'google' as const, label: 'Google' },
										{ id: 'waze' as const, label: 'Waze' },
									].map((opt) => {
										const active = (metadata.navigationApp || 'auto') === opt.id;
										return (
											<TouchableOpacity
												key={opt.id}
												activeOpacity={0.8}
												onPress={async () => {
													void Haptics.selectionAsync().catch(() => {});
													const saved = await saveMobileMetadata({ navigationApp: opt.id });
													onMetadataChange(saved);
												}}
												style={{
													flex: 1,
													height: 32,
													borderRadius: 8,
													borderWidth: 1,
													alignItems: 'center',
													justifyContent: 'center',
													backgroundColor: active ? theme.accentSoft : theme.card,
													borderColor: active ? theme.accent : theme.border,
												}}
											>
												<Text style={{ fontSize: 11, fontWeight: '600', color: active ? theme.accent : theme.textMuted }} numberOfLines={1}>
													{opt.label}
												</Text>
											</TouchableOpacity>
										);
									})}
								</View>
							</View>

							{/* Developer Mode */}
							<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
								<View style={{ width: 90 }}>
									<Text style={{ fontSize: 10, fontWeight: '700', letterSpacing: 0.7, color: theme.textMuted }}>DEVELOPER</Text>
								</View>
								<View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
									<Text style={{ fontSize: 12, fontWeight: '600', color: metadata.debug ? theme.accent : theme.textMuted }}>
										{metadata.debug ? 'Developer mode actief' : 'Developer mode uit'}
									</Text>
									<Switch
										value={Boolean(metadata.debug)}
										onValueChange={async (val) => {
											void Haptics.selectionAsync().catch(() => {});
											const saved = await saveMobileMetadata({ debug: val });
											onMetadataChange(saved);
										}}
										trackColor={{ false: theme.border, true: theme.accent }}
									/>
								</View>
							</View>

							{/* Koppeling & Updates (gescheiden door dunne lijn) */}
							<View style={{ borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 12, gap: 10 }}>
								{(() => {
									const currentMember = teamMembers.find(
										(m) =>
											m.isCurrentUser ||
											(metadata.activeUserId && m.id === metadata.activeUserId) ||
											(metadata.activeUserEmail && m.email && m.email.toLowerCase() === metadata.activeUserEmail.toLowerCase())
									);
									const isOutlookLinked = Boolean(currentMember?.hasOutlookConnected);
									const targetDomain = (metadata.domain || 'crea-accent.app').replace(/^https?:\/\//i, '').replace(/\/$/, '');
									const connectUrl = `https://account.${targetDomain}/api/connections/microsoft?userId=${encodeURIComponent(metadata.activeUserId || metadata.activeUserEmail)}`;

									return (
										<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
											<Text style={{ width: 90, fontSize: 10, fontWeight: '700', letterSpacing: 0.7, color: theme.textMuted }}>OUTLOOK</Text>
											<View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
												<View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
													{isOutlookLinked && <Check size={13} color={theme.accent} strokeWidth={2.5} />}
													<Text style={{ fontSize: 12, fontWeight: '600', color: isOutlookLinked ? theme.text : theme.textMuted }}>
														{isOutlookLinked ? 'Gekoppeld' : 'Niet gekoppeld'}
													</Text>
												</View>
												<TouchableOpacity
													activeOpacity={0.8}
													onPress={() => void Linking.openURL(connectUrl).catch(() => {})}
													style={{
														height: 30,
														paddingHorizontal: 10,
														borderRadius: 8,
														borderWidth: isOutlookLinked ? 1 : 0,
														borderColor: theme.border,
														backgroundColor: isOutlookLinked ? theme.card : theme.accent,
														alignItems: 'center',
														justifyContent: 'center',
													}}
												>
													<Text style={{ fontSize: 11, fontWeight: '700', color: isOutlookLinked ? theme.textMuted : theme.accentOnPrimary }}>
														{isOutlookLinked ? 'Opnieuw' : 'Koppelen'}
													</Text>
												</TouchableOpacity>
											</View>
										</View>
									);
								})()}

								<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
									<Text style={{ width: 90, fontSize: 10, fontWeight: '700', letterSpacing: 0.7, color: theme.textMuted }}>VERSIE</Text>
									<View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
										<Text style={{ fontSize: 12, fontWeight: '600', color: updateInfo?.outdated ? theme.accentOrange : theme.text }} numberOfLines={1}>
											v{MOBILE_CLIENT_VERSION}
											{updateInfo?.outdated && updateInfo.latestVersion ? ` → v${updateInfo.latestVersion}` : updateFeedback ? ` · ${updateFeedback}` : ''}
										</Text>
										<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
											{updateInfo?.outdated && (
												<TouchableOpacity
													activeOpacity={0.85}
													onPress={() => {
														void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
														setShowUpdateNotes(true);
													}}
													style={{
														height: 30,
														paddingHorizontal: 10,
														borderRadius: 8,
														backgroundColor: theme.accent,
														alignItems: 'center',
														justifyContent: 'center',
													}}
												>
													<Text style={{ fontSize: 11, fontWeight: '700', color: theme.accentOnPrimary }}>Update</Text>
												</TouchableOpacity>
											)}
											<TouchableOpacity
												activeOpacity={0.8}
												disabled={checkingUpdate}
												onPress={() => {
													void Haptics.selectionAsync().catch(() => {});
													void runUpdateCheck(true);
												}}
												style={{
													width: 30,
													height: 30,
													borderRadius: 8,
													borderWidth: 1,
													borderColor: theme.border,
													backgroundColor: theme.card,
													alignItems: 'center',
													justifyContent: 'center',
												}}
											>
												{checkingUpdate ? <ActivityIndicator size="small" color={theme.accent} /> : <RefreshCw size={13} color={theme.textMuted} strokeWidth={2.2} />}
											</TouchableOpacity>
										</View>
									</View>
								</View>
							</View>
						</ScrollView>

						<View
							style={{
								flexDirection: 'row',
								alignItems: 'center',
								justifyContent: 'space-between',
								paddingHorizontal: 18,
								paddingVertical: 12,
								borderTopWidth: 1,
								borderTopColor: theme.border,
							}}
						>
							<TouchableOpacity
								activeOpacity={0.85}
								onPress={() => void handleSignOut()}
								style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: theme.accentRed }}
							>
								<LogOut size={13} color={theme.accentRed} strokeWidth={2.2} />
								<Text style={{ fontSize: 12, fontWeight: '700', color: theme.accentRed }}>Uitloggen</Text>
							</TouchableOpacity>

							<TouchableOpacity
								activeOpacity={0.8}
								onPress={() => setAccountModalOpen(false)}
								style={{
									height: 34,
									paddingHorizontal: 16,
									borderRadius: 8,
									borderWidth: 1,
									borderColor: theme.border,
									backgroundColor: theme.card,
									alignItems: 'center',
									justifyContent: 'center',
								}}
							>
								<Text style={{ fontSize: 12, fontWeight: '700', color: theme.text }}>Sluiten</Text>
							</TouchableOpacity>
						</View>
					</View>
				</View>
			</Modal>
			<MobileUpdateNotesModal
				visible={showUpdateNotes}
				updateInfo={updateInfo}
				theme={theme}
				onCancel={() => setShowUpdateNotes(false)}
				onConfirm={() => {
					setShowUpdateNotes(false);
					void openMobileUpdateInstaller(updateInfo || undefined, metadata.domain);
				}}
			/>
		</View>
	);
}

const styles = StyleSheet.create({
	container: { flex: 1 },
	topHeader: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10, borderBottomWidth: 1, gap: 10 },
	headerTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
	title: { fontSize: 20, fontWeight: '800' },
	backToTodayHint: { fontSize: 11, fontWeight: '600', marginTop: 1 },
	subtitle: { fontSize: 12 },
	headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
	startStopHeaderBtn: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 5,
		paddingHorizontal: 11,
		height: 34,
		borderRadius: 17,
		borderWidth: 1,
	},
	startStopHeaderText: { fontSize: 12, fontWeight: '800' },
	queueHeaderBtn: {
		width: 34,
		height: 34,
		borderRadius: 17,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
		position: 'relative',
	},
	queueHeaderBadge: {
		position: 'absolute',
		top: -4,
		right: -4,
		minWidth: 16,
		height: 16,
		borderRadius: 8,
		paddingHorizontal: 3.5,
		alignItems: 'center',
		justifyContent: 'center',
	},
	queueHeaderBadgeText: { fontSize: 9, fontWeight: '900' },
	iconActionBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
	userAvatarBtn: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, alignItems: 'center', justifyContent: 'center', position: 'relative' },
	userAvatarText: { fontSize: 11, fontWeight: '800' },
	updateAvatarDot: {
		position: 'absolute',
		top: -2,
		right: -2,
		width: 10,
		height: 10,
		borderRadius: 5,
		borderWidth: 1.5,
	},
	weekBar: { flexDirection: 'row', alignItems: 'center', gap: 4 },
	weekArrowBtn: { paddingVertical: 8, paddingHorizontal: 4 },
	weekStripRow: { flex: 1, flexDirection: 'row', justifyContent: 'space-between', gap: 4 },
	weekStripCell: { flex: 1, borderRadius: 10, paddingVertical: 6, alignItems: 'center', justifyContent: 'center', gap: 2 },
	weekStripDayLabel: { fontSize: 10, fontWeight: '600' },
	weekStripDayNum: { fontSize: 13, fontWeight: '800' },
	dotRow: { height: 4, alignItems: 'center', justifyContent: 'center' },
	eventDot: { width: 4, height: 4, borderRadius: 2 },
	monthHeaderBar: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	monthNavArrowBtn: {
		width: 28,
		height: 28,
		borderRadius: 8,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	monthWeekdayRow: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	monthWeekdayCell: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	monthWeekdayText: {
		fontSize: 10,
		fontWeight: '800',
	},
	monthViewContainer: {
		paddingHorizontal: 12,
		paddingTop: 10,
		gap: 14,
	},
	monthMatrixCard: {
		borderRadius: 14,
		borderWidth: 1,
		overflow: 'hidden',
	},
	monthWeekRow: {
		flexDirection: 'row',
		minHeight: 78,
	},
	monthDayCell: {
		flex: 1,
		paddingHorizontal: 4,
		paddingVertical: 5,
		gap: 3,
	},
	monthDayHeaderRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
	},
	monthDayNumBadge: {
		width: 22,
		height: 22,
		borderRadius: 11,
		alignItems: 'center',
		justifyContent: 'center',
	},
	monthDayNumText: {
		fontSize: 11,
		fontWeight: '800',
	},
	monthDayPillsCol: {
		gap: 2,
	},
	monthEventPill: {
		borderRadius: 4,
		borderWidth: 0.5,
		paddingHorizontal: 3,
		paddingVertical: 1.5,
	},
	monthEventPillText: {
		fontSize: 8.5,
		fontWeight: '800',
	},
	monthMoreCountText: {
		fontSize: 8.5,
		fontWeight: '800',
		textAlign: 'center',
	},
	monthSelectedDaySection: {
		gap: 8,
	},
	monthSelectedDayHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 2,
	},
	monthSelectedDayTitle: {
		fontSize: 13,
		fontWeight: '800',
		textTransform: 'capitalize',
	},
	weekColumnsCanvas: {
		position: 'absolute',
		left: 56,
		right: 6,
		top: 0,
		bottom: 0,
		flexDirection: 'row',
	},
	weekDayColumn: {
		flex: 1,
		position: 'relative',
		height: '100%',
	},
	weekEventBlock: {
		position: 'absolute',
		borderRadius: 6,
		borderWidth: 1,
		borderLeftWidth: 2.5,
		paddingHorizontal: 3,
		paddingVertical: 2,
		overflow: 'hidden',
	},
	weekEventBlockTitle: {
		fontSize: 9.5,
		fontWeight: '800',
		lineHeight: 11,
	},
	weekEventBlockSub: {
		fontSize: 8.5,
		fontWeight: '800',
		marginTop: 1,
	},
	weekTodayRedLine: {
		position: 'absolute',
		left: 0,
		right: 0,
		flexDirection: 'row',
		alignItems: 'center',
		height: 12,
		marginTop: -6,
		zIndex: 25,
	},
	allDayBar: { flexDirection: 'row', alignItems: 'center', paddingTop: 8, borderTopWidth: 1, gap: 10 },
	allDayLabel: { width: 46, fontSize: 10, fontWeight: '700' },
	allDayChipsWrap: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
	allDayChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, borderWidth: 1 },
	allDayChipText: { fontSize: 12, fontWeight: '700' },
	dayGridViewport: { flex: 1 },
	centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center' },
	scrollContent: { paddingBottom: 24 },
	dayGridContainer: { position: 'relative', width: '100%', marginTop: GRID_TOP_OFFSET },
	timeAxisLine: { position: 'absolute', left: 56, top: 0, bottom: 0, width: 1 },
	hourRow: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', height: 20, marginTop: -10 },
	hourLabelCol: { width: 56, paddingRight: 8, alignItems: 'flex-end' },
	hourLabelText: { fontSize: 11, fontWeight: '600' },
	hourGridLine: { flex: 1, height: 1 },
	eventsCanvas: { position: 'absolute', left: 62, right: 12, top: 0, bottom: 0 },
	ghostSlotBlock: {
		position: 'absolute',
		left: 0,
		right: 0,
		borderRadius: 10,
		borderWidth: 1.5,
		paddingHorizontal: 10,
		paddingVertical: 6,
		zIndex: 30,
	},
	ghostSlotTime: { fontSize: 11, fontWeight: '800' },
	ghostSlotTitle: { fontSize: 12, fontWeight: '700' },
	dayEventBlock: {
		position: 'absolute',
		borderRadius: 10,
		borderWidth: 1,
		borderLeftWidth: 3.5,
		paddingRight: 10,
		paddingLeft: 4,
		paddingVertical: 6,
		flexDirection: 'row',
		alignItems: 'flex-start',
		gap: 4,
		overflow: 'hidden',
	},
	gripHandleHitbox: { paddingHorizontal: 4, paddingVertical: 2, alignItems: 'center', justifyContent: 'center' },
	eventTitleWithDriveRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
	driveInlineBadge: { flexDirection: 'row', alignItems: 'center', gap: 3 },
	driveInlineText: { fontSize: 10, fontWeight: '800' },
	eventBlockTitle: { fontSize: 13, fontWeight: '800' },
	eventBlockSub: { fontSize: 11, marginTop: 1 },
	blockCheckCircle: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
	redNowRow: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', height: 20, marginTop: -10, zIndex: 20 },
	redNowTimeWrap: { width: 52, alignItems: 'flex-end', paddingRight: 4 },
	redNowBadge: { backgroundColor: RED_NOW_COLOR, paddingHorizontal: 5, paddingVertical: 2, borderRadius: 6 },
	redNowBadgeText: { color: '#ffffff', fontSize: 10, fontWeight: '800' },
	redNowDot: { width: 9, height: 9, borderRadius: 4.5, backgroundColor: RED_NOW_COLOR, marginRight: -1 },
	redNowLine: { flex: 1, height: 1.5, backgroundColor: RED_NOW_COLOR },
	floatingQueueCard: {
		position: 'absolute',
		left: 12,
		right: 12,
		borderRadius: 16,
		borderWidth: 1,
		paddingHorizontal: 14,
		paddingTop: 10,
		paddingBottom: 10,
		zIndex: 42,
		elevation: 10,
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 6 },
		shadowOpacity: 0.22,
		shadowRadius: 12,
	},
	floatingQueueClosePill: {
		width: 24,
		height: 24,
		borderRadius: 12,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	queueTrayHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 4, gap: 8 },
	queueTrayHeaderLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 7 },
	queueTrayTitle: { fontSize: 12, fontWeight: '800' },
	queueAddPill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, borderWidth: 1 },
	queueAddPillText: { fontSize: 11, fontWeight: '800' },
	quickQueueRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 },
	quickQueueInput: { flex: 1, borderRadius: 10, borderWidth: 1, paddingHorizontal: 11, paddingVertical: 7, fontSize: 12 },
	quickQueueAddBtn: { width: 34, height: 34, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
	queueScroll: { maxHeight: 156 },
	queueListContent: { gap: 6, paddingBottom: 4 },
	emptyQueueText: { fontSize: 12, paddingVertical: 8 },
	taskRow: { flexDirection: 'row', alignItems: 'center', borderRadius: 12, borderWidth: 1, paddingRight: 12, paddingLeft: 6, paddingVertical: 9, gap: 6 },
	rowMain: { flex: 1, gap: 2 },
	subjectText: { fontSize: 13, fontWeight: '700' },
	subLineRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
	subLineText: { fontSize: 11 },
	checkCircle: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
	floatingDragCard: {
		position: 'absolute',
		left: 48,
		right: 24,
		borderRadius: 12,
		borderWidth: 1.5,
		paddingHorizontal: 14,
		paddingVertical: 9,
		zIndex: 99,
		elevation: 8,
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 4 },
		shadowOpacity: 0.3,
		shadowRadius: 8,
	},
	floatingDragTime: { fontSize: 11, fontWeight: '800' },
	floatingDragTitle: { fontSize: 13, fontWeight: '800' },
	loginScreen: { flex: 1, justifyContent: 'center', padding: 20 },
	loginCard: { borderRadius: 18, borderWidth: 1, padding: 20, gap: 12 },
	loginTitle: { fontSize: 20, fontWeight: '800' },
	loginSub: { fontSize: 12, lineHeight: 18 },
	input: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13 },
	primaryBtn: { borderRadius: 12, paddingVertical: 12, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
	primaryBtnText: { fontSize: 13, fontWeight: '800' },
	errorText: { fontSize: 12, fontWeight: '600' },
	modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
	accountSheet: { maxHeight: '85%', borderTopLeftRadius: 22, borderTopRightRadius: 22, borderWidth: 1, padding: 18, gap: 14 },
	sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
	sheetTitle: { fontSize: 17, fontWeight: '800' },
	closeBtn: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
	sectionBox: { borderRadius: 14, borderWidth: 1, padding: 14, gap: 10 },
	memberRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 10, borderWidth: 1 },
	memberAvatar: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
	memberAvatarText: { fontSize: 11, fontWeight: '800' },
	memberName: { fontSize: 13, fontWeight: '700' },
	memberEmail: { fontSize: 11 },
	settingLabel: { fontSize: 11, fontWeight: '600' },
	segmentRow: { flexDirection: 'row', gap: 8 },
	segmentBtn: { flex: 1, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
	segmentBtnText: { fontSize: 12, fontWeight: '700' },
	swatchGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
	swatchChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, borderWidth: 1 },
	swatchDot: { width: 10, height: 10, borderRadius: 5 },
	swatchLabel: { fontSize: 11, fontWeight: '700' },
	signOutBtn: { borderRadius: 10, borderWidth: 1, paddingVertical: 10, alignItems: 'center', justifyContent: 'center' },
	signOutBtnText: { fontSize: 12, fontWeight: '700' },
});
