/** @format */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Circle, Svg } from 'react-native-svg';
import {
	type AgendaChecklistItem,
	attachSketchToDossierTimeline,
	buildMobileDossierSearchKeywords,
	buildMobileProjectSearchKeywords,
	type CalendarAttachmentItem,
	type CalendarPenStroke,
	computeMobileFuzzyScore,
	createCalendarItem,
	extractSortedCafcaProjects,
	fetchAllDossiers,
	isRealDossierSummary,
	type StudioCalendarEvent,
	type StudioDossierSummary,
	type StudioTeamMember,
	updateCalendarItem,
	uploadCalendarAttachment,
} from '../api';
import { Calendar, Camera, Car, Check, ChevronDown, ChevronRight, ChevronUp, Clock, Folder, ImageIcon, ListChecks, MapPin, Navigation, Pause, PenTool, Play, Plus, Square, Trash2, X } from '../icons';
import { type DrivingTimeEstimate, getEffectiveEventLocation, getOfficeDrivingEstimateToAddress, getUserCurrentAddress, openDrivingNavigation, openNavigationAppPicker } from '../location';
import { type MobileThemePalette } from '../theme';
import { buildSketchSvgBase64, PenNotesModal, PenNotesPreview } from './PenNotesCanvas';

const ACTIVE_TIMER_STORAGE_KEY = 'crea_accent_mobile_active_werkbon_timer_v1';

function getActiveTimerStorageKey(userKey?: string): string | null {
	const clean = String(userKey || '')
		.trim()
		.toLowerCase();
	if (!clean) return null;
	return `${ACTIVE_TIMER_STORAGE_KEY}:${clean}`;
}

export interface ActiveWerkbonTimer {
	eventId: string;
	graphEventId?: string;
	subject: string;
	isWerkbon?: boolean;
	eventType?: string;
	werkbonCode?: string;
	dossierId?: string;
	dossierName?: string;
	locationAddress?: string;
	targetLat?: number;
	targetLon?: number;
	travelPhase?: 'outbound' | 'on_site' | 'return_trip';
	onSiteSinceCandidateMs?: number;
	arrivedOnSiteAtMs?: number;
	offSiteSinceCandidateMs?: number;
	returnTripStartedAtMs?: number;
	outboundTravelMinutes?: number;
	returnTravelMinutes?: number;
	travelMemo?: string;
	startedAtMs: number;
	accumulatedMs?: number;
	isPaused?: boolean;
	pausedAtMs?: number;
	priorWorkedHours: number;
	priorMaterials?: string;
	distanceKm?: number;
	technicianIds?: string[];
	technicianNames?: string[];
	technicianEmails?: string[];
}

export async function loadActiveWerkbonTimer(userKey?: string): Promise<ActiveWerkbonTimer | null> {
	try {
		// Remove legacy shared global key so old timers never leak across accounts
		await AsyncStorage.removeItem(ACTIVE_TIMER_STORAGE_KEY).catch(() => {});
		const scopedKey = getActiveTimerStorageKey(userKey);
		if (!scopedKey) return null;
		const raw = await AsyncStorage.getItem(scopedKey);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as ActiveWerkbonTimer;
		if (parsed && parsed.eventId && typeof parsed.startedAtMs === 'number') {
			return parsed;
		}
	} catch {}
	return null;
}

export async function saveActiveWerkbonTimer(timer: ActiveWerkbonTimer | null, userKey?: string): Promise<void> {
	try {
		const scopedKey = getActiveTimerStorageKey(userKey);
		if (!scopedKey) return;
		if (!timer) {
			await AsyncStorage.removeItem(scopedKey);
		} else {
			await AsyncStorage.setItem(scopedKey, JSON.stringify(timer));
		}
	} catch {}
}

export function getTimerElapsedMs(timerOrStartedAt: ActiveWerkbonTimer | number, nowMs = Date.now()): number {
	if (typeof timerOrStartedAt === 'number') {
		return Math.max(0, nowMs - timerOrStartedAt);
	}
	const base = Math.max(0, Number(timerOrStartedAt.accumulatedMs || 0));
	if (timerOrStartedAt.isPaused) {
		return base;
	}
	return base + Math.max(0, nowMs - timerOrStartedAt.startedAtMs);
}

export function formatElapsedTimer(timerOrStartedAt: ActiveWerkbonTimer | number, nowMs = Date.now()): string {
	const totalSec = Math.max(0, Math.floor(getTimerElapsedMs(timerOrStartedAt, nowMs) / 1000));
	const hrs = Math.floor(totalSec / 3600);
	const mins = Math.floor((totalSec % 3600) / 60);
	const secs = totalSec % 60;
	if (hrs > 0) {
		return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
	}
	return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatElapsedTimerHMS(timerOrStartedAt: ActiveWerkbonTimer | number, nowMs = Date.now()): string {
	const totalSec = Math.max(0, Math.floor(getTimerElapsedMs(timerOrStartedAt, nowMs) / 1000));
	const hrs = Math.floor(totalSec / 3600);
	const mins = Math.floor((totalSec % 3600) / 60);
	const secs = totalSec % 60;
	return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function pauseActiveWerkbonTimer(timer: ActiveWerkbonTimer, nowMs = Date.now()): ActiveWerkbonTimer {
	if (timer.isPaused) return timer;
	const nextAccumulated = Math.max(0, Number(timer.accumulatedMs || 0)) + Math.max(0, nowMs - timer.startedAtMs);
	return {
		...timer,
		accumulatedMs: nextAccumulated,
		isPaused: true,
		pausedAtMs: nowMs,
	};
}

export function resumeActiveWerkbonTimer(timer: ActiveWerkbonTimer, nowMs = Date.now()): ActiveWerkbonTimer {
	if (!timer.isPaused) return timer;
	return {
		...timer,
		startedAtMs: nowMs,
		isPaused: false,
		pausedAtMs: undefined,
	};
}

interface StartWerkbonModalProps {
	visible: boolean;
	activeDay: Date;
	dayEvents: StudioCalendarEvent[];
	queuedTasks: StudioCalendarEvent[];
	dossiers: StudioDossierSummary[];
	teamMembers?: StudioTeamMember[];
	currentUserName?: string;
	drivingByEventId?: Record<string, DrivingTimeEstimate>;
	userId: string;
	domain: string;
	theme: MobileThemePalette;
	excludeEventId?: string;
	onClose: () => void;
	onStartTimer: (timer: ActiveWerkbonTimer, updatedOrCreatedEvent: StudioCalendarEvent) => void;
}

export function StartWerkbonModal({
	visible,
	activeDay,
	dayEvents,
	queuedTasks,
	dossiers,
	teamMembers = [],
	currentUserName = '',
	drivingByEventId,
	userId,
	domain,
	theme,
	excludeEventId,
	onClose,
	onStartTimer,
}: StartWerkbonModalProps) {
	// Sort day events so explicit werkbonnen appear first, followed by other items on that day
	const candidateEvents = useMemo(() => {
		return [...dayEvents]
			.filter((ev) => !excludeEventId || ev.id !== excludeEventId)
			.sort((a, b) => {
				const aWb = a.eventType === 'werkbon' || Boolean(a.werkbon?.isWerkbon);
				const bWb = b.eventType === 'werkbon' || Boolean(b.werkbon?.isWerkbon);
				if (aWb !== bWb) return aWb ? -1 : 1;
				return new Date(a.startAt).getTime() - new Date(b.startAt).getTime();
			});
	}, [dayEvents, excludeEventId]);

	const currentSelfMember = useMemo(() => {
		const uidLower = (userId || '').trim().toLowerCase();
		const unameLower = (currentUserName || '').trim().toLowerCase();
		return (
			teamMembers.find(
				(m) =>
					(uidLower && (m.id.toLowerCase() === uidLower || (m.email && m.email.toLowerCase() === uidLower))) ||
					(unameLower && m.name.toLowerCase() === unameLower) ||
					Boolean(m.isCurrentUser)
			) || teamMembers[0]
		);
	}, [teamMembers, userId, currentUserName]);

	const [showCreateNew, setShowCreateNew] = useState(false);
	const [newSubject, setNewSubject] = useState('');
	const [selectedDossierId, setSelectedDossierId] = useState('');
	const [selectedProjectId, setSelectedProjectId] = useState('');
	const [selectedTechIds, setSelectedTechIds] = useState<string[]>([]);
	const [dossierSearch, setDossierSearch] = useState('');
	const [projectSearch, setProjectSearch] = useState('');
	const [showDossierPicker, setShowDossierPicker] = useState(false);
	const [showProjectPicker, setShowProjectPicker] = useState(false);
	const [dossierRenderLimit, setDossierRenderLimit] = useState(80);
	const [projectRenderLimit, setProjectRenderLimit] = useState(80);
	const [busy, setBusy] = useState(false);
	const [errorMsg, setErrorMsg] = useState<string | null>(null);
	const [currentUserAddress, setCurrentUserAddress] = useState<string>('');

	useEffect(() => {
		if (!visible) return;
		let cancelled = false;
		void getUserCurrentAddress(false).then((addr) => {
			if (!cancelled && addr) setCurrentUserAddress(addr);
		});
		void getUserCurrentAddress(true).then((addr) => {
			if (!cancelled && addr) setCurrentUserAddress(addr);
		});
		return () => {
			cancelled = true;
		};
	}, [visible]);

	useEffect(() => {
		if (visible) {
			setShowCreateNew(candidateEvents.length === 0 && queuedTasks.length === 0);
			setNewSubject('');
			setSelectedDossierId('');
			setSelectedProjectId('');
			setSelectedTechIds(currentSelfMember ? [currentSelfMember.id] : []);
			setDossierSearch('');
			setProjectSearch('');
			setShowDossierPicker(false);
			setShowProjectPicker(false);
			setErrorMsg(null);
		}
	}, [visible, candidateEvents.length, queuedTasks.length, currentSelfMember]);

	const [remoteSearchDossiers, setRemoteSearchDossiers] = useState<StudioDossierSummary[]>([]);

	useEffect(() => {
		const activeQuery = (showDossierPicker ? dossierSearch : showProjectPicker ? projectSearch : '').trim();
		if (!visible || activeQuery.length < 2) {
			if (!visible) setRemoteSearchDossiers([]);
			return;
		}
		let cancelled = false;
		const timer = setTimeout(() => {
			void fetchAllDossiers(undefined, { search: activeQuery, limit: 250 })
				.then((list) => {
					if (!cancelled && Array.isArray(list) && list.length > 0) {
						setRemoteSearchDossiers((prev) => {
							const map = new Map<string, StudioDossierSummary>();
							for (const item of [...prev, ...list]) map.set(item.id, item);
							return Array.from(map.values());
						});
					}
				})
				.catch(() => {});
		}, 240);
		return () => {
			cancelled = true;
			clearTimeout(timer);
		};
	}, [visible, showDossierPicker, showProjectPicker, dossierSearch, projectSearch]);

	const mergedDossiers = useMemo(() => {
		const map = new Map<string, StudioDossierSummary>();
		for (const d of dossiers) map.set(d.id, d);
		for (const d of remoteSearchDossiers) {
			if (!map.has(d.id)) map.set(d.id, d);
		}
		return Array.from(map.values());
	}, [dossiers, remoteSearchDossiers]);

	const realDossiers = useMemo(() => mergedDossiers.filter(isRealDossierSummary), [mergedDossiers]);
	const selectedDossier = useMemo(() => realDossiers.find((d) => d.id === selectedDossierId), [realDossiers, selectedDossierId]);

	const allProjects = useMemo(() => extractSortedCafcaProjects(mergedDossiers), [mergedDossiers]);

	const selectedProject = useMemo(() => allProjects.find((p) => p.id === selectedProjectId), [allProjects, selectedProjectId]);

	useEffect(() => {
		setDossierRenderLimit(80);
	}, [dossierSearch, showDossierPicker]);

	useEffect(() => {
		setProjectRenderLimit(80);
	}, [projectSearch, selectedDossierId, showProjectPicker]);

	const filteredDossiers = useMemo(() => {
		const q = dossierSearch.trim();
		if (!q) return realDossiers;
		return realDossiers
			.map((d, idx) => ({
				d,
				idx,
				score: computeMobileFuzzyScore(q, buildMobileDossierSearchKeywords(d)),
			}))
			.filter((entry) => entry.score > 0)
			.sort((a, b) => b.score - a.score || a.idx - b.idx)
			.map((entry) => entry.d);
	}, [realDossiers, dossierSearch]);

	const filteredProjects = useMemo(() => {
		const selectedDosIdLower = selectedDossier ? selectedDossier.id.toLowerCase() : '';
		const selectedDosCodeUpper = selectedDossier ? String(selectedDossier.dossierCode || '').toUpperCase() : '';
		const pool = selectedDossier
			? allProjects.filter((p) => {
					if (p.dossierId.toLowerCase() !== selectedDosIdLower) return false;
					if (selectedDosCodeUpper && p.dossierCode && p.dossierCode.toUpperCase() !== selectedDosCodeUpper) return false;
					return true;
				})
			: allProjects;
		const q = projectSearch.trim();
		if (!q) return pool;
		return pool
			.map((p, idx) => {
				const parent = realDossiers.find((d) => d.id === p.dossierId);
				return {
					p,
					idx,
					score: computeMobileFuzzyScore(q, buildMobileProjectSearchKeywords(p, parent)),
				};
			})
			.filter((entry) => entry.score > 0)
			.sort((a, b) => b.score - a.score || a.idx - b.idx)
			.map((entry) => entry.p);
	}, [allProjects, realDossiers, selectedDossier, projectSearch]);

	const resolveActiveTechLists = (existingWb?: StudioCalendarEvent['werkbon']) => {
		const activeIds = selectedTechIds.length > 0 ? [...selectedTechIds] : currentSelfMember ? [currentSelfMember.id] : [];
		// Also merge any already-assigned colleagues on an existing werkbon behind the selected list
		for (const eid of existingWb?.technicianIds || []) {
			if (eid && !activeIds.includes(eid)) activeIds.push(eid);
		}
		const members = activeIds.map((id) => teamMembers.find((m) => m.id === id)).filter(Boolean) as StudioTeamMember[];
		return {
			technicianIds: members.length > 0 ? members.map((m) => m.id) : activeIds,
			technicianNames: members.length > 0 ? members.map((m) => m.name) : currentUserName ? [currentUserName] : existingWb?.technicianNames || [],
			technicianEmails: members.length > 0 ? members.map((m) => m.email || '') : existingWb?.technicianEmails || [],
		};
	};

	const handleSelectExistingBon = async (ev: StudioCalendarEvent) => {
		setBusy(true);
		setErrorMsg(null);
		try {
			const now = new Date();
			const nowMs = now.getTime();
			const linked = ev.linkedTargets?.[0];
			const effectiveLoc = getEffectiveEventLocation(ev, dossiers);
			const officeEst = effectiveLoc ? await getOfficeDrivingEstimateToAddress(effectiveLoc) : null;
			const resolvedDistKm = officeEst?.distanceKm || Number(ev.werkbon?.distanceKm || 0) || undefined;
			const techLists = resolveActiveTechLists(ev.werkbon);
			const isExistingWerkbon = ev.eventType === 'werkbon' || Boolean(ev.werkbon?.isWerkbon);

			const nextWerkbon = isExistingWerkbon
				? {
						...(ev.werkbon || {}),
						isWerkbon: true,
						status: 'in_progress',
						distanceKm: resolvedDistKm,
						driverId: techLists.technicianIds[0],
						driverName: techLists.technicianNames[0],
						technicianIds: techLists.technicianIds,
						technicianNames: techLists.technicianNames,
						technicianEmails: techLists.technicianEmails,
						memberSession: {
							userId: currentSelfMember?.id || userId,
							userName: currentUserName || currentSelfMember?.name || '',
							userEmail: currentSelfMember?.email || (userId.includes('@') ? userId : ''),
							travelPhase: 'outbound',
							startedAt: now.toISOString(),
							distanceKm: resolvedDistKm,
							isPaused: false,
							updatedAt: now.toISOString(),
						},
					}
				: undefined;

			// If picked from Wachtrij (isQueued), schedule it onto activeDay at the current time
			const startAtDate = new Date(activeDay);
			startAtDate.setHours(now.getHours(), now.getMinutes(), 0, 0);
			const durMins = ev.estimatedDurationMinutes && ev.estimatedDurationMinutes > 0 ? ev.estimatedDurationMinutes : 60;
			const endAtDate = new Date(startAtDate.getTime() + durMins * 60000);
			const nextStartAt = ev.isQueued ? startAtDate.toISOString() : ev.startAt;
			const nextEndAt = ev.isQueued ? endAtDate.toISOString() : ev.endAt;
			const preservedEventType = isExistingWerkbon ? 'werkbon' : ev.eventType || 'taak';

			let updatedEvent: StudioCalendarEvent = {
				...ev,
				isQueued: false,
				isAllDay: false,
				hasSpecificTime: true,
				startAt: nextStartAt,
				endAt: nextEndAt,
				eventType: preservedEventType,
				...(isExistingWerkbon && nextWerkbon ? { werkbon: nextWerkbon } : {}),
			};

			try {
				const saved = await updateCalendarItem(
					{
						eventId: ev.id,
						graphEventId: ev.graphEventId,
						userId,
						startAt: nextStartAt,
						endAt: nextEndAt,
						isQueued: false,
						isAllDay: false,
						hasSpecificTime: true,
						eventType: preservedEventType,
						isWerkbon: isExistingWerkbon,
						syncToOutlook: false,
						...(isExistingWerkbon && nextWerkbon ? { werkbon: nextWerkbon } : {}),
						eventSnapshot: updatedEvent,
					},
					domain
				);
				if (saved) updatedEvent = { ...saved, isQueued: false };
			} catch {}

			const timer: ActiveWerkbonTimer = {
				eventId: updatedEvent.id,
				graphEventId: updatedEvent.graphEventId,
				subject: updatedEvent.subject,
				isWerkbon: isExistingWerkbon,
				eventType: preservedEventType,
				werkbonCode: isExistingWerkbon ? updatedEvent.werkbon?.code || ev.werkbon?.code : undefined,
				dossierId: linked?.dossierId,
				dossierName: linked ? `${linked.dossierCode} · ${linked.dossierName}` : undefined,
				locationAddress: effectiveLoc || undefined,
				travelPhase: 'outbound',
				outboundTravelMinutes: officeEst?.durationMinutes || undefined,
				startedAtMs: nowMs,
				priorWorkedHours: isExistingWerkbon ? Number(updatedEvent.werkbon?.workedHours || ev.werkbon?.workedHours || 0) : 0,
				priorMaterials: isExistingWerkbon ? updatedEvent.werkbon?.materials || ev.werkbon?.materials || '' : '',
				distanceKm: (isExistingWerkbon ? updatedEvent.werkbon?.distanceKm : undefined) || resolvedDistKm,
				technicianIds: updatedEvent.werkbon?.technicianIds || techLists.technicianIds,
				technicianNames: updatedEvent.werkbon?.technicianNames || techLists.technicianNames,
				technicianEmails: updatedEvent.werkbon?.technicianEmails || techLists.technicianEmails,
			};

			void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
			onStartTimer(timer, updatedEvent);
			onClose();
		} catch (err: any) {
			setErrorMsg(err?.message || 'Kon werkbon niet starten.');
		} finally {
			setBusy(false);
		}
	};

	const handleCreateAndStartNewBon = async () => {
		const cleanTitle = newSubject.trim() || (selectedDossier ? `Werkbon ${selectedDossier.name}` : '');
		if (!cleanTitle) {
			setErrorMsg('Geef een omschrijving in of kies een dossier.');
			return;
		}
		setBusy(true);
		setErrorMsg(null);
		try {
			const now = new Date();
			const startAt = new Date(activeDay);
			startAt.setHours(now.getHours(), now.getMinutes(), 0, 0);
			const endAt = new Date(startAt.getTime() + 60 * 60 * 1000);
			const effectiveAddr = selectedProject?.dossierAddress || selectedDossier?.address || '';
			const officeEst = effectiveAddr ? await getOfficeDrivingEstimateToAddress(effectiveAddr) : null;
			const techLists = resolveActiveTechLists();

			const created = await createCalendarItem(
				{
					userId,
					subject: cleanTitle,
					eventType: 'werkbon',
					location: effectiveAddr,
					startAt: startAt.toISOString(),
					endAt: endAt.toISOString(),
					isAllDay: false,
					hasSpecificTime: true,
					isQueued: false,
					syncToOutlook: false,
					dossierId: selectedDossierId || undefined,
					projectId: selectedProjectId || selectedDossier?.projects?.[0]?.id || undefined,
					isWerkbon: true,
					werkbon: {
						isWerkbon: true,
						status: 'in_progress',
						workedHours: 0,
						distanceKm: officeEst?.distanceKm,
						outboundTravelMinutes: officeEst?.durationMinutes,
						driverId: techLists.technicianIds[0],
						driverName: techLists.technicianNames[0],
						technicianIds: techLists.technicianIds,
						technicianNames: techLists.technicianNames,
						technicianEmails: techLists.technicianEmails,
					},
				},
				domain
			);

			const timer: ActiveWerkbonTimer = {
				eventId: created.id,
				graphEventId: created.graphEventId,
				subject: created.subject || cleanTitle,
				isWerkbon: true,
				eventType: 'werkbon',
				werkbonCode: created.werkbon?.code,
				dossierId: selectedDossier?.id,
				dossierName: selectedDossier ? `${selectedDossier.dossierCode} · ${selectedDossier.name}` : undefined,
				locationAddress: effectiveAddr || undefined,
				travelPhase: 'outbound',
				outboundTravelMinutes: officeEst?.durationMinutes || undefined,
				startedAtMs: Date.now(),
				priorWorkedHours: 0,
				priorMaterials: '',
				distanceKm: created.werkbon?.distanceKm || officeEst?.distanceKm,
				technicianIds: created.werkbon?.technicianIds || techLists.technicianIds,
				technicianNames: created.werkbon?.technicianNames || techLists.technicianNames,
				technicianEmails: created.werkbon?.technicianEmails || techLists.technicianEmails,
			};

			void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
			onStartTimer(timer, created);
			onClose();
		} catch (err: any) {
			setErrorMsg(err?.message || 'Aanmaken van werkbon mislukt.');
		} finally {
			setBusy(false);
		}
	};

	const dayLabel = activeDay.toLocaleDateString('nl-BE', { weekday: 'short', day: 'numeric', month: 'short' });
	const activeTechIdsList = selectedTechIds.length > 0 ? selectedTechIds : currentSelfMember ? [currentSelfMember.id] : [];

	return (
		<Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
			<View style={styles.backdrop}>
				<View style={[styles.sheet, { backgroundColor: theme.foreground, borderColor: theme.border }]}>
					<View style={styles.sheetHeader}>
						<View style={{ flex: 1 }}>
							<Text style={[styles.sheetTitle, { color: theme.text }]}>Werkbon starten</Text>
							<Text style={[styles.sheetSub, { color: theme.textMuted }]}>Kies een bon van {dayLabel} of maak direct een nieuwe bon</Text>
						</View>
						<TouchableOpacity activeOpacity={0.8} onPress={onClose} style={[styles.closeBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
							<X size={16} color={theme.text} strokeWidth={2.2} />
						</TouchableOpacity>
					</View>

					<View style={[styles.currentUserAddrBanner, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
						<MapPin size={13} color={theme.accent} strokeWidth={2.2} />
						<Text style={[styles.currentUserAddrText, { color: theme.text }]} numberOfLines={1}>
							Huidig adres: <Text style={{ color: theme.textMuted, fontWeight: '600' }}>{currentUserAddress || 'Locatie bepalen...'}</Text>
						</Text>
					</View>

					{errorMsg && <Text style={[styles.errorText, { color: theme.accentRed }]}>{errorMsg}</Text>}

					<ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
						{/* Team Selector: 1e persoon = Chauffeur, + Andere mee op de bon zetten */}
						{teamMembers.length > 0 && (
							<View style={[styles.createBox, { backgroundColor: theme.card, borderColor: theme.border, padding: 12, gap: 8 }]}>
								<Text style={[styles.sectionLabel, { color: theme.textMuted }]}>Techniekers op bon (1e persoon = Chauffeur)</Text>
								<View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
									{activeTechIdsList.map((tid, idx) => {
										const m = teamMembers.find((tm) => tm.id === tid);
										const shortName = m ? m.name.replace(/\b(?:crea[\s-]*accent|bvba|bv)\b/gi, '').trim() || m.name : currentUserName || tid;
										const isDriver = idx === 0;
										return (
											<TouchableOpacity
												key={`active-${tid}`}
												activeOpacity={0.8}
												onPress={() => {
													if (!isDriver) {
														void Haptics.selectionAsync().catch(() => {});
														setSelectedTechIds((prev) => prev.filter((id) => id !== tid));
													}
												}}
												style={{
													flexDirection: 'row',
													alignItems: 'center',
													gap: 5,
													paddingHorizontal: 10,
													paddingVertical: 6,
													borderRadius: 9,
													backgroundColor: isDriver ? theme.accent : theme.accentSoft,
													borderWidth: 1,
													borderColor: theme.accent,
												}}
											>
												{isDriver && <Car size={11} color={theme.accentOnPrimary} strokeWidth={2.3} />}
												<Text style={{ fontSize: 11, fontWeight: '800', color: isDriver ? theme.accentOnPrimary : theme.accent }}>
													{isDriver ? `1 · ${shortName} (Chauffeur)` : `${idx + 1} · ${shortName}`}
												</Text>
												{!isDriver && <X size={11} color={theme.accent} strokeWidth={2.4} />}
											</TouchableOpacity>
										);
									})}
								</View>

								{teamMembers.length > activeTechIdsList.length && (
									<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingTop: 2 }}>
										{teamMembers
											.filter((m) => !activeTechIdsList.includes(m.id))
											.map((col) => {
												const shortName = col.name.replace(/\b(?:crea[\s-]*accent|bvba|bv)\b/gi, '').trim() || col.name;
												return (
													<TouchableOpacity
														key={`add-${col.id}`}
														activeOpacity={0.8}
														onPress={() => {
															void Haptics.selectionAsync().catch(() => {});
															setSelectedTechIds((prev) => {
																const base = prev.length > 0 ? prev : currentSelfMember ? [currentSelfMember.id] : [];
																return base.includes(col.id) ? base : [...base, col.id];
															});
														}}
														style={{
															flexDirection: 'row',
															alignItems: 'center',
															gap: 4,
															paddingHorizontal: 9,
															paddingVertical: 5,
															borderRadius: 8,
															backgroundColor: theme.recessed,
															borderWidth: 1,
															borderColor: theme.border,
														}}
													>
														<Plus size={10} color={theme.accent} strokeWidth={2.5} />
														<Text style={{ fontSize: 11, fontWeight: '700', color: theme.text }}>{shortName}</Text>
													</TouchableOpacity>
												);
											})}
									</ScrollView>
								)}
							</View>
						)}

						{/* Existing items on activeDay */}
						{candidateEvents.length > 0 && (
							<View style={styles.sectionBlock}>
								<Text style={[styles.sectionLabel, { color: theme.textMuted }]}>Bonnen op {dayLabel}</Text>
								{candidateEvents.map((ev) => {
									const isWb = ev.eventType === 'werkbon' || Boolean(ev.werkbon?.isWerkbon);
									const linked = ev.linkedTargets?.[0];
									const driving = drivingByEventId?.[ev.id];
									const timeStr = ev.isAllDay
										? 'Hele dag'
										: `${new Date(ev.startAt).toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' })} – ${new Date(ev.endAt).toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' })}`;

									return (
										<TouchableOpacity
											key={ev.id}
											activeOpacity={0.82}
											disabled={busy}
											onPress={() => void handleSelectExistingBon(ev)}
											style={[
												styles.bonOptionCard,
												{
													backgroundColor: theme.card,
													borderColor: isWb ? theme.accentBorder : theme.border,
												},
											]}
										>
											<View style={{ flex: 1, gap: 2 }}>
												<View style={styles.bonMetaRow}>
													<Text style={[styles.bonTimeText, { color: theme.accent }]}>{timeStr}</Text>
													{Boolean(ev.werkbon?.code) && <Text style={[styles.bonCodeText, { color: theme.textMuted }]}>{ev.werkbon?.code}</Text>}
													{driving && (
														<View style={styles.bonDriveInline}>
															<Car size={11} color={theme.accent} strokeWidth={2.2} />
															<Text style={[styles.bonTimeText, { color: theme.accent }]}>{driving.shortLabel}</Text>
														</View>
													)}
												</View>
												<Text style={[styles.bonTitleText, { color: theme.text }]} numberOfLines={1}>
													{ev.subject}
												</Text>
												{linked && (
													<Text style={[styles.bonDossierText, { color: theme.textMuted }]} numberOfLines={1}>
														{linked.dossierCode} · {linked.dossierName}
													</Text>
												)}
											</View>

											<View style={[styles.startPillBtn, { backgroundColor: theme.accent }]}>
												<Play size={12} color={theme.accentOnPrimary} strokeWidth={2.5} />
												<Text style={[styles.startPillText, { color: theme.accentOnPrimary }]}>Start</Text>
											</View>
										</TouchableOpacity>
									);
								})}
							</View>
						)}

						{/* Recommended from Wachtrij (especially when the day's agenda is empty) */}
						{queuedTasks.length > 0 && (
							<View style={styles.sectionBlock}>
								<Text style={[styles.sectionLabel, { color: candidateEvents.length === 0 ? theme.accent : theme.textMuted }]}>
									{candidateEvents.length === 0 ? `Agenda leeg — Aanbevolen uit je Wachtrij (${queuedTasks.length})` : `Uit je Wachtrij (${queuedTasks.length})`}
								</Text>
								{queuedTasks.map((ev) => {
									const linked = ev.linkedTargets?.[0];
									const driving = drivingByEventId?.[ev.id];
									return (
										<TouchableOpacity
											key={ev.id}
											activeOpacity={0.82}
											disabled={busy}
											onPress={() => void handleSelectExistingBon(ev)}
											style={[
												styles.bonOptionCard,
												{
													backgroundColor: theme.card,
													borderColor: candidateEvents.length === 0 ? theme.accentBorder : theme.border,
												},
											]}
										>
											<View style={{ flex: 1, gap: 2 }}>
												<View style={styles.bonMetaRow}>
													<Text style={[styles.bonTimeText, { color: theme.accent }]}>Wachtrij</Text>
													{driving && (
														<View style={styles.bonDriveInline}>
															<Car size={11} color={theme.accent} strokeWidth={2.2} />
															<Text style={[styles.bonTimeText, { color: theme.accent }]}>{driving.shortLabel}</Text>
														</View>
													)}
												</View>
												<Text style={[styles.bonTitleText, { color: theme.text }]} numberOfLines={1}>
													{ev.subject}
												</Text>
												{linked && (
													<Text style={[styles.bonDossierText, { color: theme.textMuted }]} numberOfLines={1}>
														{linked.dossierCode} · {linked.dossierName}
													</Text>
												)}
											</View>

											<View style={[styles.startPillBtn, { backgroundColor: theme.accent }]}>
												<Play size={12} color={theme.accentOnPrimary} strokeWidth={2.5} />
												<Text style={[styles.startPillText, { color: theme.accentOnPrimary }]}>Start</Text>
											</View>
										</TouchableOpacity>
									);
								})}
							</View>
						)}

						{/* Toggle or Form to Create a New Werkbon On the Spot */}
						{!showCreateNew ? (
							<TouchableOpacity activeOpacity={0.85} onPress={() => setShowCreateNew(true)} style={[styles.newBonToggleBtn, { backgroundColor: theme.card, borderColor: theme.border }]}>
								<Plus size={15} color={theme.accent} strokeWidth={2.4} />
								<Text style={[styles.newBonToggleText, { color: theme.accent }]}>Nieuwe werkbon maken & starten</Text>
							</TouchableOpacity>
						) : (
							<View style={[styles.createBox, { backgroundColor: theme.card, borderColor: theme.border }]}>
								<Text style={[styles.sectionLabel, { color: theme.textMuted }]}>Nieuwe Cafca werkbon maken</Text>

								<TouchableOpacity
									activeOpacity={0.8}
									onPress={() => {
										setShowDossierPicker((v) => !v);
										setShowProjectPicker(false);
									}}
									style={[styles.dossierSelectorBtn, { backgroundColor: theme.recessed, borderColor: selectedDossier ? theme.accentBorder : theme.border }]}
								>
									<View style={styles.inlineRow}>
										<Folder size={14} color={selectedDossier ? theme.accent : theme.textMuted} strokeWidth={2.2} />
										<Text style={[styles.dossierSelectorText, { color: selectedDossier ? theme.accent : theme.textMuted }]} numberOfLines={1}>
											{selectedDossier
												? `${selectedDossier.dossierCode} · ${selectedDossier.name}`
												: selectedProject?.isStandaloneProject
													? `Los project (${selectedProject.dossierName})`
													: `Kies een Dossier (${realDossiers.length})...`}
										</Text>
									</View>
									{showDossierPicker ? <ChevronUp size={15} color={theme.textMuted} /> : <ChevronDown size={15} color={theme.textMuted} />}
								</TouchableOpacity>

								{showDossierPicker && (
									<View style={[styles.pickerList, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
										<TextInput
											value={dossierSearch}
											onChangeText={setDossierSearch}
											placeholder={`Zoek in ${realDossiers.length} dossiers of klant...`}
											placeholderTextColor={theme.textMuted}
											style={[styles.input, { backgroundColor: theme.card, color: theme.text, borderColor: theme.border }]}
										/>
										<ScrollView
											nestedScrollEnabled
											style={{ maxHeight: 240 }}
											onScroll={({ nativeEvent }) => {
												const { layoutMeasurement, contentOffset, contentSize } = nativeEvent;
												if (layoutMeasurement.height + contentOffset.y >= contentSize.height - 120 && dossierRenderLimit < filteredDossiers.length) {
													setDossierRenderLimit((prev) => Math.min(filteredDossiers.length, prev + 100));
												}
											}}
											scrollEventThrottle={100}
										>
											{filteredDossiers.slice(0, dossierRenderLimit).map((d) => {
												const active = d.id === selectedDossierId;
												return (
													<TouchableOpacity
														key={d.id}
														activeOpacity={0.8}
														onPress={() => {
															setSelectedDossierId(d.id);
															const dProjs = d.projects || [];
															if (!dProjs.some((p) => p.id === selectedProjectId)) {
																setSelectedProjectId(dProjs.length === 1 ? dProjs[0].id : '');
															}
															if (!newSubject.trim()) {
																setNewSubject(`Werkbon ${d.name}`);
															}
															setShowDossierPicker(false);
														}}
														style={[styles.pickerItem, active && { backgroundColor: theme.accentSoft }]}
													>
														<Text style={[styles.pickerCode, { color: theme.accent }]}>{d.dossierCode}</Text>
														<Text style={[styles.pickerName, { color: theme.text }]} numberOfLines={1}>
															{d.name}
														</Text>
													</TouchableOpacity>
												);
											})}
											{dossierRenderLimit < filteredDossiers.length && (
												<TouchableOpacity
													activeOpacity={0.8}
													onPress={() => setDossierRenderLimit((prev) => Math.min(filteredDossiers.length, prev + 150))}
													style={[styles.pickerItem, { justifyContent: 'center' }]}
												>
													<Text style={[styles.pickerCode, { color: theme.accent }]}>Toon meer dossiers ({filteredDossiers.length - dossierRenderLimit} resterend)</Text>
												</TouchableOpacity>
											)}
										</ScrollView>
									</View>
								)}

								<TouchableOpacity
									activeOpacity={0.8}
									onPress={() => {
										setShowProjectPicker((v) => !v);
										setShowDossierPicker(false);
									}}
									style={[styles.dossierSelectorBtn, { backgroundColor: theme.recessed, borderColor: selectedProject ? theme.accentBorder : theme.border }]}
								>
									<View style={styles.inlineRow}>
										<Folder size={14} color={selectedProject ? theme.accent : theme.textMuted} strokeWidth={2.2} />
										<Text style={[styles.dossierSelectorText, { color: selectedProject ? theme.accent : theme.textMuted }]} numberOfLines={1}>
											{selectedProject
												? `${selectedProject.projectCode || selectedProject.dossierCode} · ${selectedProject.name}`
												: selectedDossier
													? `Kies een Project binnen ${selectedDossier.dossierCode} (${filteredProjects.length})...`
													: `Kies een Project (${allProjects.length})...`}
										</Text>
									</View>
									{showProjectPicker ? <ChevronUp size={15} color={theme.textMuted} /> : <ChevronDown size={15} color={theme.textMuted} />}
								</TouchableOpacity>

								{showProjectPicker && (
									<View style={[styles.pickerList, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
										<TextInput
											value={projectSearch}
											onChangeText={setProjectSearch}
											placeholder={selectedDossier ? `Zoek project binnen ${selectedDossier.dossierCode}...` : `Zoek in ${allProjects.length} projecten...`}
											placeholderTextColor={theme.textMuted}
											style={[styles.input, { backgroundColor: theme.card, color: theme.text, borderColor: theme.border }]}
										/>
										<ScrollView
											nestedScrollEnabled
											style={{ maxHeight: 240 }}
											onScroll={({ nativeEvent }) => {
												const { layoutMeasurement, contentOffset, contentSize } = nativeEvent;
												if (layoutMeasurement.height + contentOffset.y >= contentSize.height - 120 && projectRenderLimit < filteredProjects.length) {
													setProjectRenderLimit((prev) => Math.min(filteredProjects.length, prev + 100));
												}
											}}
											scrollEventThrottle={100}
										>
											{filteredProjects.slice(0, projectRenderLimit).map((p) => {
												const active = p.id === selectedProjectId;
												return (
													<TouchableOpacity
														key={p.id}
														activeOpacity={0.8}
														onPress={() => {
															setSelectedProjectId(p.id);
															if (selectedDossierId !== p.dossierId) {
																setSelectedDossierId(p.dossierId);
															}
															if (!newSubject.trim()) {
																setNewSubject(`Werkbon ${p.name}`);
															}
															setShowProjectPicker(false);
														}}
														style={[styles.pickerItem, active && { backgroundColor: theme.accentSoft }]}
													>
														<Text style={[styles.pickerCode, { color: theme.accent }]}>{p.projectCode || p.dossierCode}</Text>
														<Text style={[styles.pickerName, { color: theme.text }]} numberOfLines={1}>
															{p.name}
															{!selectedDossier && p.dossierCode ? ` (${p.dossierCode})` : ''}
														</Text>
													</TouchableOpacity>
												);
											})}
											{projectRenderLimit < filteredProjects.length && (
												<TouchableOpacity
													activeOpacity={0.8}
													onPress={() => setProjectRenderLimit((prev) => Math.min(filteredProjects.length, prev + 150))}
													style={[styles.pickerItem, { justifyContent: 'center' }]}
												>
													<Text style={[styles.pickerCode, { color: theme.accent }]}>Toon meer projecten ({filteredProjects.length - projectRenderLimit} resterend)</Text>
												</TouchableOpacity>
											)}
										</ScrollView>
									</View>
								)}

								<TextInput
									value={newSubject}
									onChangeText={setNewSubject}
									placeholder="Omschrijving (bijv. Interventie / Uitvoering)"
									placeholderTextColor={theme.textMuted}
									style={[styles.input, { backgroundColor: theme.recessed, color: theme.text, borderColor: theme.border }]}
								/>

								<TouchableOpacity
									activeOpacity={0.85}
									disabled={busy}
									onPress={() => void handleCreateAndStartNewBon()}
									style={[styles.primaryStartBtn, { backgroundColor: theme.accent }]}
								>
									{busy ? (
										<ActivityIndicator size="small" color={theme.accentOnPrimary} />
									) : (
										<>
											<Play size={14} color={theme.accentOnPrimary} strokeWidth={2.5} />
											<Text style={[styles.primaryStartText, { color: theme.accentOnPrimary }]}>Maak bon & Start</Text>
										</>
									)}
								</TouchableOpacity>
							</View>
						)}
					</ScrollView>
				</View>
			</View>
		</Modal>
	);
}

interface PauseWerkbonConfirmModalProps {
	visible: boolean;
	timer: ActiveWerkbonTimer | null;
	theme: MobileThemePalette;
	onClose: () => void;
	onConfirmTogglePause: (updatedTimer: ActiveWerkbonTimer) => void;
}

export function PauseWerkbonConfirmModal({ visible, timer, theme, onClose, onConfirmTogglePause }: PauseWerkbonConfirmModalProps) {
	if (!timer) return null;

	const isCurrentlyPaused = Boolean(timer.isPaused);
	const elapsedStr = formatElapsedTimer(timer);

	const handleConfirm = () => {
		const nextTimer = isCurrentlyPaused ? resumeActiveWerkbonTimer(timer) : pauseActiveWerkbonTimer(timer);
		void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
		onConfirmTogglePause(nextTimer);
		onClose();
	};

	return (
		<Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
			<View style={styles.backdrop}>
				<View style={[styles.sheet, { backgroundColor: theme.foreground, borderColor: theme.border }]}>
					<View style={styles.sheetHeader}>
						<View style={{ flex: 1 }}>
							<Text style={[styles.sheetTitle, { color: theme.text }]}>{isCurrentlyPaused ? 'Werkbon hervatten?' : 'Werkbon pauzeren?'}</Text>
							<Text style={[styles.sheetSub, { color: theme.textMuted }]} numberOfLines={1}>
								{timer.werkbonCode ? `${timer.werkbonCode} · ` : ''}
								{timer.subject} ({elapsedStr})
							</Text>
						</View>
						<TouchableOpacity activeOpacity={0.8} onPress={onClose} style={[styles.closeBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
							<X size={16} color={theme.text} strokeWidth={2.2} />
						</TouchableOpacity>
					</View>

					<View style={[styles.createBox, { backgroundColor: theme.card, borderColor: theme.border }]}>
						<Text style={[styles.confirmDescriptionText, { color: theme.text }]}>
							{isCurrentlyPaused
								? 'Bevestig dat je de timer voor deze werkbon weer wilt hervatten.'
								: 'Bevestig dat je deze werkbon tijdelijk wilt pauzeren. Je reeds gepresteerde tijd blijft bewaard en de melding blijft zichtbaar.'}
						</Text>

						<View style={styles.confirmButtonsRow}>
							<TouchableOpacity activeOpacity={0.85} onPress={onClose} style={[styles.secondaryCancelBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
								<Text style={[styles.secondaryCancelText, { color: theme.text }]}>Annuleren</Text>
							</TouchableOpacity>

							<TouchableOpacity activeOpacity={0.85} onPress={handleConfirm} style={[styles.primaryConfirmBtn, { backgroundColor: theme.accent }]}>
								{isCurrentlyPaused ? <Play size={13} color={theme.accentOnPrimary} strokeWidth={2.5} /> : <Pause size={13} color={theme.accentOnPrimary} strokeWidth={2.5} />}
								<Text style={[styles.primaryStartText, { color: theme.accentOnPrimary }]}>{isCurrentlyPaused ? 'Bevestig & Hervat' : 'Bevestig & Pauzeer'}</Text>
							</TouchableOpacity>
						</View>
					</View>
				</View>
			</View>
		</Modal>
	);
}

interface StopWerkbonModalProps {
	visible: boolean;
	timer: ActiveWerkbonTimer | null;
	existingEvent: StudioCalendarEvent | null;
	dossiers?: StudioDossierSummary[];
	teamMembers?: StudioTeamMember[];
	currentUserName?: string;
	userId: string;
	domain: string;
	theme: MobileThemePalette;
	onClose: () => void;
	onStopped: (updatedEvent: StudioCalendarEvent) => void;
}

export function StopWerkbonModal({ visible, timer, existingEvent, dossiers = [], teamMembers = [], currentUserName = '', userId, domain, theme, onClose, onStopped }: StopWerkbonModalProps) {
	const [hoursInput, setHoursInput] = useState('0.25');
	const [distanceInput, setDistanceInput] = useState('');
	const [selectedTechIds, setSelectedTechIds] = useState<string[]>([]);
	const [materialsInput, setMaterialsInput] = useState('');
	const [checklistItems, setChecklistItems] = useState<AgendaChecklistItem[]>([]);
	const [draftDoneItem, setDraftDoneItem] = useState('');
	const [markCompleted, setMarkCompleted] = useState(false);
	const [busy, setBusy] = useState(false);
	const [currentUserAddress, setCurrentUserAddress] = useState<string>('');

	useEffect(() => {
		if (!visible) return;
		let cancelled = false;
		void getUserCurrentAddress(false).then((addr) => {
			if (!cancelled && addr) setCurrentUserAddress(addr);
		});
		void getUserCurrentAddress(true).then((addr) => {
			if (!cancelled && addr) setCurrentUserAddress(addr);
		});
		return () => {
			cancelled = true;
		};
	}, [visible]);

	const currentSelfMember = useMemo(() => {
		const uidLower = (userId || '').trim().toLowerCase();
		const unameLower = (currentUserName || '').trim().toLowerCase();
		return (
			teamMembers.find(
				(m) =>
					(uidLower && (m.id.toLowerCase() === uidLower || (m.email && m.email.toLowerCase() === uidLower))) ||
					(unameLower && m.name.toLowerCase() === unameLower) ||
					Boolean(m.isCurrentUser)
			) || teamMembers[0]
		);
	}, [teamMembers, userId, currentUserName]);

	useEffect(() => {
		if (visible && timer) {
			const workEndMs = timer.travelPhase === 'return_trip' && timer.returnTripStartedAtMs ? timer.returnTripStartedAtMs : Date.now();
			const elapsedMs = getTimerElapsedMs(timer, workEndMs);
			const elapsedHrs = Math.max(0.25, Math.round((elapsedMs / 3600000) * 4) / 4);
			const totalHrs =
				timer.travelPhase === 'return_trip' && existingEvent?.werkbon?.workedHours && existingEvent.werkbon.workedHours > 0
					? existingEvent.werkbon.workedHours
					: Math.round((timer.priorWorkedHours + elapsedHrs) * 4) / 4;
			const initChecklist = Array.isArray(existingEvent?.checklist) ? existingEvent!.checklist : [];
			setHoursInput(String(totalHrs));
			setMaterialsInput(timer.priorMaterials || existingEvent?.werkbon?.materials || '');
			setChecklistItems(initChecklist);
			setDraftDoneItem('');
			setMarkCompleted(Boolean(existingEvent?.isCompleted) || (initChecklist.length > 0 && initChecklist.every((c) => c.done)));

			const priorDist = Number(timer.distanceKm || existingEvent?.werkbon?.distanceKm || 0);
			setDistanceInput(priorDist > 0 ? String(priorDist) : '');

			// Auto-compute distance from office (Kerkstraat 2, 's-Gravenwezel) to werkbon location if not already known
			if (!(priorDist > 0) && existingEvent) {
				const effLoc = getEffectiveEventLocation(existingEvent, dossiers);
				if (effLoc) {
					void getOfficeDrivingEstimateToAddress(effLoc).then((est) => {
						if (est && est.distanceKm > 0) {
							setDistanceInput((prev) => (prev ? prev : String(est.distanceKm)));
						}
					});
				}
			}

			const rawIds = timer.technicianIds?.length ? timer.technicianIds : existingEvent?.werkbon?.technicianIds || [];
			const rawNames = timer.technicianNames?.length ? timer.technicianNames : existingEvent?.werkbon?.technicianNames || [];
			const resolvedIds: string[] = [];
			const slotCount = Math.max(rawIds.length, rawNames.length);
			for (let i = 0; i < slotCount; i++) {
				const rid = String(rawIds[i] || '').trim();
				const rname = String(rawNames[i] || '')
					.trim()
					.toLowerCase();
				const rfirst = rname.split(/\s+/)[0] || '';
				const matched = teamMembers.find((m) => {
					if (rid && m.id === rid) return true;
					if (rname) {
						const mLow = m.name.toLowerCase();
						const mFirst = mLow.split(/\s+/)[0] || '';
						if (mLow === rname || (rfirst.length >= 3 && mFirst === rfirst)) return true;
					}
					return false;
				});
				const idToUse = matched?.id || rid;
				if (idToUse && !resolvedIds.includes(idToUse)) {
					resolvedIds.push(idToUse);
				}
			}
			if (resolvedIds.length === 0 && currentSelfMember) {
				resolvedIds.push(currentSelfMember.id);
			}
			setSelectedTechIds(resolvedIds);
		}
	}, [visible, timer, existingEvent, dossiers, teamMembers, currentSelfMember]);

	if (!timer) return null;

	const activeTechIdsList = selectedTechIds.length > 0 ? selectedTechIds : currentSelfMember ? [currentSelfMember.id] : [];

	const handleConfirmStop = async () => {
		setBusy(true);
		try {
			const workedHours = Math.max(0, Number(hoursInput.replace(',', '.')) || 0.25);
			const distanceKm = Math.max(0, Number(String(distanceInput || '').replace(',', '.')) || Number(timer.distanceKm || existingEvent?.werkbon?.distanceKm || 0));
			const resolvedMembers = activeTechIdsList.map((id) => teamMembers.find((m) => m.id === id)).filter(Boolean) as StudioTeamMember[];
			const techIds = resolvedMembers.length > 0 ? resolvedMembers.map((m) => m.id) : activeTechIdsList;
			const techNames = resolvedMembers.length > 0 ? resolvedMembers.map((m) => m.name) : timer.technicianNames?.length ? timer.technicianNames : currentUserName ? [currentUserName] : [];
			const techEmails = resolvedMembers.length > 0 ? resolvedMembers.map((m) => m.email || '') : timer.technicianEmails || [];

			const nowIso = new Date().toISOString();
			const startIso = existingEvent?.startAt || new Date(timer.startedAtMs).toISOString();
			const endIso = existingEvent?.endAt || nowIso;

			const actualReturnMins = timer.travelPhase === 'return_trip' && timer.returnTripStartedAtMs ? Math.max(1, Math.round((Date.now() - timer.returnTripStartedAtMs) / 60000)) : undefined;
			const isWb = Boolean(existingEvent ? existingEvent.eventType === 'werkbon' || existingEvent.werkbon?.isWerkbon : (timer.isWerkbon ?? Boolean(timer.werkbonCode)));
			const preservedType = isWb ? 'werkbon' : existingEvent?.eventType || timer.eventType || 'taak';

			const nextWerkbon = isWb
				? {
						...(existingEvent?.werkbon || {}),
						isWerkbon: true,
						code: timer.werkbonCode || existingEvent?.werkbon?.code,
						status: markCompleted ? 'signed' : 'in_progress',
						workedHours,
						distanceKm: distanceKm > 0 ? distanceKm : undefined,
						outboundTravelMinutes: timer.outboundTravelMinutes || existingEvent?.werkbon?.outboundTravelMinutes,
						returnTravelMinutes: actualReturnMins || timer.returnTravelMinutes || existingEvent?.werkbon?.returnTravelMinutes,
						travelPhase: timer.travelPhase || existingEvent?.werkbon?.travelPhase,
						arrivedOnSiteAt: timer.arrivedOnSiteAtMs ? new Date(timer.arrivedOnSiteAtMs).toISOString() : existingEvent?.werkbon?.arrivedOnSiteAt,
						returnTripStartedAt: timer.returnTripStartedAtMs ? new Date(timer.returnTripStartedAtMs).toISOString() : existingEvent?.werkbon?.returnTripStartedAt,
						travelMemo: timer.travelMemo || existingEvent?.werkbon?.travelMemo,
						driverId: techIds[0],
						driverName: techNames[0],
						technicianIds: techIds,
						technicianNames: techNames,
						technicianEmails: techEmails,
						materials: materialsInput.trim(),
						memberSession: {
							userId,
							userName: currentUserName || undefined,
							userEmail: userId.includes('@') ? userId : undefined,
							travelPhase: 'stopped',
							startedAt: startIso,
							arrivedOnSiteAt: timer.arrivedOnSiteAtMs ? new Date(timer.arrivedOnSiteAtMs).toISOString() : undefined,
							returnTripStartedAt: timer.returnTripStartedAtMs ? new Date(timer.returnTripStartedAtMs).toISOString() : undefined,
							stoppedAt: endIso,
							outboundTravelMinutes: timer.outboundTravelMinutes || undefined,
							returnTravelMinutes: actualReturnMins || timer.returnTravelMinutes || undefined,
							distanceKm: distanceKm > 0 ? distanceKm : undefined,
							workedHours,
							isPaused: false,
							updatedAt: endIso,
						},
					}
				: undefined;

			const optimistic: StudioCalendarEvent = {
				...(existingEvent || {
					id: timer.eventId,
					subject: timer.subject,
					startAt: startIso,
					endAt: endIso,
				}),
				eventType: preservedType,
				endAt: endIso,
				isCompleted: markCompleted,
				checklist: checklistItems,
				...(isWb && nextWerkbon ? { werkbon: nextWerkbon } : {}),
			};

			try {
				const saved = await updateCalendarItem(
					{
						eventId: timer.eventId,
						graphEventId: timer.graphEventId,
						userId,
						eventType: preservedType,
						isWerkbon: isWb,
						endAt: endIso,
						isCompleted: markCompleted,
						checklist: checklistItems,
						syncToOutlook: false,
						...(isWb && nextWerkbon ? { werkbon: nextWerkbon } : {}),
						eventSnapshot: optimistic,
					},
					domain
				);
				if (saved) {
					onStopped(saved);
				} else {
					onStopped(optimistic);
				}
			} catch {
				onStopped(optimistic);
			}

			void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
			onClose();
		} finally {
			setBusy(false);
		}
	};

	const elapsedStr = formatElapsedTimer(timer);

	return (
		<Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
			<View style={styles.backdrop}>
				<View style={[styles.sheet, { backgroundColor: theme.foreground, borderColor: theme.border }]}>
					<View style={styles.sheetHeader}>
						<View style={{ flex: 1 }}>
							<Text style={[styles.sheetTitle, { color: theme.text }]}>Werkbon stoppen?</Text>
							<Text style={[styles.sheetSub, { color: theme.textMuted }]} numberOfLines={1}>
								Bevestig het stoppen van {timer.werkbonCode ? `${timer.werkbonCode} · ` : ''}
								{timer.subject} ({elapsedStr})
							</Text>
						</View>
						<TouchableOpacity activeOpacity={0.8} onPress={onClose} style={[styles.closeBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
							<X size={16} color={theme.text} strokeWidth={2.2} />
						</TouchableOpacity>
					</View>

					<View style={[styles.currentUserAddrBanner, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
						<MapPin size={13} color={theme.accent} strokeWidth={2.2} />
						<Text style={[styles.currentUserAddrText, { color: theme.text }]} numberOfLines={1}>
							Huidig adres: <Text style={{ color: theme.textMuted, fontWeight: '600' }}>{currentUserAddress || 'Locatie bepalen...'}</Text>
						</Text>
					</View>

					<ScrollView contentContainerStyle={{ gap: 10 }} showsVerticalScrollIndicator={false}>
						<View style={[styles.createBox, { backgroundColor: theme.card, borderColor: theme.border }]}>
							<View style={{ flexDirection: 'row', gap: 10 }}>
								<View style={{ flex: 1, gap: 6 }}>
									<Text style={[styles.sectionLabel, { color: theme.textMuted }]}>Gepresteerde uren (Cafca)</Text>
									<TextInput
										value={hoursInput}
										onChangeText={setHoursInput}
										keyboardType="numeric"
										placeholder="1.5"
										placeholderTextColor={theme.textMuted}
										style={[styles.input, { backgroundColor: theme.recessed, color: theme.text, borderColor: theme.border }]}
									/>
								</View>

								<View style={{ flex: 1, gap: 6 }}>
									<Text style={[styles.sectionLabel, { color: theme.textMuted }]}>KM (Kantoor → Locatie)</Text>
									<TextInput
										value={distanceInput}
										onChangeText={setDistanceInput}
										keyboardType="numeric"
										placeholder="Auto km"
										placeholderTextColor={theme.textMuted}
										style={[styles.input, { backgroundColor: theme.recessed, color: theme.text, borderColor: theme.border }]}
									/>
								</View>
							</View>

							{teamMembers.length > 0 && (
								<View style={{ gap: 6 }}>
									<Text style={[styles.sectionLabel, { color: theme.textMuted }]}>Techniekers op bon (1e = Chauffeur)</Text>
									<View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
										{activeTechIdsList.map((tid, idx) => {
											const m = teamMembers.find((tm) => tm.id === tid);
											const shortName = m ? m.name.replace(/\b(?:crea[\s-]*accent|bvba|bv)\b/gi, '').trim() || m.name : currentUserName || tid;
											const isDriver = idx === 0;
											return (
												<TouchableOpacity
													key={`stop-active-${tid}`}
													activeOpacity={0.8}
													onPress={() => {
														if (!isDriver) {
															void Haptics.selectionAsync().catch(() => {});
															setSelectedTechIds((prev) => prev.filter((id) => id !== tid));
														}
													}}
													style={{
														flexDirection: 'row',
														alignItems: 'center',
														gap: 5,
														paddingHorizontal: 10,
														paddingVertical: 6,
														borderRadius: 9,
														backgroundColor: isDriver ? theme.accent : theme.accentSoft,
														borderWidth: 1,
														borderColor: theme.accent,
													}}
												>
													{isDriver && <Car size={11} color={theme.accentOnPrimary} strokeWidth={2.3} />}
													<Text style={{ fontSize: 11, fontWeight: '800', color: isDriver ? theme.accentOnPrimary : theme.accent }}>
														{isDriver ? `1 · ${shortName} (Chauffeur)` : `${idx + 1} · ${shortName}`}
													</Text>
													{!isDriver && <X size={11} color={theme.accent} strokeWidth={2.4} />}
												</TouchableOpacity>
											);
										})}
									</View>

									{teamMembers.length > activeTechIdsList.length && (
										<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingTop: 2 }}>
											{teamMembers
												.filter((m) => !activeTechIdsList.includes(m.id))
												.map((col) => {
													const shortName = col.name.replace(/\b(?:crea[\s-]*accent|bvba|bv)\b/gi, '').trim() || col.name;
													return (
														<TouchableOpacity
															key={`stop-add-${col.id}`}
															activeOpacity={0.8}
															onPress={() => {
																void Haptics.selectionAsync().catch(() => {});
																setSelectedTechIds((prev) => {
																	const base = prev.length > 0 ? prev : currentSelfMember ? [currentSelfMember.id] : [];
																	return base.includes(col.id) ? base : [...base, col.id];
																});
															}}
															style={{
																flexDirection: 'row',
																alignItems: 'center',
																gap: 4,
																paddingHorizontal: 9,
																paddingVertical: 5,
																borderRadius: 8,
																backgroundColor: theme.recessed,
																borderWidth: 1,
																borderColor: theme.border,
															}}
														>
															<Plus size={10} color={theme.accent} strokeWidth={2.5} />
															<Text style={{ fontSize: 11, fontWeight: '700', color: theme.text }}>{shortName}</Text>
														</TouchableOpacity>
													);
												})}
										</ScrollView>
									)}
								</View>
							)}

							<Text style={[styles.sectionLabel, { color: theme.textMuted }]}>Gebruikte materialen / notitie (optioneel)</Text>
							<TextInput
								value={materialsInput}
								onChangeText={setMaterialsInput}
								placeholder="Bijv. materialen of korte werfnotitie..."
								placeholderTextColor={theme.textMuted}
								multiline
								style={[styles.input, styles.textArea, { backgroundColor: theme.recessed, color: theme.text, borderColor: theme.border }]}
							/>

							{/* Wat is er vandaag gebeurd / Takenlijst afvinken bij Stoppen */}
							<View style={{ gap: 7 }}>
								<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
									<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
										<ListChecks size={13} color={theme.accent} strokeWidth={2.3} />
										<Text style={[styles.sectionLabel, { color: theme.textMuted }]}>Wat is er vandaag gebeurd? (Afvinken)</Text>
									</View>
									{checklistItems.length > 0 && (
										<Text style={{ fontSize: 10, fontWeight: '800', color: theme.accent }}>
											{checklistItems.filter((c) => c.done).length}/{checklistItems.length}
										</Text>
									)}
								</View>

								<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
									<TextInput
										value={draftDoneItem}
										onChangeText={setDraftDoneItem}
										placeholder="Voeg toe wat vandaag uitgevoerd is..."
										placeholderTextColor={theme.textMuted}
										onSubmitEditing={() => {
											const trimmed = draftDoneItem.trim();
											if (!trimmed) return;
											void Haptics.selectionAsync().catch(() => {});
											setChecklistItems((prev) => {
												const next = [
													...prev,
													{
														id: `chk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
														text: trimmed,
														done: true,
													},
												];
												if (next.length > 0 && next.every((c) => c.done)) {
													setMarkCompleted(true);
												}
												return next;
											});
											setDraftDoneItem('');
										}}
										returnKeyType="done"
										style={[styles.input, { flex: 1, backgroundColor: theme.recessed, color: theme.text, borderColor: theme.border, paddingVertical: 7 }]}
									/>
									<TouchableOpacity
										activeOpacity={0.85}
										disabled={!draftDoneItem.trim()}
										onPress={() => {
											const trimmed = draftDoneItem.trim();
											if (!trimmed) return;
											void Haptics.selectionAsync().catch(() => {});
											setChecklistItems((prev) => {
												const next = [
													...prev,
													{
														id: `chk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
														text: trimmed,
														done: true,
													},
												];
												if (next.length > 0 && next.every((c) => c.done)) {
													setMarkCompleted(true);
												}
												return next;
											});
											setDraftDoneItem('');
										}}
										style={{
											width: 36,
											height: 36,
											borderRadius: 9,
											alignItems: 'center',
											justifyContent: 'center',
											backgroundColor: draftDoneItem.trim() ? theme.accent : theme.recessed,
											borderWidth: 1,
											borderColor: draftDoneItem.trim() ? theme.accent : theme.border,
										}}
									>
										<Plus size={15} color={draftDoneItem.trim() ? theme.accentOnPrimary : theme.textMuted} strokeWidth={2.4} />
									</TouchableOpacity>
								</View>

								{checklistItems.length > 0 && (
									<View style={{ gap: 5 }}>
										{checklistItems.map((item) => (
											<TouchableOpacity
												key={`stop-chk-${item.id}`}
												activeOpacity={0.8}
												onPress={() => {
													void Haptics.selectionAsync().catch(() => {});
													setChecklistItems((prev) => {
														const next = prev.map((c) => (c.id === item.id ? { ...c, done: !c.done } : c));
														if (next.length > 0) {
															setMarkCompleted(next.every((c) => c.done));
														}
														return next;
													});
												}}
												style={{
													flexDirection: 'row',
													alignItems: 'center',
													gap: 9,
													paddingHorizontal: 10,
													paddingVertical: 8,
													borderRadius: 10,
													borderWidth: 1,
													backgroundColor: item.done ? theme.accentSoft : theme.recessed,
													borderColor: item.done ? theme.accentBorder : theme.border,
												}}
											>
												<View
													style={{
														width: 19,
														height: 19,
														borderRadius: 5,
														borderWidth: 1.5,
														alignItems: 'center',
														justifyContent: 'center',
														backgroundColor: item.done ? theme.accent : 'transparent',
														borderColor: item.done ? theme.accent : theme.textMuted,
													}}
												>
													{item.done && <Check size={12} color={theme.accentOnPrimary} strokeWidth={2.8} />}
												</View>
												<Text
													style={{
														flex: 1,
														fontSize: 12,
														fontWeight: '700',
														color: item.done ? theme.text : theme.textMuted,
													}}
												>
													{item.text}
												</Text>
											</TouchableOpacity>
										))}
									</View>
								)}
							</View>

							<TouchableOpacity
								activeOpacity={0.85}
								onPress={() => {
									void Haptics.selectionAsync().catch(() => {});
									setMarkCompleted((v) => !v);
								}}
								style={{
									flexDirection: 'row',
									alignItems: 'center',
									gap: 10,
									padding: 12,
									borderRadius: 11,
									borderWidth: 1.5,
									backgroundColor: markCompleted ? theme.accentSoft : theme.recessed,
									borderColor: markCompleted ? theme.accent : theme.border,
								}}
							>
								<View
									style={{
										width: 22,
										height: 22,
										borderRadius: 6,
										borderWidth: 1.8,
										backgroundColor: markCompleted ? theme.accent : 'transparent',
										borderColor: markCompleted ? theme.accent : theme.textMuted,
										alignItems: 'center',
										justifyContent: 'center',
									}}
								>
									{markCompleted && <Check size={14} color={theme.accentOnPrimary} strokeWidth={2.8} />}
								</View>
								<View style={{ flex: 1 }}>
									<Text style={{ fontSize: 13, fontWeight: '800', color: theme.text }}>Afgewerkt</Text>
								</View>
							</TouchableOpacity>

							<View style={styles.confirmButtonsRow}>
								<TouchableOpacity
									activeOpacity={0.85}
									disabled={busy}
									onPress={onClose}
									style={[styles.secondaryCancelBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}
								>
									<Text style={[styles.secondaryCancelText, { color: theme.text }]}>Annuleren</Text>
								</TouchableOpacity>

								<TouchableOpacity activeOpacity={0.85} disabled={busy} onPress={() => void handleConfirmStop()} style={[styles.primaryConfirmBtn, { backgroundColor: theme.accent }]}>
									{busy ? (
										<ActivityIndicator size="small" color={theme.accentOnPrimary} />
									) : (
										<>
											<Square size={13} color={theme.accentOnPrimary} strokeWidth={2.5} />
											<Text style={[styles.primaryStartText, { color: theme.accentOnPrimary }]}>Bevestig & Stop</Text>
										</>
									)}
								</TouchableOpacity>
							</View>
						</View>
					</ScrollView>
				</View>
			</View>
		</Modal>
	);
}

interface EasyParkBottomSessionBarProps {
	timer: ActiveWerkbonTimer;
	nowMs: number;
	theme: MobileThemePalette;
	onOpenSheet: () => void;
	onRequestPause: () => void;
	onRequestStop: () => void;
}

export function EasyParkBottomSessionBar({ timer, nowMs, theme, onOpenSheet, onRequestPause, onRequestStop }: EasyParkBottomSessionBarProps) {
	const elapsedHms = formatElapsedTimerHMS(timer, nowMs);
	const codeBadge = timer.werkbonCode || 'WERKBON';
	const contextLabel = timer.dossierName ? timer.dossierName.split('·')[0].trim() : '';
	const isPaused = Boolean(timer.isPaused);
	const statusColor = isPaused ? theme.accentOrange : theme.accent;

	const phaseTag = useMemo(() => {
		if (timer.travelPhase === 'return_trip') return 'Terugrit actief';
		if (timer.travelPhase === 'on_site') {
			if (timer.offSiteSinceCandidateMs) {
				const minsOff = Math.min(3, Math.floor(Math.max(0, nowMs - timer.offSiteSinceCandidateMs) / 60000));
				return `Vertrek (${minsOff}/3m)`;
			}
			return 'Op werf';
		}
		if (timer.onSiteSinceCandidateMs) {
			const minsOn = Math.min(3, Math.floor(Math.max(0, nowMs - timer.onSiteSinceCandidateMs) / 60000));
			return `Op locatie (${minsOn}/3m)`;
		}
		return 'Sessie actief';
	}, [timer.travelPhase, timer.onSiteSinceCandidateMs, timer.offSiteSinceCandidateMs, nowMs]);

	return (
		<View pointerEvents="box-none" style={styles.floatingSessionWrap}>
			<TouchableOpacity
				activeOpacity={0.92}
				onPress={() => {
					void Haptics.selectionAsync().catch(() => {});
					onOpenSheet();
				}}
				style={[
					styles.easyParkCard,
					{
						backgroundColor: theme.foreground,
						borderColor: isPaused ? theme.accentOrange : theme.accentBorder,
					},
				]}
			>
				{/* Left: Code Pill + Status + Subject + Timer */}
				<View style={styles.floatingLeftMain}>
					<View style={styles.floatingMetaTopRow}>
						<View style={[styles.easyParkCodeBadge, { backgroundColor: isPaused ? theme.recessed : theme.accentSoft, borderColor: statusColor }]}>
							<View style={[styles.easyParkLiveDot, { backgroundColor: statusColor }]} />
							<Text style={[styles.easyParkCodeBadgeText, { color: statusColor }]}>{codeBadge}</Text>
						</View>
						<Text style={[styles.floatingPhaseText, { color: isPaused ? theme.accentOrange : theme.textMuted }]} numberOfLines={1}>
							{isPaused ? 'Gepauzeerd' : phaseTag}
							{contextLabel ? ` · ${contextLabel}` : ''}
						</Text>
					</View>

					<View style={styles.floatingTitleTimerRow}>
						<Text style={[styles.easyParkBigTimer, { color: theme.text }]}>{elapsedHms}</Text>
						<Text style={[styles.easyParkSubSubject, { color: theme.textMuted }]} numberOfLines={1}>
							{timer.subject}
						</Text>
					</View>
				</View>

				{/* Right: Studio Navigation, Pause & Stop controls */}
				<View style={styles.easyParkQuickActions}>
					{Boolean(timer.locationAddress?.trim()) && (
						<TouchableOpacity
							activeOpacity={0.85}
							onPress={() => {
								void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
								void openDrivingNavigation(timer.locationAddress!.trim());
							}}
							onLongPress={() => {
								void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
								openNavigationAppPicker(timer.locationAddress!.trim());
							}}
							style={[
								styles.easyParkActionPill,
								{
									backgroundColor: theme.card,
									borderColor: theme.border,
								},
							]}
						>
							<Navigation size={13} color={theme.accent} strokeWidth={2.4} />
						</TouchableOpacity>
					)}

					<TouchableOpacity
						activeOpacity={0.85}
						onPress={() => {
							void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
							onRequestPause();
						}}
						style={[
							styles.easyParkActionPill,
							{
								backgroundColor: theme.card,
								borderColor: isPaused ? theme.accentOrange : theme.border,
							},
						]}
					>
						{isPaused ? <Play size={13} color={theme.accent} strokeWidth={2.5} /> : <Pause size={13} color={theme.text} strokeWidth={2.5} />}
					</TouchableOpacity>

					<TouchableOpacity
						activeOpacity={0.85}
						onPress={() => {
							void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
							onRequestStop();
						}}
						style={[
							styles.easyParkActionPill,
							{
								backgroundColor: theme.accent,
								borderColor: theme.accent,
								paddingHorizontal: 13,
							},
						]}
					>
						<Square size={12} color={theme.accentOnPrimary} strokeWidth={2.5} />
						<Text style={[styles.easyParkActionPillText, { color: theme.accentOnPrimary }]}>Stop</Text>
					</TouchableOpacity>
				</View>
			</TouchableOpacity>
		</View>
	);
}

interface ActiveWerkbonSessionModalProps {
	visible: boolean;
	timer: ActiveWerkbonTimer | null;
	existingEvent: StudioCalendarEvent | null;
	nowMs: number;
	theme: MobileThemePalette;
	onClose: () => void;
	onRequestPause: () => void;
	onRequestStop: () => void;
	onOpenChecklist?: () => void;
	onOpenMedia?: () => void;
	onConfirmOnSiteNow?: () => void;
	onStartReturnTripNow?: () => void;
	onSwitchToNextWerkbon?: () => void;
}

export function ActiveWerkbonSessionModal({
	visible,
	timer,
	existingEvent,
	nowMs,
	theme,
	onClose,
	onRequestPause,
	onRequestStop,
	onOpenChecklist,
	onOpenMedia,
	onConfirmOnSiteNow,
	onStartReturnTripNow,
	onSwitchToNextWerkbon,
}: ActiveWerkbonSessionModalProps) {
	const [currentUserAddress, setCurrentUserAddress] = useState<string>('');

	useEffect(() => {
		if (!visible) return;
		let cancelled = false;
		const refreshAddress = () => {
			void getUserCurrentAddress(false).then((addr) => {
				if (!cancelled && addr) setCurrentUserAddress(addr);
			});
			void getUserCurrentAddress(true).then((addr) => {
				if (!cancelled && addr) setCurrentUserAddress(addr);
			});
		};
		refreshAddress();
		const interval = setInterval(refreshAddress, 25000);
		return () => {
			cancelled = true;
			clearInterval(interval);
		};
	}, [visible]);

	// Calculate circular progress ratio (relative to planned appointment duration or 60-minute cycle)
	const plannedDurationSec = useMemo(() => {
		if (existingEvent?.startAt && existingEvent?.endAt) {
			const diffSec = Math.round((new Date(existingEvent.endAt).getTime() - new Date(existingEvent.startAt).getTime()) / 1000);
			if (diffSec >= 900 && diffSec <= 12 * 3600) return diffSec;
		}
		return 3600;
	}, [existingEvent?.startAt, existingEvent?.endAt]);

	const isPaused = Boolean(timer?.isPaused);

	const plannedEndTimeLabel = useMemo(() => {
		if (!timer) return 'Onderweg';
		if (isPaused) return 'Gepauzeerd';
		if (timer.travelPhase === 'return_trip') return 'Terugrit';
		if (timer.travelPhase === 'on_site') return 'Op locatie';
		return 'Onderweg';
	}, [isPaused, timer]);

	if (!timer) return null;

	const ringColor = isPaused ? theme.accentOrange : theme.accent;
	const elapsedMs = getTimerElapsedMs(timer, nowMs);
	const elapsedSec = Math.max(0, Math.floor(elapsedMs / 1000));
	const ringTimerStr = formatElapsedTimer(timer, nowMs);
	const fullTimerStr = formatElapsedTimerHMS(timer, nowMs);
	const codeLabel = timer.werkbonCode || 'WERKBON';

	const progressRatio = Math.min(1, Math.max(0.04, elapsedSec >= plannedDurationSec ? (elapsedSec % 3600 || 3600) / 3600 : elapsedSec / plannedDurationSec));
	const ringSize = 224;
	const strokeWidth = 7;
	const radius = (ringSize - strokeWidth * 2) / 2;
	const circumference = 2 * Math.PI * radius;
	const strokeDashoffset = circumference * (1 - progressRatio);

	const elapsedQuarterHrs = Math.max(0.25, Math.round((elapsedMs / 3600000) * 4) / 4);
	const totalQuarterHrs = Math.round(((timer.priorWorkedHours || 0) + elapsedQuarterHrs) * 4) / 4;
	const startClockLabel = new Date(timer.startedAtMs).toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' });

	return (
		<Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
			<View style={styles.backdrop}>
				<View style={[styles.sessionSheet, { backgroundColor: theme.foreground, borderColor: theme.border }]}>
					{/* Top Header Row: Left Info/Clock circle, Center [WB] Code, Right X close */}
					<View style={styles.sessionTopHeader}>
						<View style={[styles.closeBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
							<Clock size={15} color={theme.text} strokeWidth={2.2} />
						</View>

						<View style={styles.sessionCenterBadgeRow}>
							<View style={[styles.sessionWbSquare, { backgroundColor: ringColor }]}>
								<Text style={[styles.sessionWbSquareText, { color: isPaused ? '#ffffff' : theme.accentOnPrimary }]}>WB</Text>
							</View>
							<Text style={[styles.sessionZoneCodeText, { color: theme.text }]}>{codeLabel}</Text>
						</View>

						<TouchableOpacity activeOpacity={0.8} onPress={onClose} style={[styles.closeBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
							<X size={16} color={theme.text} strokeWidth={2.2} />
						</TouchableOpacity>
					</View>

					{/* Center Circular EasyPark Timer Ring */}
					<View style={styles.ringSectionWrap}>
						<View style={styles.ringContainer}>
							<Svg width={ringSize} height={ringSize} viewBox={`0 0 ${ringSize} ${ringSize}`}>
								<Circle cx={ringSize / 2} cy={ringSize / 2} r={radius} stroke={theme.border} strokeWidth={strokeWidth} fill="none" />
								<Circle
									cx={ringSize / 2}
									cy={ringSize / 2}
									r={radius}
									stroke={ringColor}
									strokeWidth={strokeWidth}
									fill="none"
									strokeDasharray={`${circumference} ${circumference}`}
									strokeDashoffset={strokeDashoffset}
									strokeLinecap="round"
									transform={`rotate(-90 ${ringSize / 2} ${ringSize / 2})`}
								/>
							</Svg>
							<View style={styles.ringCenterOverlay} pointerEvents="none">
								<Text style={[styles.ringTimerDigits, { color: theme.text }]}>{ringTimerStr}</Text>
								<Text style={[styles.ringSubtitleText, { color: isPaused ? theme.accentOrange : theme.textMuted }]}>{plannedEndTimeLabel}</Text>
							</View>
						</View>

						<View style={[styles.currentUserAddrBanner, { backgroundColor: theme.recessed, borderColor: theme.border, marginTop: 6 }]}>
							<MapPin size={13} color={theme.accent} strokeWidth={2.2} />
							<Text style={[styles.currentUserAddrText, { color: theme.text }]} numberOfLines={1}>
								Huidig adres: <Text style={{ color: theme.textMuted, fontWeight: '600' }}>{currentUserAddress || 'Locatie bepalen...'}</Text>
							</Text>
						</View>
					</View>

					{/* Primary Stop & Pause Action Buttons (matching EasyPark full-width CTA below circle) */}
					<View style={styles.sessionButtonsStack}>
						<TouchableOpacity
							activeOpacity={0.88}
							onPress={() => {
								onClose();
								onRequestStop();
							}}
							style={[styles.sessionPrimaryStopBtn, { backgroundColor: theme.accent }]}
						>
							<Text style={[styles.sessionPrimaryStopText, { color: theme.accentOnPrimary }]}>Stop</Text>
						</TouchableOpacity>

						<TouchableOpacity
							activeOpacity={0.85}
							onPress={() => {
								onClose();
								onRequestPause();
							}}
							style={[styles.sessionSecondaryPauseBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}
						>
							{isPaused ? <Play size={14} color={theme.accent} strokeWidth={2.4} /> : <Pause size={14} color={theme.text} strokeWidth={2.4} />}
							<Text style={[styles.sessionSecondaryPauseText, { color: isPaused ? theme.accent : theme.text }]}>{isPaused ? 'Hervat sessie' : 'Pauzeer sessie'}</Text>
						</TouchableOpacity>
					</View>

					{/* EasyPark 3-Row Grouped Details Card */}
					<View style={[styles.sessionDetailsCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
						<View style={styles.sessionDetailRow}>
							<View style={[styles.sessionDetailIconBox, { backgroundColor: theme.accentSoft }]}>
								<Folder size={16} color={theme.accent} strokeWidth={2.2} />
							</View>
							<View style={{ flex: 1 }}>
								<Text style={[styles.sessionDetailTitle, { color: theme.text }]} numberOfLines={1}>
									{timer.subject}
								</Text>
								<Text style={[styles.sessionDetailSub, { color: theme.textMuted }]} numberOfLines={1}>
									{timer.dossierName || 'Losse werkbon in Studio'}
								</Text>
							</View>
						</View>

						<View style={[styles.sessionDetailDivider, { backgroundColor: theme.border }]} />

						{(() => {
							const checklistItems = Array.isArray(existingEvent?.checklist) ? existingEvent!.checklist : [];
							const doneCount = checklistItems.filter((c) => c.done).length;
							const nextOpenItem = checklistItems.find((c) => !c.done);
							const checklistTitle = checklistItems.length > 0 ? `Takenlijst (${doneCount}/${checklistItems.length})` : 'Takenlijst (To-do)';
							const checklistSub =
								checklistItems.length === 0
									? 'Tik om to-do punten te bekijken of toe te voegen'
									: nextOpenItem
										? `Volgende: ${nextOpenItem.text}`
										: `Alle ${checklistItems.length} taken afgewerkt`;

							return (
								<TouchableOpacity
									activeOpacity={0.8}
									disabled={!onOpenChecklist}
									onPress={() => {
										void Haptics.selectionAsync().catch(() => {});
										onClose();
										onOpenChecklist?.();
									}}
									style={styles.sessionDetailRow}
								>
									<View style={[styles.sessionDetailIconBox, { backgroundColor: theme.accentSoft }]}>
										<ListChecks size={16} color={theme.accent} strokeWidth={2.2} />
									</View>
									<View style={{ flex: 1 }}>
										<Text style={[styles.sessionDetailTitle, { color: theme.text }]} numberOfLines={1}>
											{checklistTitle}
										</Text>
										<Text style={[styles.sessionDetailSub, { color: theme.textMuted }]} numberOfLines={1}>
											{checklistSub}
										</Text>
									</View>
									{Boolean(onOpenChecklist) && <ChevronRight size={16} color={theme.textMuted} strokeWidth={2.2} />}
								</TouchableOpacity>
							);
						})()}

						<View style={[styles.sessionDetailDivider, { backgroundColor: theme.border }]} />

						{(() => {
							const atts = Array.isArray(existingEvent?.attachments) ? existingEvent!.attachments : [];
							const photoCount = atts.filter((a) => a.kind !== 'sketch' && !/\.svg(\?|$)/i.test(a.url || '')).length;
							const strokesCount = Array.isArray(existingEvent?.penStrokes) ? existingEvent!.penStrokes.length : 0;
							const hasSketch = strokesCount > 0 || atts.some((a) => a.kind === 'sketch');
							const parts: string[] = [];
							if (photoCount > 0) parts.push(`${photoCount} ${photoCount === 1 ? 'foto' : "foto's"}`);
							if (hasSketch) parts.push('schets');
							const mediaTitle = parts.length > 0 ? `Foto's & Schets (${parts.join(' · ')})` : "Foto's & Schets";
							const mediaSub = parts.length > 0 ? 'Tik om te bekijken of toe te voegen' : 'Tik om foto of schets toe te voegen';

							return (
								<TouchableOpacity
									activeOpacity={0.8}
									disabled={!onOpenMedia}
									onPress={() => {
										void Haptics.selectionAsync().catch(() => {});
										onClose();
										onOpenMedia?.();
									}}
									style={styles.sessionDetailRow}
								>
									<View style={[styles.sessionDetailIconBox, { backgroundColor: theme.accentSoft }]}>
										<Camera size={16} color={theme.accent} strokeWidth={2.2} />
									</View>
									<View style={{ flex: 1 }}>
										<Text style={[styles.sessionDetailTitle, { color: theme.text }]} numberOfLines={1}>
											{mediaTitle}
										</Text>
										<Text style={[styles.sessionDetailSub, { color: theme.textMuted }]} numberOfLines={1}>
											{mediaSub}
										</Text>
									</View>
									{Boolean(onOpenMedia) && <ChevronRight size={16} color={theme.textMuted} strokeWidth={2.2} />}
								</TouchableOpacity>
							);
						})()}

						<View style={[styles.sessionDetailDivider, { backgroundColor: theme.border }]} />

						<View style={styles.sessionDetailRow}>
							<View style={[styles.sessionDetailIconBox, { backgroundColor: theme.accentSoft }]}>
								<Clock size={16} color={theme.accent} strokeWidth={2.2} />
							</View>
							<View style={{ flex: 1 }}>
								<Text style={[styles.sessionDetailTitle, { color: theme.text }]} numberOfLines={1}>
									Gestart om {startClockLabel}
								</Text>
								{(() => {
									if (!existingEvent?.startAt || !existingEvent?.endAt) return null;
									const s = new Date(existingEvent.startAt);
									const e = new Date(existingEvent.endAt);
									if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return null;
									const fmt = (d: Date) => d.toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' });
									return (
										<Text style={[styles.sessionDetailSub, { color: theme.textMuted }]} numberOfLines={1}>
											Voorzien: {fmt(s)} – {fmt(e)}
										</Text>
									);
								})()}
							</View>
						</View>

						<View style={[styles.sessionDetailDivider, { backgroundColor: theme.border }]} />

						<View style={styles.sessionDetailRow}>
							<View style={[styles.sessionDetailIconBox, { backgroundColor: theme.accentSoft }]}>
								<Car size={16} color={theme.accent} strokeWidth={2.2} />
							</View>
							<View style={{ flex: 1, gap: 6 }}>
								<View>
									<Text style={[styles.sessionDetailTitle, { color: theme.text }]} numberOfLines={1}>
										{timer.technicianNames?.length
											? `Chauffeur: ${timer.technicianNames[0]}${timer.technicianNames.length > 1 ? ` + ${timer.technicianNames.slice(1).join(', ')}` : ''}`
											: existingEvent?.werkbon?.technicianNames?.length
												? `Chauffeur: ${existingEvent.werkbon.technicianNames[0]}${existingEvent.werkbon.technicianNames.length > 1 ? ` + ${existingEvent.werkbon.technicianNames.slice(1).join(', ')}` : ''}`
												: codeLabel}
									</Text>
									{(() => {
										const kmVal = Number(timer.distanceKm || existingEvent?.werkbon?.distanceKm || 0);
										const outboundMins = Number(timer.outboundTravelMinutes || existingEvent?.werkbon?.outboundTravelMinutes || 0);
										const returnMins = Number(timer.returnTravelMinutes || existingEvent?.werkbon?.returnTravelMinutes || 0);
										const travelParts: string[] = [];
										if (outboundMins > 0) travelParts.push(`Rijtijd: ${outboundMins} min`);
										else if (timer.travelPhase !== 'on_site' && timer.travelPhase !== 'return_trip') {
											travelParts.push(`Rijtijd: ${Math.max(0, Math.round((nowMs - timer.startedAtMs) / 60000))} min`);
										}
										if (returnMins > 0) travelParts.push(`Terug: ${returnMins} min`);
										travelParts.push(`${kmVal > 0 ? String(kmVal).replace('.', ',') : '0'} km`);
										return (
											<Text style={[styles.sessionDetailSub, { color: theme.textMuted }]} numberOfLines={1}>
												{travelParts.join(' · ')}
											</Text>
										);
									})()}
									{Array.isArray(existingEvent?.werkbon?.memberSessions) && existingEvent!.werkbon!.memberSessions!.length > 0 && (
										<View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
											{existingEvent!.werkbon!.memberSessions!.map((ms) => {
												const firstName = (ms.userName || ms.userEmail?.split('@')[0] || ms.userId || 'Technieker').split(/\s+/)[0];
												const phaseLabel =
													ms.travelPhase === 'on_site'
														? `Op locatie${ms.arrivedOnSiteAt ? ` ${new Date(ms.arrivedOnSiteAt).toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' })}` : ''}`
														: ms.travelPhase === 'return_trip'
															? 'Terugrit'
															: ms.travelPhase === 'stopped'
																? 'Gestopt'
																: 'Onderweg';
												const isOnSite = ms.travelPhase === 'on_site';
												return (
													<View
														key={ms.userId}
														style={{
															paddingHorizontal: 7,
															paddingVertical: 2,
															borderRadius: 6,
															backgroundColor: isOnSite ? theme.accentSoft : theme.recessed,
															borderWidth: 1,
															borderColor: isOnSite ? theme.accentBorder : theme.border,
														}}
													>
														<Text style={{ fontSize: 10, fontWeight: '700', color: isOnSite ? theme.accent : theme.textMuted }}>
															{firstName}: {phaseLabel}
														</Text>
													</View>
												);
											})}
										</View>
									)}
								</View>

								<View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
									{timer.travelPhase !== 'on_site' && timer.travelPhase !== 'return_trip' && onConfirmOnSiteNow && (
										<TouchableOpacity
											activeOpacity={0.85}
											onPress={onConfirmOnSiteNow}
											style={{
												paddingHorizontal: 10,
												paddingVertical: 5,
												borderRadius: 8,
												backgroundColor: theme.accentSoft,
												borderWidth: 1,
												borderColor: theme.accentBorder,
											}}
										>
											<Text style={{ fontSize: 11, fontWeight: '700', color: theme.accent }}>Op locatie</Text>
										</TouchableOpacity>
									)}

									{timer.travelPhase === 'on_site' && onStartReturnTripNow && (
										<TouchableOpacity
											activeOpacity={0.85}
											onPress={onStartReturnTripNow}
											style={{
												paddingHorizontal: 10,
												paddingVertical: 5,
												borderRadius: 8,
												backgroundColor: theme.accentSoft,
												borderWidth: 1,
												borderColor: theme.accentBorder,
											}}
										>
											<Text style={{ fontSize: 11, fontWeight: '700', color: theme.accent }}>Start terugrit</Text>
										</TouchableOpacity>
									)}

									{onSwitchToNextWerkbon && (
										<TouchableOpacity
											activeOpacity={0.85}
											onPress={() => {
												void Haptics.selectionAsync().catch(() => {});
												onClose();
												onSwitchToNextWerkbon();
											}}
											style={{
												paddingHorizontal: 10,
												paddingVertical: 5,
												borderRadius: 8,
												backgroundColor: theme.recessed,
												borderWidth: 1,
												borderColor: theme.border,
											}}
										>
											<Text style={{ fontSize: 11, fontWeight: '700', color: theme.text }}>Volgende locatie</Text>
										</TouchableOpacity>
									)}
								</View>
							</View>
						</View>
					</View>
				</View>
			</View>
		</Modal>
	);
}

interface ActiveSessionChecklistModalProps {
	visible: boolean;
	timer: ActiveWerkbonTimer | null;
	existingEvent: StudioCalendarEvent | null;
	userId: string;
	domain: string;
	theme: MobileThemePalette;
	onClose: () => void;
	onBackToSession: () => void;
	onEventUpdated: (updatedEvent: StudioCalendarEvent) => void;
}

export function ActiveSessionChecklistModal({ visible, timer, existingEvent, userId, domain, theme, onClose, onBackToSession, onEventUpdated }: ActiveSessionChecklistModalProps) {
	const [items, setItems] = useState<AgendaChecklistItem[]>([]);
	const [draftText, setDraftText] = useState('');
	const [saving, setSaving] = useState(false);

	useEffect(() => {
		if (!visible) return;
		setItems(Array.isArray(existingEvent?.checklist) ? existingEvent!.checklist : []);
		setDraftText('');
	}, [visible, existingEvent?.id, existingEvent?.checklist]);

	if (!timer || !existingEvent) return null;

	const persistChecklist = async (nextItems: AgendaChecklistItem[]) => {
		const allTasksDone = nextItems.length > 0 && nextItems.every((c) => c.done);
		const nextCompleted = nextItems.length > 0 ? allTasksDone : Boolean(existingEvent.isCompleted);
		const isWb = existingEvent.eventType === 'werkbon' || Boolean(existingEvent.werkbon?.isWerkbon);
		const nextWb = isWb
			? {
					...(existingEvent.werkbon || {}),
					isWerkbon: true,
					status: nextCompleted ? 'signed' : 'in_progress',
				}
			: existingEvent.werkbon;

		setItems(nextItems);
		onEventUpdated({ ...existingEvent, checklist: nextItems, isCompleted: nextCompleted, ...(nextWb ? { werkbon: nextWb } : {}) });
		setSaving(true);
		try {
			const saved = await updateCalendarItem(
				{
					eventId: existingEvent.id,
					graphEventId: existingEvent.graphEventId,
					userId,
					syncToOutlook: false,
					isCompleted: nextCompleted,
					checklist: nextItems,
					...(isWb && nextWb ? { eventType: 'werkbon', isWerkbon: true, werkbon: nextWb } : {}),
					eventSnapshot: { ...existingEvent, checklist: nextItems, isCompleted: nextCompleted, ...(nextWb ? { werkbon: nextWb } : {}) },
				},
				domain
			);
			if (saved) {
				onEventUpdated({ ...existingEvent, ...saved, checklist: nextItems, isCompleted: nextCompleted });
			}
		} catch {
		} finally {
			setSaving(false);
		}
	};

	const handleToggle = (id: string) => {
		void Haptics.selectionAsync().catch(() => {});
		const next = items.map((c) => (c.id === id ? { ...c, done: !c.done } : c));
		void persistChecklist(next);
	};

	const handleAdd = () => {
		const trimmed = draftText.trim();
		if (!trimmed) return;
		void Haptics.selectionAsync().catch(() => {});
		const next: AgendaChecklistItem[] = [
			...items,
			{
				id: `chk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
				text: trimmed,
				done: false,
			},
		];
		setDraftText('');
		void persistChecklist(next);
	};

	const handleDelete = (id: string) => {
		void Haptics.selectionAsync().catch(() => {});
		const next = items.filter((c) => c.id !== id);
		void persistChecklist(next);
	};

	const doneCount = items.filter((c) => c.done).length;

	return (
		<Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
			<View style={styles.backdrop}>
				<View style={[styles.sheet, { backgroundColor: theme.foreground, borderColor: theme.border }]}>
					<View style={styles.sheetHeader}>
						<View style={{ flex: 1 }}>
							<View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
								<ListChecks size={17} color={theme.accent} strokeWidth={2.3} />
								<Text style={[styles.sheetTitle, { color: theme.text }]}>Takenlijst</Text>
								{items.length > 0 && (
									<View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, backgroundColor: theme.accentSoft, borderWidth: 1, borderColor: theme.accentBorder }}>
										<Text style={{ fontSize: 11, fontWeight: '800', color: theme.accent }}>
											{doneCount}/{items.length}
										</Text>
									</View>
								)}
							</View>
							<Text style={[styles.sheetSub, { color: theme.textMuted }]} numberOfLines={1}>
								{timer.werkbonCode ? `${timer.werkbonCode} · ` : ''}
								{timer.subject}
							</Text>
						</View>
						<TouchableOpacity activeOpacity={0.8} onPress={onClose} style={[styles.closeBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
							<X size={16} color={theme.text} strokeWidth={2.2} />
						</TouchableOpacity>
					</View>

					<View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
						<TextInput
							value={draftText}
							onChangeText={setDraftText}
							placeholder="Nieuw to-do punt toevoegen..."
							placeholderTextColor={theme.textMuted}
							onSubmitEditing={handleAdd}
							returnKeyType="done"
							style={[styles.input, { flex: 1, backgroundColor: theme.recessed, color: theme.text, borderColor: theme.border }]}
						/>
						<TouchableOpacity
							activeOpacity={0.85}
							disabled={!draftText.trim()}
							onPress={handleAdd}
							style={{
								width: 40,
								height: 40,
								borderRadius: 10,
								alignItems: 'center',
								justifyContent: 'center',
								backgroundColor: draftText.trim() ? theme.accent : theme.recessed,
								borderWidth: 1,
								borderColor: draftText.trim() ? theme.accent : theme.border,
							}}
						>
							<Plus size={17} color={draftText.trim() ? theme.accentOnPrimary : theme.textMuted} strokeWidth={2.4} />
						</TouchableOpacity>
					</View>

					<ScrollView contentContainerStyle={{ gap: 8, paddingBottom: 8 }} style={{ maxHeight: 340 }} showsVerticalScrollIndicator={false}>
						{items.length === 0 ? (
							<View style={[styles.createBox, { backgroundColor: theme.card, borderColor: theme.border, alignItems: 'center', paddingVertical: 20 }]}>
								<Text style={{ fontSize: 12, color: theme.textMuted, textAlign: 'center' }}>Nog geen to-do punten voor deze sessie. Voeg er hierboven direct één toe.</Text>
							</View>
						) : (
							items.map((item) => (
								<View
									key={item.id}
									style={{
										flexDirection: 'row',
										alignItems: 'center',
										justifyContent: 'space-between',
										gap: 10,
										paddingHorizontal: 12,
										paddingVertical: 11,
										borderRadius: 12,
										borderWidth: 1,
										backgroundColor: theme.card,
										borderColor: item.done ? theme.accentBorder : theme.border,
									}}
								>
									<TouchableOpacity activeOpacity={0.8} onPress={() => handleToggle(item.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
										<View
											style={{
												width: 22,
												height: 22,
												borderRadius: 6,
												borderWidth: 1.6,
												alignItems: 'center',
												justifyContent: 'center',
												backgroundColor: item.done ? theme.accent : 'transparent',
												borderColor: item.done ? theme.accent : theme.border,
											}}
										>
											{item.done && <Check size={13} color={theme.accentOnPrimary} strokeWidth={2.8} />}
										</View>
										<Text
											style={{
												flex: 1,
												fontSize: 13,
												fontWeight: '700',
												color: item.done ? theme.textMuted : theme.text,
												textDecorationLine: item.done ? 'line-through' : 'none',
											}}
										>
											{item.text}
										</Text>
									</TouchableOpacity>
									<TouchableOpacity activeOpacity={0.75} onPress={() => handleDelete(item.id)} style={{ padding: 4 }}>
										<Trash2 size={15} color={theme.textMuted} strokeWidth={2.1} />
									</TouchableOpacity>
								</View>
							))
						)}
					</ScrollView>

					<View style={styles.confirmButtonsRow}>
						<TouchableOpacity
							activeOpacity={0.85}
							onPress={() => {
								onClose();
								onBackToSession();
							}}
							style={[styles.secondaryCancelBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}
						>
							<Text style={[styles.secondaryCancelText, { color: theme.text }]}>Terug naar sessie</Text>
						</TouchableOpacity>
						<TouchableOpacity activeOpacity={0.85} onPress={onClose} style={[styles.primaryConfirmBtn, { backgroundColor: theme.accent }]}>
							<Text style={[styles.primaryStartText, { color: theme.accentOnPrimary }]}>{saving ? 'Opslaan...' : 'Klaar'}</Text>
						</TouchableOpacity>
					</View>
				</View>
			</View>
		</Modal>
	);
}

interface ActiveSessionMediaModalProps {
	visible: boolean;
	timer: ActiveWerkbonTimer | null;
	existingEvent: StudioCalendarEvent | null;
	userId: string;
	userName?: string;
	domain: string;
	theme: MobileThemePalette;
	onClose: () => void;
	onBackToSession: () => void;
	onEventUpdated: (updatedEvent: StudioCalendarEvent) => void;
}

export function ActiveSessionMediaModal({ visible, timer, existingEvent, userId, userName, domain, theme, onClose, onBackToSession, onEventUpdated }: ActiveSessionMediaModalProps) {
	const [attachments, setAttachments] = useState<CalendarAttachmentItem[]>([]);
	const [penStrokes, setPenStrokes] = useState<CalendarPenStroke[]>([]);
	const [uploadingPhoto, setUploadingPhoto] = useState(false);
	const [savingSketch, setSavingSketch] = useState(false);
	const [showPenCanvas, setShowPenCanvas] = useState(false);
	const [previewPhotoUrl, setPreviewPhotoUrl] = useState<string | null>(null);
	const [errorMsg, setErrorMsg] = useState<string | null>(null);

	useEffect(() => {
		if (!visible) return;
		setAttachments(Array.isArray(existingEvent?.attachments) ? existingEvent!.attachments : []);
		setPenStrokes(Array.isArray(existingEvent?.penStrokes) ? existingEvent!.penStrokes : []);
		setErrorMsg(null);
	}, [visible, existingEvent?.id, existingEvent?.attachments, existingEvent?.penStrokes]);

	if (!timer) return null;

	const targetEvent: StudioCalendarEvent = existingEvent || {
		id: timer.eventId,
		graphEventId: timer.graphEventId,
		subject: timer.subject || 'Werkbon',
		location: timer.locationAddress,
		startAt: new Date(timer.startedAtMs).toISOString(),
		endAt: new Date(timer.startedAtMs + 3600000).toISOString(),
		eventType: 'werkbon',
		checklist: [],
		attachments: [],
		penStrokes: [],
	};

	const persistMedia = async (nextAttachments: CalendarAttachmentItem[], nextStrokes: CalendarPenStroke[]) => {
		const isWb = targetEvent.eventType === 'werkbon' || Boolean(targetEvent.werkbon?.isWerkbon);
		setAttachments(nextAttachments);
		setPenStrokes(nextStrokes);
		onEventUpdated({ ...targetEvent, attachments: nextAttachments, penStrokes: nextStrokes });

		const saved = await updateCalendarItem(
			{
				eventId: targetEvent.id,
				graphEventId: targetEvent.graphEventId,
				userId,
				syncToOutlook: false,
				attachments: nextAttachments,
				penStrokes: nextStrokes,
				...(isWb && targetEvent.werkbon ? { eventType: 'werkbon', isWerkbon: true, werkbon: targetEvent.werkbon } : {}),
				eventSnapshot: { ...targetEvent, attachments: nextAttachments, penStrokes: nextStrokes },
			},
			domain
		);
		if (saved) {
			onEventUpdated({ ...targetEvent, ...saved, attachments: nextAttachments, penStrokes: nextStrokes });
		}
	};

	const handlePickPhoto = async (source: 'camera' | 'library') => {
		if (uploadingPhoto) return;
		setErrorMsg(null);
		try {
			const perm = source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
			if (!perm.granted) {
				setErrorMsg(source === 'camera' ? 'Geef cameratoegang om een werffoto te maken.' : 'Geef toegang tot je fotobibliotheek.');
				return;
			}
			const res =
				source === 'camera'
					? await ImagePicker.launchCameraAsync({ base64: true, quality: 0.65 })
					: await ImagePicker.launchImageLibraryAsync({ base64: true, quality: 0.65, mediaTypes: ['images'] });
			if (res.canceled || !res.assets?.[0]?.base64) return;

			const asset = res.assets[0];
			const linkedTarget = targetEvent.linkedTargets?.[0];
			const resolvedDossierId = linkedTarget?.dossierId || timer.dossierId;
			const resolvedProjectId = linkedTarget?.projectId || undefined;
			setUploadingPhoto(true);
			const uploaded = await uploadCalendarAttachment(
				{
					base64: asset.base64!,
					name: asset.fileName || `werf-${Date.now()}.jpg`,
					mimeType: asset.mimeType || 'image/jpeg',
					kind: 'photo',
					dossierId: resolvedDossierId || undefined,
					projectId: resolvedProjectId,
				},
				domain
			);
			await persistMedia([...attachments, uploaded], penStrokes);
			void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
		} catch (err: any) {
			setErrorMsg(err?.message || 'Foto toevoegen mislukt.');
		} finally {
			setUploadingPhoto(false);
		}
	};

	const handleSaveSketch = async (nextStrokes: CalendarPenStroke[], bgImage?: any) => {
		setSavingSketch(true);
		setErrorMsg(null);
		try {
			let nextAttachments = attachments.filter((a) => a.kind !== 'sketch');
			if (nextStrokes.length > 0 || bgImage) {
				const svgBase64 = buildSketchSvgBase64(nextStrokes, theme.mode === 'dark' ? '#18181b' : '#ffffff', bgImage);
				if (svgBase64) {
					const linkedTarget = targetEvent.linkedTargets?.[0];
					const dossierId = linkedTarget?.dossierId || timer.dossierId;
					const uploadedSketch = await uploadCalendarAttachment(
						{
							base64: svgBase64,
							name: `schets-${Date.now()}.svg`,
							mimeType: 'image/svg+xml',
							kind: 'sketch',
							dossierId: dossierId || undefined,
							projectId: linkedTarget?.projectId || undefined,
						},
						domain
					);
					nextAttachments = [...nextAttachments, uploadedSketch];
					if (dossierId) {
						void attachSketchToDossierTimeline(
							{
								dossierId,
								projectId: linkedTarget?.projectId,
								title: targetEvent.subject || timer.subject || 'Werfschets',
								attachment: uploadedSketch,
								actorName: userName,
							},
							domain
						);
					}
				}
			}
			await persistMedia(nextAttachments, nextStrokes);
			setShowPenCanvas(false);
		} catch (err: any) {
			setErrorMsg(err?.message || 'Schets opslaan mislukt.');
		} finally {
			setSavingSketch(false);
		}
	};

	const photoAttachments = attachments.filter((att) => att.kind !== 'sketch' && !/\.svg(\?|$)/i.test(att.url || '') && !String(att.mimeType || '').includes('svg'));

	return (
		<Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
			<View style={styles.backdrop}>
				<View style={[styles.sheet, { backgroundColor: theme.foreground, borderColor: theme.border }]}>
					<View style={styles.sheetHeader}>
						<View style={{ flex: 1 }}>
							<View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
								<Camera size={17} color={theme.accent} strokeWidth={2.2} />
								<Text style={[styles.sheetTitle, { color: theme.text }]}>Foto&apos;s & Schets</Text>
							</View>
							<Text style={[styles.sheetSub, { color: theme.textMuted }]} numberOfLines={1}>
								{timer.werkbonCode ? `${timer.werkbonCode} · ` : ''}
								{targetEvent.subject || timer.subject}
							</Text>
						</View>
						<TouchableOpacity activeOpacity={0.8} onPress={onClose} style={[styles.closeBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
							<X size={16} color={theme.text} strokeWidth={2.2} />
						</TouchableOpacity>
					</View>

					{/* Quick Actions: Camera, Galerij, Schetsen */}
					<View style={{ flexDirection: 'row', gap: 8 }}>
						<TouchableOpacity
							activeOpacity={0.8}
							disabled={uploadingPhoto}
							onPress={() => void handlePickPhoto('camera')}
							style={[styles.secondaryCancelBtn, { flex: 1, height: 36, paddingVertical: 0, backgroundColor: theme.card, borderColor: theme.border, flexDirection: 'row', gap: 6 }]}
						>
							<Camera size={14} color={theme.accent} strokeWidth={2.2} />
							<Text style={[styles.secondaryCancelText, { color: theme.text }]}>Camera</Text>
						</TouchableOpacity>
						<TouchableOpacity
							activeOpacity={0.8}
							disabled={uploadingPhoto}
							onPress={() => void handlePickPhoto('library')}
							style={[styles.secondaryCancelBtn, { flex: 1, height: 36, paddingVertical: 0, backgroundColor: theme.card, borderColor: theme.border, flexDirection: 'row', gap: 6 }]}
						>
							<ImageIcon size={14} color={theme.accent} strokeWidth={2.2} />
							<Text style={[styles.secondaryCancelText, { color: theme.text }]}>Galerij</Text>
						</TouchableOpacity>
						<TouchableOpacity
							activeOpacity={0.8}
							onPress={() => {
								void Haptics.selectionAsync().catch(() => {});
								setShowPenCanvas(true);
							}}
							style={[
								styles.secondaryCancelBtn,
								{ flex: 1, height: 36, paddingVertical: 0, backgroundColor: theme.accentSoft, borderColor: theme.accentBorder, flexDirection: 'row', gap: 6 },
							]}
						>
							<PenTool size={14} color={theme.accent} strokeWidth={2.2} />
							<Text style={[styles.secondaryCancelText, { color: theme.accent }]}>{penStrokes.length > 0 ? 'Schets' : 'Schetsen'}</Text>
						</TouchableOpacity>
					</View>

					{uploadingPhoto && (
						<View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
							<ActivityIndicator size="small" color={theme.accent} />
							<Text style={{ fontSize: 12, color: theme.textMuted }}>Foto verwerken...</Text>
						</View>
					)}

					{errorMsg && <Text style={{ fontSize: 12, fontWeight: '700', color: theme.accentRed }}>{errorMsg}</Text>}

					<ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 8 }} style={{ maxHeight: 340 }} showsVerticalScrollIndicator={false}>
						{penStrokes.length > 0 && (
							<View style={{ gap: 6 }}>
								<Text style={{ fontSize: 10, fontWeight: '700', letterSpacing: 0.7, color: theme.textMuted }}>SCHETS ({penStrokes.length})</Text>
								<PenNotesPreview strokes={penStrokes} theme={theme} height={120} onPress={() => setShowPenCanvas(true)} />
							</View>
						)}

						{photoAttachments.length > 0 && (
							<View style={{ gap: 6 }}>
								<Text style={{ fontSize: 10, fontWeight: '700', letterSpacing: 0.7, color: theme.textMuted }}>FOTO&apos;S ({photoAttachments.length})</Text>
								<View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
									{photoAttachments.map((att) => (
										<View key={att.id} style={{ position: 'relative' }}>
											<TouchableOpacity
												activeOpacity={0.85}
												onPress={() => setPreviewPhotoUrl(att.url)}
												style={{
													width: 78,
													height: 78,
													borderRadius: 10,
													overflow: 'hidden',
													borderWidth: 1,
													borderColor: theme.border,
													backgroundColor: theme.card,
												}}
											>
												<Image source={{ uri: att.url }} style={{ width: 78, height: 78 }} resizeMode="cover" />
											</TouchableOpacity>
											<TouchableOpacity
												activeOpacity={0.8}
												onPress={() =>
													void persistMedia(
														attachments.filter((a) => a.id !== att.id),
														penStrokes
													)
												}
												style={{
													position: 'absolute',
													top: -5,
													right: -5,
													width: 20,
													height: 20,
													borderRadius: 10,
													backgroundColor: theme.background,
													borderWidth: 1,
													borderColor: theme.border,
													alignItems: 'center',
													justifyContent: 'center',
												}}
											>
												<X size={11} color={theme.text} strokeWidth={2.4} />
											</TouchableOpacity>
										</View>
									))}
								</View>
							</View>
						)}

						{photoAttachments.length === 0 && penStrokes.length === 0 && (
							<View style={[styles.createBox, { backgroundColor: theme.card, borderColor: theme.border, alignItems: 'center', paddingVertical: 20 }]}>
								<Text style={{ fontSize: 12, color: theme.textMuted, textAlign: 'center' }}>Nog geen foto&apos;s of schets voor deze sessie.</Text>
							</View>
						)}
					</ScrollView>

					<View style={styles.confirmButtonsRow}>
						<TouchableOpacity
							activeOpacity={0.85}
							onPress={() => {
								onClose();
								onBackToSession();
							}}
							style={[styles.secondaryCancelBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}
						>
							<Text style={[styles.secondaryCancelText, { color: theme.text }]}>Terug naar sessie</Text>
						</TouchableOpacity>
						<TouchableOpacity activeOpacity={0.85} onPress={onClose} style={[styles.primaryConfirmBtn, { backgroundColor: theme.accent }]}>
							<Text style={[styles.primaryStartText, { color: theme.accentOnPrimary }]}>Klaar</Text>
						</TouchableOpacity>
					</View>
				</View>
			</View>

			<PenNotesModal visible={showPenCanvas} initialStrokes={penStrokes} theme={theme} saving={savingSketch} onDiscard={() => setShowPenCanvas(false)} onSave={handleSaveSketch} />

			<Modal visible={Boolean(previewPhotoUrl)} transparent animationType="fade" onRequestClose={() => setPreviewPhotoUrl(null)}>
				<View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center', alignItems: 'center', padding: 16 }}>
					<TouchableOpacity
						activeOpacity={0.8}
						onPress={() => setPreviewPhotoUrl(null)}
						style={{
							position: 'absolute',
							top: 44,
							right: 20,
							width: 38,
							height: 38,
							borderRadius: 19,
							backgroundColor: 'rgba(255,255,255,0.16)',
							alignItems: 'center',
							justifyContent: 'center',
						}}
					>
						<X size={20} color="#ffffff" strokeWidth={2.4} />
					</TouchableOpacity>
					{previewPhotoUrl && <Image source={{ uri: previewPhotoUrl }} style={{ width: '100%', height: '80%' }} resizeMode="contain" />}
				</View>
			</Modal>
		</Modal>
	);
}

const styles = StyleSheet.create({
	backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
	sheet: { maxHeight: '85%', borderTopLeftRadius: 22, borderTopRightRadius: 22, borderWidth: 1, padding: 18, gap: 12 },
	sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
	sheetTitle: { fontSize: 17, fontWeight: '800' },
	sheetSub: { fontSize: 12, marginTop: 1 },
	currentUserAddrBanner: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 7,
		paddingHorizontal: 11,
		paddingVertical: 7,
		borderRadius: 10,
		borderWidth: 1,
	},
	currentUserAddrText: {
		flex: 1,
		fontSize: 11,
		fontWeight: '800',
	},
	closeBtn: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
	errorText: { fontSize: 12, fontWeight: '600' },
	scrollContent: { gap: 12, paddingBottom: 16 },
	sectionBlock: { gap: 8 },
	sectionLabel: { fontSize: 11, fontWeight: '700' },
	bonOptionCard: { flexDirection: 'row', alignItems: 'center', borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, gap: 10 },
	bonMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
	bonDriveInline: { flexDirection: 'row', alignItems: 'center', gap: 4 },
	bonTimeText: { fontSize: 11, fontWeight: '800' },
	bonCodeText: { fontSize: 11, fontWeight: '600' },
	bonTitleText: { fontSize: 13, fontWeight: '700' },
	bonDossierText: { fontSize: 11 },
	startPillBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 10 },
	startPillText: { fontSize: 12, fontWeight: '800' },
	newBonToggleBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 12, borderWidth: 1, paddingVertical: 11 },
	newBonToggleText: { fontSize: 12, fontWeight: '800' },
	createBox: { borderRadius: 14, borderWidth: 1, padding: 14, gap: 10 },
	input: { borderRadius: 10, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 9, fontSize: 13 },
	textArea: { minHeight: 56 },
	dossierSelectorBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: 10, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, gap: 8 },
	inlineRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
	dossierSelectorText: { fontSize: 12, fontWeight: '700', flex: 1 },
	pickerList: { borderRadius: 10, borderWidth: 1, padding: 8, gap: 4, maxHeight: 190 },
	pickerItem: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 7, paddingHorizontal: 8, borderRadius: 8 },
	pickerCode: { fontSize: 11, fontWeight: '800' },
	pickerName: { flex: 1, fontSize: 12, fontWeight: '600' },
	primaryStartBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 11, paddingVertical: 12, marginTop: 2 },
	primaryStartText: { fontSize: 13, fontWeight: '800' },
	statusRow: { flexDirection: 'row', gap: 8 },
	statusBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingVertical: 9, borderRadius: 10, borderWidth: 1 },
	statusBtnText: { fontSize: 12, fontWeight: '700' },
	confirmDescriptionText: { fontSize: 13, lineHeight: 19, fontWeight: '600' },
	confirmButtonsRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
	secondaryCancelBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: 11, borderWidth: 1, paddingVertical: 11 },
	secondaryCancelText: { fontSize: 13, fontWeight: '700' },
	primaryConfirmBtn: { flex: 1.35, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 11, paddingVertical: 11 },
	floatingSessionWrap: {
		position: 'absolute',
		left: 12,
		right: 12,
		bottom: 12,
		zIndex: 40,
	},
	easyParkCard: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		borderRadius: 16,
		borderWidth: 1,
		paddingHorizontal: 14,
		paddingVertical: 11,
		gap: 10,
		elevation: 6,
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 3 },
		shadowOpacity: 0.2,
		shadowRadius: 6,
	},
	floatingLeftMain: {
		flex: 1,
		gap: 3,
	},
	floatingMetaTopRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 7,
	},
	floatingPhaseText: {
		fontSize: 11,
		fontWeight: '700',
		flex: 1,
	},
	floatingTitleTimerRow: {
		flexDirection: 'row',
		alignItems: 'baseline',
		gap: 8,
	},
	easyParkLiveDot: {
		width: 6,
		height: 6,
		borderRadius: 3,
	},
	easyParkCodeBadge: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 5,
		paddingHorizontal: 7,
		paddingVertical: 2.5,
		borderRadius: 6,
		borderWidth: 1,
	},
	easyParkCodeBadgeText: {
		fontSize: 10,
		fontWeight: '800',
	},
	easyParkBigTimer: {
		fontSize: 21,
		fontWeight: '800',
		letterSpacing: -0.4,
	},
	easyParkSubSubject: {
		fontSize: 12,
		fontWeight: '700',
		flex: 1,
	},
	easyParkQuickActions: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	easyParkActionPill: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 5,
		paddingHorizontal: 10,
		height: 36,
		borderRadius: 10,
		borderWidth: 1,
	},
	easyParkActionPillText: {
		fontSize: 12,
		fontWeight: '800',
	},
	sessionSheet: {
		borderTopLeftRadius: 26,
		borderTopRightRadius: 26,
		borderWidth: 1,
		paddingHorizontal: 20,
		paddingTop: 18,
		paddingBottom: 24,
		gap: 18,
	},
	sessionTopHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	sessionCenterBadgeRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	sessionWbSquare: {
		paddingHorizontal: 7,
		height: 24,
		borderRadius: 6,
		alignItems: 'center',
		justifyContent: 'center',
	},
	sessionWbSquareText: {
		fontSize: 11,
		fontWeight: '900',
	},
	sessionZoneCodeText: {
		fontSize: 16,
		fontWeight: '800',
	},
	ringSectionWrap: {
		alignItems: 'center',
		justifyContent: 'center',
		paddingVertical: 4,
	},
	ringContainer: {
		width: 224,
		height: 224,
		alignItems: 'center',
		justifyContent: 'center',
	},
	ringCenterOverlay: {
		position: 'absolute',
		left: 0,
		right: 0,
		top: 0,
		bottom: 0,
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 24,
	},
	ringTimerDigits: {
		fontSize: 42,
		fontWeight: '800',
		letterSpacing: -1,
	},
	ringSubtitleText: {
		fontSize: 12,
		fontWeight: '600',
		marginTop: 4,
		textAlign: 'center',
	},
	sessionButtonsStack: {
		gap: 8,
	},
	sessionPrimaryStopBtn: {
		borderRadius: 12,
		height: 46,
		alignItems: 'center',
		justifyContent: 'center',
	},
	sessionPrimaryStopText: {
		fontSize: 15,
		fontWeight: '800',
	},
	sessionSecondaryPauseBtn: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 6,
		borderRadius: 12,
		borderWidth: 1,
		height: 42,
	},
	sessionSecondaryPauseText: {
		fontSize: 13,
		fontWeight: '800',
	},
	sessionDetailsCard: {
		borderRadius: 14,
		borderWidth: 1,
		overflow: 'hidden',
	},
	sessionDetailRow: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 14,
		paddingVertical: 12,
		gap: 12,
	},
	sessionDetailIconBox: {
		width: 34,
		height: 34,
		borderRadius: 10,
		alignItems: 'center',
		justifyContent: 'center',
	},
	sessionDetailTitle: {
		fontSize: 13,
		fontWeight: '800',
	},
	sessionDetailSub: {
		fontSize: 11,
		fontWeight: '500',
		marginTop: 1,
	},
	sessionDetailDivider: {
		height: 1,
		marginLeft: 60,
	},
});
