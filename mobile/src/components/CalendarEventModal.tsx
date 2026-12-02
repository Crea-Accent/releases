/** @format */

import * as Haptics from 'expo-haptics';
import { Calendar, Car, Check, ChevronDown, ChevronUp, Clock, ExternalLink, Folder, ListChecks, MapPin, Plus, Trash2, X } from '../icons';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import {
	type AgendaChecklistItem,
	computeFuzzySearchScore,
	createCalendarItem,
	deleteCalendarItem,
	extractSortedCafcaProjects,
	isRealDossierSummary,
	type StudioCalendarEvent,
	type StudioCalendarEventType,
	type StudioDossierSummary,
	type StudioTeamMember,
	updateCalendarItem,
} from '../api';
import { type DrivingTimeEstimate, getDrivingEstimateToAddress, getOfficeDrivingEstimateToAddress, getUserCurrentCoords, openDrivingNavigation } from '../location';
import { type MobileThemePalette } from '../theme';
import { addMinutesToHHMM, CalendarDatePicker, ClockTimePicker, formatDutchDateDisplay, hhmmToMinutes } from './DateTimeClockPicker';

interface CalendarEventModalProps {
	visible: boolean;
	mode: 'view' | 'create';
	event: StudioCalendarEvent | null;
	dossiers: StudioDossierSummary[];
	teamMembers?: StudioTeamMember[];
	currentUserName?: string;
	defaultDossierId?: string;
	defaultProjectId?: string;
	defaultType?: 'afspraak' | 'werkbon' | 'call' | 'taak';
	defaultIsQueued?: boolean;
	defaultDateStr?: string;
	userId: string;
	domain: string;
	theme: MobileThemePalette;
	onClose: () => void;
	onSaved: (event: StudioCalendarEvent) => void;
	onDeleted?: (eventId: string) => void;
	onOpenDossier?: (dossierId: string) => void;
}

const EVENT_TYPES: Array<{ id: StudioCalendarEventType; label: string; targetLabel: string }> = [
	{ id: 'plaatsbezoek', label: 'Plaatsbezoek', targetLabel: 'Outlook' },
	{ id: 'bespreking', label: 'Bespreking', targetLabel: 'Outlook' },
	{ id: 'keuring', label: 'AREI Keuring', targetLabel: 'Outlook' },
	{ id: 'uitvoering', label: 'Uitvoering', targetLabel: 'Outlook' },
	{ id: 'oplevering', label: 'Oplevering', targetLabel: 'Outlook' },
	{ id: 'taak', label: 'Taak / To-Do', targetLabel: 'Keuze' },
	{ id: 'call', label: 'Call', targetLabel: 'Outlook' },
	{ id: 'algemeen', label: 'Algemeen', targetLabel: 'Outlook' },
];

function normalizeModalEventType(raw?: string): StudioCalendarEventType {
	const cleaned = String(raw || '')
		.trim()
		.toLowerCase();
	if (cleaned === 'werkbon') return 'uitvoering';
	if (cleaned === 'afspraak') return 'plaatsbezoek';
	if (EVENT_TYPES.some((t) => t.id === cleaned)) return cleaned as StudioCalendarEventType;
	return 'plaatsbezoek';
}

export function CalendarEventModal({
	visible,
	mode,
	event,
	dossiers,
	teamMembers = [],
	currentUserName = '',
	defaultDossierId,
	defaultProjectId,
	defaultType = 'afspraak',
	defaultIsQueued = false,
	defaultDateStr,
	userId,
	domain,
	theme,
	onClose,
	onSaved,
	onDeleted,
	onOpenDossier,
}: CalendarEventModalProps) {
	const [subject, setSubject] = useState('');
	const [eventType, setEventType] = useState<StudioCalendarEventType>(normalizeModalEventType(defaultType));
	const [isWerkbon, setIsWerkbon] = useState<boolean>(defaultType === 'werkbon');
	const [isQueued, setIsQueued] = useState<boolean>(defaultIsQueued);
	const [hasSpecificTime, setHasSpecificTime] = useState<boolean>(true);
	const [taskSyncToOutlook, setTaskSyncToOutlook] = useState<boolean>(false);
	const [location, setLocation] = useState('');
	const [bodyText, setBodyText] = useState('');
	const [checklist, setChecklist] = useState<AgendaChecklistItem[]>([]);
	const [draftChecklistText, setDraftChecklistText] = useState('');
	const [dateStr, setDateStr] = useState('');
	const [startTimeStr, setStartTimeStr] = useState('08:30');
	const [endTimeStr, setEndTimeStr] = useState('10:00');
	const [selectedDossierId, setSelectedDossierId] = useState<string>('');
	const [selectedProjectId, setSelectedProjectId] = useState<string>('');
	const [dossierSearch, setDossierSearch] = useState('');
	const [projectSearch, setProjectSearch] = useState('');
	const [showDossierPicker, setShowDossierPicker] = useState(false);
	const [showProjectPicker, setShowProjectPicker] = useState(false);
	const [dossierRenderLimit, setDossierRenderLimit] = useState(80);
	const [projectRenderLimit, setProjectRenderLimit] = useState(80);
	const [hasDeadline, setHasDeadline] = useState<boolean>(false);
	const [deadlineDateStr, setDeadlineDateStr] = useState<string>('');
	const [activeDateTimePicker, setActiveDateTimePicker] = useState<'none' | 'date' | 'start' | 'end' | 'deadline'>('none');

	// Werkbon fields
	const [wbCode, setWbCode] = useState('');
	const [wbStatus, setWbStatus] = useState('Ingepland');
	const [wbHours, setWbHours] = useState('1.5');
	const [wbHoursManuallyEdited, setWbHoursManuallyEdited] = useState(false);
	const [wbDistanceKm, setWbDistanceKm] = useState('');
	const [wbDistanceManuallyEdited, setWbDistanceManuallyEdited] = useState(false);
	const [selectedTechIds, setSelectedTechIds] = useState<string[]>([]);
	const [wbMaterials, setWbMaterials] = useState('');
	const [wbNotes, setWbNotes] = useState('');
	const [isCompleted, setIsCompleted] = useState<boolean>(false);

	const [saving, setSaving] = useState(false);
	const [deleting, setDeleting] = useState(false);
	const [errorMsg, setErrorMsg] = useState<string | null>(null);
	const [drivingEstimate, setDrivingEstimate] = useState<DrivingTimeEstimate | null>(null);
	const [officeEstimate, setOfficeEstimate] = useState<DrivingTimeEstimate | null>(null);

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
		let cancelled = false;
		const cleanLoc = location.trim();
		if (!visible || cleanLoc.length < 3) {
			setDrivingEstimate(null);
			setOfficeEstimate(null);
			return;
		}
		const timer = setTimeout(async () => {
			try {
				const [origin, officeEst] = await Promise.all([getUserCurrentCoords(), getOfficeDrivingEstimateToAddress(cleanLoc)]);
				if (cancelled) return;
				setOfficeEstimate(officeEst);
				if (officeEst && !wbDistanceManuallyEdited) {
					setWbDistanceKm(String(officeEst.distanceKm));
				}
				const est = await getDrivingEstimateToAddress(origin, cleanLoc);
				if (!cancelled) {
					setDrivingEstimate(est);
				}
			} catch {
				if (!cancelled) {
					setDrivingEstimate(null);
					setOfficeEstimate(null);
				}
			}
		}, 260);

		return () => {
			cancelled = true;
			clearTimeout(timer);
		};
	}, [visible, location, wbDistanceManuallyEdited]);

	useEffect(() => {
		setErrorMsg(null);
		setShowDossierPicker(false);
		setShowProjectPicker(false);
		setActiveDateTimePicker('none');
		setDossierSearch('');
		setProjectSearch('');
		if (mode === 'view' && event) {
			setSubject(event.subject || '');
			const rawType = (event.eventType || 'plaatsbezoek').toLowerCase();
			const eventIsWb = rawType === 'werkbon' || Boolean(event.werkbon?.isWerkbon);
			setIsWerkbon(eventIsWb);
			setEventType(normalizeModalEventType(rawType));
			const firstLink = event.linkedTargets?.[0];
			const initDossierId = firstLink?.dossierId || defaultDossierId || '';
			const matchedDossier = initDossierId ? dossiers.find((d) => d.id === initDossierId) : undefined;
			setSelectedDossierId(initDossierId);
			setSelectedProjectId(firstLink?.projectId || defaultProjectId || '');
			setLocation(event.location || matchedDossier?.address || '');
			setBodyText(event.bodyText || event.bodyPreview || '');
			setChecklist(Array.isArray(event.checklist) ? event.checklist : []);
			setDraftChecklistText('');

			const start = new Date(event.startAt || Date.now());
			const end = new Date(event.endAt || start.getTime() + 3600000);
			const rawSpecTime = event.hasSpecificTime !== undefined ? Boolean(event.hasSpecificTime) : !Boolean(event.isAllDay);
			setHasSpecificTime(rawSpecTime);
			setDateStr(start.toISOString().slice(0, 10));
			setStartTimeStr(`${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`);
			setEndTimeStr(`${String(end.getHours()).padStart(2, '0')}:${String(end.getMinutes()).padStart(2, '0')}`);
			setHasDeadline(Boolean(event.deadlineAt));
			setDeadlineDateStr(event.deadlineAt ? new Date(event.deadlineAt).toISOString().slice(0, 10) : start.toISOString().slice(0, 10));

			setIsQueued(Boolean(event.isQueued));
			setTaskSyncToOutlook(Boolean(event.graphEventId && !String(event.graphEventId).startsWith('local:')));

			setWbCode(event.werkbon?.code || '');
			setWbStatus(event.werkbon?.status || 'Ingepland');
			const spanHours = Math.max(0.25, Math.round(((end.getTime() - start.getTime()) / 3600000) * 100) / 100);
			const existingWorked = Number(event.werkbon?.workedHours || 0);
			setWbHours(String(existingWorked > 0 ? existingWorked : spanHours));
			setWbHoursManuallyEdited(existingWorked > 0);
			const existingDist = Number(event.werkbon?.distanceKm || 0);
			setWbDistanceKm(existingDist > 0 ? String(existingDist) : '');
			setWbDistanceManuallyEdited(existingDist > 0);

			// Resolve existing technicians in order (1st person = Chauffeur)
			const resolvedIds: string[] = [];
			const rawIds = event.werkbon?.technicianIds || [];
			const rawNames = event.werkbon?.technicianNames || [];
			const rawEmails = event.werkbon?.technicianEmails || [];
			const count = Math.max(rawIds.length, rawNames.length, rawEmails.length);
			for (let i = 0; i < count; i++) {
				const rid = String(rawIds[i] || '').trim();
				const rname = String(rawNames[i] || '')
					.trim()
					.toLowerCase();
				const remail = String(rawEmails[i] || '')
					.trim()
					.toLowerCase();
				const rfirst = rname.split(/\s+/)[0] || '';
				const matched = teamMembers.find((m) => {
					if (rid && m.id === rid) return true;
					if (remail && m.email && m.email.toLowerCase() === remail) return true;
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
			setWbMaterials(event.werkbon?.materials || '');
			setWbNotes(event.werkbon?.notes || '');
			setIsCompleted(Boolean(event.isCompleted));
		} else {
			const now = new Date();
			const initDossierId = defaultDossierId || '';
			const matchedDossier = initDossierId ? dossiers.find((d) => d.id === initDossierId) : undefined;
			setSubject('');
			setIsWerkbon(defaultType === 'werkbon');
			setEventType(normalizeModalEventType(defaultType));
			setIsQueued(Boolean(defaultIsQueued));
			setHasSpecificTime(true);
			setTaskSyncToOutlook(false);
			setSelectedDossierId(initDossierId);
			setSelectedProjectId(defaultProjectId || matchedDossier?.projects?.[0]?.id || '');
			setLocation(matchedDossier?.address || '');
			setBodyText('');
			setChecklist([]);
			setDraftChecklistText('');
			setDateStr(defaultDateStr || now.toISOString().slice(0, 10));
			setStartTimeStr('08:30');
			setEndTimeStr('10:00');
			setHasDeadline(false);
			setDeadlineDateStr(defaultDateStr || now.toISOString().slice(0, 10));
			setWbCode('');
			setWbStatus('Ingepland');
			setWbHours('1.5');
			setWbHoursManuallyEdited(false);
			setWbDistanceKm('');
			setWbDistanceManuallyEdited(false);
			setSelectedTechIds(currentSelfMember ? [currentSelfMember.id] : []);
			setWbMaterials('');
			setWbNotes('');
			setIsCompleted(false);
		}
	}, [visible, mode, event, dossiers, defaultDossierId, defaultProjectId, defaultType, defaultIsQueued, defaultDateStr, currentSelfMember, teamMembers]);

	useEffect(() => {
		if (!visible || wbHoursManuallyEdited) return;
		const sMins = hhmmToMinutes(startTimeStr);
		const eMins = hhmmToMinutes(endTimeStr);
		if (eMins > sMins) {
			const computedHours = Math.max(0.25, Math.round(((eMins - sMins) / 60) * 100) / 100);
			setWbHours(String(computedHours));
		}
	}, [visible, startTimeStr, endTimeStr, wbHoursManuallyEdited]);

	const realDossiers = useMemo(() => dossiers.filter(isRealDossierSummary), [dossiers]);
	const selectedDossier = useMemo(() => realDossiers.find((d) => d.id === selectedDossierId), [realDossiers, selectedDossierId]);

	const allProjects = useMemo(() => extractSortedCafcaProjects(dossiers), [dossiers]);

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
				score: computeFuzzySearchScore(q, `${d.dossierCode} ${d.name} ${d.clientName || ''} ${d.address || ''}`),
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
			.map((p, idx) => ({
				p,
				idx,
				score: computeFuzzySearchScore(q, `${p.projectCode || ''} ${p.subdossierLabel || ''} ${p.name} ${p.dossierCode} ${p.dossierName} ${p.dossierAddress || ''}`),
			}))
			.filter((entry) => entry.score > 0)
			.sort((a, b) => b.score - a.score || a.idx - b.idx)
			.map((entry) => entry.p);
	}, [allProjects, selectedDossier, projectSearch]);

	const buildStartEndIso = (effHasSpecificTime: boolean) => {
		const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim()) ? dateStr.trim() : new Date().toISOString().slice(0, 10);
		if (!effHasSpecificTime) {
			const startAt = new Date(`${cleanDate}T00:00:00`);
			const endAt = new Date(`${cleanDate}T23:59:59`);
			return { startAt: startAt.toISOString(), endAt: endAt.toISOString() };
		}
		const cleanStart = /^\d{1,2}:\d{2}$/.test(startTimeStr.trim()) ? startTimeStr.trim().padStart(5, '0') : '08:30';
		const cleanEnd = /^\d{1,2}:\d{2}$/.test(endTimeStr.trim()) ? endTimeStr.trim().padStart(5, '0') : '10:00';
		const startAt = new Date(`${cleanDate}T${cleanStart}:00`);
		const endAt = new Date(`${cleanDate}T${cleanEnd}:00`);
		if (isNaN(startAt.getTime())) {
			const now = new Date();
			return { startAt: now.toISOString(), endAt: new Date(now.getTime() + 3600000).toISOString() };
		}
		if (isNaN(endAt.getTime()) || endAt <= startAt) {
			return { startAt: startAt.toISOString(), endAt: new Date(startAt.getTime() + 3600000).toISOString() };
		}
		return { startAt: startAt.toISOString(), endAt: endAt.toISOString() };
	};

	const handleAddChecklistItem = () => {
		const trimmed = draftChecklistText.trim();
		if (!trimmed) return;
		void Haptics.selectionAsync().catch(() => {});
		setChecklist((prev) => [
			...prev,
			{
				id: `chk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
				text: trimmed,
				done: false,
			},
		]);
		setDraftChecklistText('');
	};

	const handleSave = async (overrideQueued?: boolean) => {
		if (!subject.trim()) {
			setErrorMsg('Voer een onderwerp of titel in.');
			return;
		}
		const targetQueued = typeof overrideQueued === 'boolean' ? overrideQueued : isQueued;
		setSaving(true);
		setErrorMsg(null);

		try {
			const effHasSpecificTime = !targetQueued && hasSpecificTime;
			const { startAt, endAt } = buildStartEndIso(effHasSpecificTime);
			const finalEventType = eventType;
			const shouldSyncToOutlook = isWerkbon ? false : eventType === 'taak' ? taskSyncToOutlook : true;
			const activeTechIds = selectedTechIds.length > 0 ? selectedTechIds : currentSelfMember ? [currentSelfMember.id] : [];
			const resolvedTechMembers = activeTechIds.map((tid) => teamMembers.find((m) => m.id === tid)).filter(Boolean) as StudioTeamMember[];
			const parsedDistKm = Math.max(0, Number(String(wbDistanceKm || '').replace(',', '.')) || officeEstimate?.distanceKm || 0);
			const spanHours = Math.max(0.25, Math.round(((new Date(endAt).getTime() - new Date(startAt).getTime()) / 3600000) * 100) / 100);
			const parsedWorkedHours = Math.max(0.25, Number(String(wbHours || '').replace(',', '.')) || spanHours);

			const werkbonPayload = isWerkbon
				? {
						...(event?.werkbon || {}),
						isWerkbon: true,
						code: wbCode.trim() || undefined,
						status: isCompleted ? 'signed' : event?.werkbon?.status === 'signed' ? 'in_progress' : event?.werkbon?.status || 'open',
						workedHours: parsedWorkedHours,
						estimatedHours: Math.max(parsedWorkedHours, Number(event?.werkbon?.estimatedHours || parsedWorkedHours)),
						distanceKm: parsedDistKm > 0 ? parsedDistKm : undefined,
						driverId: resolvedTechMembers[0]?.id || activeTechIds[0],
						driverName: resolvedTechMembers[0]?.name || currentUserName || undefined,
						technicianIds: resolvedTechMembers.length > 0 ? resolvedTechMembers.map((m) => m.id) : activeTechIds,
						technicianNames: resolvedTechMembers.length > 0 ? resolvedTechMembers.map((m) => m.name) : currentUserName ? [currentUserName] : [],
						technicianEmails: resolvedTechMembers.length > 0 ? resolvedTechMembers.map((m) => m.email || '') : [],
						materials: event?.werkbon?.materials || '',
					}
				: undefined;

			const targetsPayload = selectedDossierId ? [{ dossierId: selectedDossierId, projectId: selectedProjectId || undefined }] : [];
			const cleanDeadlineYmd = /^\d{4}-\d{2}-\d{2}$/.test(deadlineDateStr.trim()) ? deadlineDateStr.trim() : dateStr.trim() || new Date().toISOString().slice(0, 10);
			const deadlineAt = hasDeadline ? new Date(`${cleanDeadlineYmd}T23:59:59`).toISOString() : null;

			let saved: StudioCalendarEvent;
			if (mode === 'view' && event?.id) {
				saved = await updateCalendarItem(
					{
						eventId: event.id,
						graphEventId: event.graphEventId,
						userId,
						subject: subject.trim(),
						eventType: finalEventType,
						location: location.trim(),
						bodyText: bodyText.trim(),
						startAt,
						endAt,
						deadlineAt,
						isQueued: targetQueued,
						isCompleted,
						syncToOutlook: shouldSyncToOutlook,
						hasSpecificTime: effHasSpecificTime,
						isAllDay: !effHasSpecificTime,
						ownerId: activeTechIds[0] || currentSelfMember?.id,
						technicianIds: activeTechIds,
						checklist,
						isWerkbon,
						werkbon: werkbonPayload,
						targets: targetsPayload,
						eventSnapshot: { ...event, isQueued: targetQueued, isCompleted, deadlineAt, checklist },
					},
					domain
				);
			} else {
				saved = await createCalendarItem(
					{
						userId,
						subject: subject.trim(),
						eventType: finalEventType,
						location: location.trim(),
						bodyText: bodyText.trim(),
						startAt,
						endAt,
						deadlineAt,
						isQueued: targetQueued,
						syncToOutlook: shouldSyncToOutlook,
						hasSpecificTime: effHasSpecificTime,
						isAllDay: !effHasSpecificTime,
						ownerId: activeTechIds[0] || currentSelfMember?.id,
						technicianIds: activeTechIds,
						checklist,
						dossierId: selectedDossierId || undefined,
						projectId: selectedProjectId || undefined,
						targets: targetsPayload,
						isWerkbon,
						werkbon: werkbonPayload,
					},
					domain
				);
			}

			void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
			onSaved({ ...saved, isQueued: targetQueued, checklist });
			onClose();
		} catch (err: any) {
			setErrorMsg(err?.message || 'Opslaan mislukt.');
		} finally {
			setSaving(false);
		}
	};

	const handleDelete = async () => {
		if (!event?.id) return;
		setDeleting(true);
		setErrorMsg(null);
		try {
			await deleteCalendarItem(event.id, event.graphEventId, userId, domain);
			void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
			onDeleted?.(event.id);
			onClose();
		} catch (err: any) {
			setErrorMsg(err?.message || 'Verwijderen mislukt.');
		} finally {
			setDeleting(false);
		}
	};

	const handleOpenMaps = () => {
		const loc = location.trim();
		if (!loc) return;
		const encoded = encodeURIComponent(loc);
		const url = Platform.OS === 'ios' ? `http://maps.apple.com/?q=${encoded}` : `https://www.google.com/maps/search/?api=1&query=${encoded}`;
		void Linking.openURL(url).catch(() => {});
	};

	return (
		<Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
			<View style={styles.backdrop}>
				<View style={[styles.sheet, { backgroundColor: theme.background, borderColor: theme.border }]}>
					{/* Sheet Header (mirrors Desktop AgendaEventModal inline title + sync badge) */}
					<View style={[styles.header, { backgroundColor: theme.foreground, borderBottomColor: theme.border, gap: 10 }]}>
						<View style={{ flex: 1, gap: 4 }}>
							<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
								<Text style={[styles.overline, { color: theme.accent }]}>{mode === 'create' ? 'NIEUW AGENDA-ITEM' : 'BEWERK AGENDA-ITEM'}</Text>
								<View
									style={{
										paddingHorizontal: 7,
										paddingVertical: 2,
										borderRadius: 6,
										backgroundColor: isWerkbon ? theme.accentSoft : theme.recessed,
										borderWidth: 1,
										borderColor: isWerkbon ? theme.accentBorder : theme.border,
									}}
								>
									<Text style={{ fontSize: 10, fontWeight: '700', color: isWerkbon ? theme.accent : theme.textMuted }}>
										{isWerkbon ? (wbCode ? `Werkbon ${wbCode}` : 'Planning + Werkbon') : eventType === 'taak' && !taskSyncToOutlook ? 'Enkel voor mezelf' : 'Outlook-agenda'}
									</Text>
								</View>
							</View>
							<TextInput
								value={subject}
								onChangeText={setSubject}
								placeholder={
									eventType === 'call' ? 'bv. Bellen met Philippe Boone' : eventType === 'taak' ? 'bv. Afwerking belangrijk dossier' : 'bv. Verdeelbord aansluiten & Duotecno testen'
								}
								placeholderTextColor={theme.textMuted}
								style={{
									fontSize: 16,
									fontWeight: '700',
									color: theme.text,
									paddingHorizontal: 10,
									paddingVertical: 7,
									borderRadius: 10,
									backgroundColor: theme.recessed,
									borderWidth: 1,
									borderColor: theme.border,
								}}
							/>
						</View>
						<TouchableOpacity activeOpacity={0.8} onPress={onClose} style={[styles.closeBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
							<X size={16} color={theme.text} strokeWidth={2.2} />
						</TouchableOpacity>
					</View>

					<ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
						{errorMsg && (
							<View style={[styles.errorBanner, { backgroundColor: 'rgba(239, 68, 68, 0.14)', borderColor: theme.accentRed }]}>
								<Text style={[styles.errorText, { color: theme.accentRed }]}>{errorMsg}</Text>
							</View>
						)}

						{/* Event Type Selector (mirrors Desktop AgendaEventModal types) */}
						<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
							{EVENT_TYPES.map((t) => {
								const active = eventType === t.id;
								return (
									<TouchableOpacity
										key={t.id}
										activeOpacity={0.8}
										onPress={() => {
											void Haptics.selectionAsync().catch(() => {});
											setEventType(t.id);
										}}
										style={[
											styles.typePill,
											{
												flex: 0,
												minWidth: 96,
												paddingHorizontal: 12,
												backgroundColor: active ? theme.accent : theme.card,
												borderColor: active ? theme.accent : theme.border,
											},
										]}
									>
										<Text style={[styles.typePillText, { color: active ? theme.accentOnPrimary : theme.text }]}>{t.label}</Text>
										<Text style={[styles.typeSubText, { color: active ? theme.accentOnPrimary : theme.textMuted }]}>{t.targetLabel}</Text>
									</TouchableOpacity>
								);
							})}
						</ScrollView>

						{/* Taak Destination Choice: Enkel voor mezelf vs Ook in Outlook agenda */}
						{eventType === 'taak' && (
							<View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
								<Text style={[styles.label, { color: theme.textMuted }]}>ZICHTBAARHEID TAAK</Text>
								<View style={styles.typeRow}>
									{[
										{ sync: false, label: 'Enkel voor mezelf' },
										{ sync: true, label: 'Ook in Outlook agenda' },
									].map((opt) => {
										const active = taskSyncToOutlook === opt.sync;
										return (
											<TouchableOpacity
												key={String(opt.sync)}
												activeOpacity={0.8}
												onPress={() => setTaskSyncToOutlook(opt.sync)}
												style={[
													styles.typePill,
													{
														backgroundColor: active ? theme.accent : theme.recessed,
														borderColor: active ? theme.accent : theme.border,
													},
												]}
											>
												<Text style={[styles.typePillText, { color: active ? theme.accentOnPrimary : theme.text }]}>{opt.label}</Text>
											</TouchableOpacity>
										);
									})}
								</View>
							</View>
						)}

						{/* Linked Dossier & Project Selector (Top, auto-fills address & cross-fills dossier) */}
						<View style={[styles.card, { backgroundColor: theme.card, borderColor: selectedDossier || selectedProject ? theme.accentBorder : theme.border }]}>
							<View style={styles.locationHeader}>
								<Text style={[styles.label, { color: theme.textMuted }]}>GEKOPPELD DOSSIER & PROJECT</Text>
								{selectedDossier && onOpenDossier && (
									<TouchableOpacity
										activeOpacity={0.8}
										onPress={() => {
											onClose();
											onOpenDossier(selectedDossier.id);
										}}
									>
										<Text style={[styles.mapLinkText, { color: theme.accent }]}>Open Dossier →</Text>
									</TouchableOpacity>
								)}
							</View>

							{/* 1. Dossier Field */}
							<Text style={[styles.label, { color: theme.textMuted }]}>DOSSIER ({realDossiers.length})</Text>
							<TouchableOpacity
								activeOpacity={0.8}
								onPress={() => {
									setShowDossierPicker((v) => !v);
									setShowProjectPicker(false);
								}}
								style={[styles.selectorBtn, { backgroundColor: theme.recessed, borderColor: selectedDossier ? theme.accentBorder : theme.border }]}
							>
								<View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
									<Folder size={14} color={selectedDossier ? theme.accent : theme.textMuted} strokeWidth={2.2} />
									<Text style={[styles.selectorBtnText, { color: selectedDossier ? theme.accent : theme.textMuted }]} numberOfLines={1}>
										{selectedDossier
											? `${selectedDossier.dossierCode} · ${selectedDossier.name}`
											: selectedProject?.isStandaloneProject
												? `Los project (${selectedProject.dossierName})`
												: 'Kies een Dossier (of kies direct een Project)...'}
									</Text>
								</View>
								{showDossierPicker ? <ChevronUp size={15} color={theme.textMuted} /> : <ChevronDown size={15} color={theme.textMuted} />}
							</TouchableOpacity>

							{showDossierPicker && (
								<View style={[styles.pickerDropdown, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
									<TextInput
										value={dossierSearch}
										onChangeText={setDossierSearch}
										placeholder={`Zoek in ${realDossiers.length} dossiers op D-nummer, klant of adres...`}
										placeholderTextColor={theme.textMuted}
										style={[styles.input, { backgroundColor: theme.card, color: theme.text, borderColor: theme.border }]}
									/>
									<ScrollView
										nestedScrollEnabled
										style={{ maxHeight: 260 }}
										onScroll={({ nativeEvent }) => {
											const { layoutMeasurement, contentOffset, contentSize } = nativeEvent;
											if (layoutMeasurement.height + contentOffset.y >= contentSize.height - 120 && dossierRenderLimit < filteredDossiers.length) {
												setDossierRenderLimit((prev) => Math.min(filteredDossiers.length, prev + 100));
											}
										}}
										scrollEventThrottle={100}
									>
										{Boolean(selectedDossierId) && (
											<TouchableOpacity
												activeOpacity={0.8}
												onPress={() => {
													setSelectedDossierId('');
													setSelectedProjectId('');
													setShowDossierPicker(false);
												}}
												style={[styles.pickerOption, { borderBottomColor: theme.border }]}
											>
												<Text style={[styles.pickerCode, { color: theme.textMuted }]}>Geen dossier</Text>
												<Text style={[styles.pickerName, { color: theme.textMuted }]}>Dossier- en projectkoppeling wissen (toon alle projecten)</Text>
											</TouchableOpacity>
										)}
										{filteredDossiers.slice(0, dossierRenderLimit).map((d) => {
											const isChosen = d.id === selectedDossierId;
											return (
												<TouchableOpacity
													key={d.id}
													activeOpacity={0.8}
													onPress={() => {
														setSelectedDossierId(d.id);
														const dProjects = d.projects || [];
														if (!dProjects.some((p) => p.id === selectedProjectId)) {
															setSelectedProjectId(dProjects.length === 1 ? dProjects[0].id : '');
														}
														if (d.address) {
															setLocation(d.address);
														}
														setShowDossierPicker(false);
													}}
													style={[
														styles.pickerOption,
														{
															backgroundColor: isChosen ? theme.accentSoft : 'transparent',
															borderBottomColor: theme.border,
														},
													]}
												>
													<Text style={[styles.pickerCode, { color: theme.accent }]}>{d.dossierCode}</Text>
													<Text style={[styles.pickerName, { color: theme.text }]} numberOfLines={1}>
														{d.name} {d.address ? `• ${d.address}` : ''}
													</Text>
												</TouchableOpacity>
											);
										})}
										{dossierRenderLimit < filteredDossiers.length && (
											<TouchableOpacity
												activeOpacity={0.8}
												onPress={() => setDossierRenderLimit((prev) => Math.min(filteredDossiers.length, prev + 150))}
												style={[styles.pickerOption, { borderBottomColor: theme.border, alignItems: 'center' }]}
											>
												<Text style={[styles.pickerCode, { color: theme.accent }]}>Toon meer dossiers ({filteredDossiers.length - dossierRenderLimit} resterend)</Text>
											</TouchableOpacity>
										)}
									</ScrollView>
								</View>
							)}

							{/* 2. Project Field (scoped to Dossier if selected, or all Projects if no Dossier selected) */}
							<Text style={[styles.label, { color: theme.textMuted, marginTop: 2 }]}>
								{selectedDossier ? `PROJECT BINNEN ${selectedDossier.dossierCode} (${filteredProjects.length})` : `PROJECT (${allProjects.length})`}
							</Text>
							<TouchableOpacity
								activeOpacity={0.8}
								onPress={() => {
									setShowProjectPicker((v) => !v);
									setShowDossierPicker(false);
								}}
								style={[styles.selectorBtn, { backgroundColor: theme.recessed, borderColor: selectedProject ? theme.accentBorder : theme.border }]}
							>
								<View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
									<Folder size={14} color={selectedProject ? theme.accent : theme.textMuted} strokeWidth={2.2} />
									<Text style={[styles.selectorBtnText, { color: selectedProject ? theme.accent : theme.textMuted }]} numberOfLines={1}>
										{selectedProject
											? `${selectedProject.projectCode || selectedProject.dossierCode} · ${selectedProject.name}`
											: selectedDossier
												? 'Kies een Project binnen dit dossier...'
												: 'Kies een Project (vult automatisch het dossier in)...'}
									</Text>
								</View>
								{showProjectPicker ? <ChevronUp size={15} color={theme.textMuted} /> : <ChevronDown size={15} color={theme.textMuted} />}
							</TouchableOpacity>

							{showProjectPicker && (
								<View style={[styles.pickerDropdown, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
									<TextInput
										value={projectSearch}
										onChangeText={setProjectSearch}
										placeholder={selectedDossier ? 'Zoek project binnen dit dossier...' : `Zoek in ${allProjects.length} projecten op naam, P-code of dossier...`}
										placeholderTextColor={theme.textMuted}
										style={[styles.input, { backgroundColor: theme.card, color: theme.text, borderColor: theme.border }]}
									/>
									<ScrollView
										nestedScrollEnabled
										style={{ maxHeight: 260 }}
										onScroll={({ nativeEvent }) => {
											const { layoutMeasurement, contentOffset, contentSize } = nativeEvent;
											if (layoutMeasurement.height + contentOffset.y >= contentSize.height - 120 && projectRenderLimit < filteredProjects.length) {
												setProjectRenderLimit((prev) => Math.min(filteredProjects.length, prev + 100));
											}
										}}
										scrollEventThrottle={100}
									>
										{Boolean(selectedProjectId) && (
											<TouchableOpacity
												activeOpacity={0.8}
												onPress={() => {
													setSelectedProjectId('');
													setShowProjectPicker(false);
												}}
												style={[styles.pickerOption, { borderBottomColor: theme.border }]}
											>
												<Text style={[styles.pickerCode, { color: theme.textMuted }]}>Geen specifiek project</Text>
												<Text style={[styles.pickerName, { color: theme.textMuted }]}>Enkel op hoofd-dossier koppelen</Text>
											</TouchableOpacity>
										)}
										{filteredProjects.length === 0 ? (
											<Text style={[styles.pickerName, { color: theme.textMuted, paddingVertical: 6, paddingHorizontal: 4 }]}>
												Geen projecten gevonden{selectedDossier ? ' binnen dit dossier' : ''}.
											</Text>
										) : (
											filteredProjects.slice(0, projectRenderLimit).map((p) => {
												const isChosen = p.id === selectedProjectId;
												return (
													<TouchableOpacity
														key={`${p.dossierId}::${p.id}`}
														activeOpacity={0.8}
														onPress={() => {
															setSelectedProjectId(p.id);
															setSelectedDossierId(p.dossierId);
															const parentDossier = dossiers.find((d) => d.id === p.dossierId);
															const addr = p.dossierAddress || parentDossier?.address;
															if (addr) {
																setLocation(addr);
															}
															setShowProjectPicker(false);
														}}
														style={[
															styles.pickerOption,
															{
																backgroundColor: isChosen ? theme.accentSoft : 'transparent',
																borderBottomColor: theme.border,
															},
														]}
													>
														<Text style={[styles.pickerCode, { color: theme.accent }]}>
															{p.projectCode ? (p.dossierCode ? `${p.projectCode} (${p.dossierCode})` : `${p.projectCode} · Los project`) : p.dossierCode}
															{p.discipline ? ` · ${p.discipline.toUpperCase()}` : ''}
														</Text>
														<Text style={[styles.pickerName, { color: theme.text }]} numberOfLines={1}>
															{p.name}
															{!selectedDossier && p.dossierName ? ` • ${p.dossierName}` : ''}
														</Text>
													</TouchableOpacity>
												);
											})
										)}
										{projectRenderLimit < filteredProjects.length && (
											<TouchableOpacity
												activeOpacity={0.8}
												onPress={() => setProjectRenderLimit((prev) => Math.min(filteredProjects.length, prev + 150))}
												style={[styles.pickerOption, { borderBottomColor: theme.border, alignItems: 'center' }]}
											>
												<Text style={[styles.pickerCode, { color: theme.accent }]}>Toon meer projecten ({filteredProjects.length - projectRenderLimit} resterend)</Text>
											</TouchableOpacity>
										)}
									</ScrollView>
								</View>
							)}
						</View>

						{/* Werkbon Toggle Card (creates werkbon from Studio into Cafca) */}
						<TouchableOpacity
							activeOpacity={0.85}
							onPress={() => {
								void Haptics.selectionAsync().catch(() => {});
								setIsWerkbon((v) => !v);
							}}
							style={[
								styles.card,
								{
									backgroundColor: isWerkbon ? theme.accentSoft : theme.card,
									borderColor: isWerkbon ? theme.accent : theme.border,
									flexDirection: 'row',
									alignItems: 'center',
									justifyContent: 'space-between',
								},
							]}
						>
							<View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
								<View
									style={{
										width: 40,
										height: 22,
										borderRadius: 11,
										padding: 2,
										backgroundColor: isWerkbon ? theme.accent : theme.recessed,
										borderWidth: 1,
										borderColor: isWerkbon ? theme.accent : theme.border,
										justifyContent: 'center',
										alignItems: isWerkbon ? 'flex-end' : 'flex-start',
									}}
								>
									<View
										style={{
											width: 16,
											height: 16,
											borderRadius: 8,
											backgroundColor: isWerkbon ? theme.accentOnPrimary : theme.textMuted,
										}}
									/>
								</View>
								<View style={{ flex: 1 }}>
									<Text style={[styles.typePillText, { color: theme.text }]}>Werkbon aanmaken in Cafca</Text>
									<Text style={[styles.typeSubText, { color: isWerkbon ? theme.accent : theme.textMuted }]}>
										{isWerkbon
											? wbCode
												? `Cafca werkbon ${wbCode}`
												: 'Wordt automatisch vanuit Studio in Cafca aangemaakt'
											: 'Schakel in om vanuit Studio een werkbon in Cafca te maken'}
									</Text>
								</View>
							</View>
							{isWerkbon && Boolean(wbCode) && (
								<View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, backgroundColor: theme.card, borderWidth: 1, borderColor: theme.accentBorder }}>
									<Text style={[styles.pickerCode, { color: theme.accent }]}>{wbCode}</Text>
								</View>
							)}
						</TouchableOpacity>

						{/* Werkbon Technicians (1st person = Chauffeur, extra colleagues = Passagier) + Office -> Werf KM */}
						{isWerkbon && (
							<View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.accentBorder }]}>
								<View style={styles.locationHeader}>
									<Text style={[styles.label, { color: theme.textMuted }]}>TECHNIEKERS OP BON (1E = CHAUFFEUR)</Text>
									{officeEstimate && (
										<View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
											<Car size={12} color={theme.accent} strokeWidth={2.2} />
											<Text style={[styles.pickerCode, { color: theme.accent }]}>Kantoor → werf: {String(officeEstimate.distanceKm).replace('.', ',')} km</Text>
										</View>
									)}
								</View>

								{/* Active technicians on the werkbon */}
								<View style={{ gap: 6 }}>
									{(selectedTechIds.length > 0 ? selectedTechIds : currentSelfMember ? [currentSelfMember.id] : []).map((tid, idx) => {
										const member = teamMembers.find((m) => m.id === tid);
										const displayName = member ? member.name.replace(/\b(?:crea[\s-]*accent|bvba|bv)\b/gi, '').trim() || member.name : currentUserName || tid;
										const isDriver = idx === 0;
										return (
											<View
												key={`${tid}-${idx}`}
												style={{
													flexDirection: 'row',
													alignItems: 'center',
													justifyContent: 'space-between',
													paddingHorizontal: 10,
													paddingVertical: 8,
													borderRadius: 10,
													borderWidth: 1,
													backgroundColor: isDriver ? theme.accentSoft : theme.recessed,
													borderColor: isDriver ? theme.accent : theme.border,
													gap: 8,
												}}
											>
												<View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
													<View
														style={{
															paddingHorizontal: 7,
															paddingVertical: 2,
															borderRadius: 6,
															backgroundColor: isDriver ? theme.accent : theme.card,
															borderWidth: isDriver ? 0 : 1,
															borderColor: theme.border,
															flexDirection: 'row',
															alignItems: 'center',
															gap: 4,
														}}
													>
														{isDriver && <Car size={11} color={theme.accentOnPrimary} strokeWidth={2.3} />}
														<Text
															style={{
																fontSize: 10,
																fontWeight: '800',
																color: isDriver ? theme.accentOnPrimary : theme.textMuted,
															}}
														>
															{isDriver ? '1 · CHAUFFEUR' : `${idx + 1} · MEE OP BON`}
														</Text>
													</View>
													<Text style={{ fontSize: 13, fontWeight: '700', color: theme.text, flex: 1 }} numberOfLines={1}>
														{displayName}
													</Text>
												</View>

												<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
													{!isDriver && (
														<TouchableOpacity
															activeOpacity={0.8}
															onPress={() => {
																void Haptics.selectionAsync().catch(() => {});
																setSelectedTechIds((prev) => {
																	const base = prev.length > 0 ? prev : currentSelfMember ? [currentSelfMember.id] : [];
																	return [tid, ...base.filter((id) => id !== tid)];
																});
															}}
															style={{
																paddingHorizontal: 8,
																paddingVertical: 4,
																borderRadius: 6,
																backgroundColor: theme.card,
																borderWidth: 1,
																borderColor: theme.accentBorder,
															}}
														>
															<Text style={{ fontSize: 10, fontWeight: '800', color: theme.accent }}>Maak chauffeur</Text>
														</TouchableOpacity>
													)}

													{(selectedTechIds.length > 1 || (!isDriver && selectedTechIds.length >= 1)) && (
														<TouchableOpacity
															activeOpacity={0.8}
															onPress={() => {
																void Haptics.selectionAsync().catch(() => {});
																setSelectedTechIds((prev) => prev.filter((id) => id !== tid));
															}}
															style={{
																width: 24,
																height: 24,
																borderRadius: 12,
																backgroundColor: theme.card,
																borderWidth: 1,
																borderColor: theme.border,
																alignItems: 'center',
																justifyContent: 'center',
															}}
														>
															<X size={12} color={theme.textMuted} strokeWidth={2.3} />
														</TouchableOpacity>
													)}
												</View>
											</View>
										);
									})}
								</View>

								{/* Add more colleagues onto the werkbon */}
								{teamMembers.length > 1 && (
									<View style={{ gap: 6, marginTop: 4 }}>
										<Text style={[styles.label, { color: theme.textMuted }]}>+ ANDERE MEE OP DE BON ZETTEN</Text>
										<View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
											{teamMembers
												.filter((m) => !(selectedTechIds.length > 0 ? selectedTechIds : currentSelfMember ? [currentSelfMember.id] : []).includes(m.id))
												.map((colleague) => {
													const shortName = colleague.name.replace(/\b(?:crea[\s-]*accent|bvba|bv)\b/gi, '').trim() || colleague.name;
													return (
														<TouchableOpacity
															key={colleague.id}
															activeOpacity={0.8}
															onPress={() => {
																void Haptics.selectionAsync().catch(() => {});
																setSelectedTechIds((prev) => {
																	const base = prev.length > 0 ? prev : currentSelfMember ? [currentSelfMember.id] : [];
																	if (base.includes(colleague.id)) return base;
																	return [...base, colleague.id];
																});
															}}
															style={{
																flexDirection: 'row',
																alignItems: 'center',
																gap: 5,
																paddingHorizontal: 10,
																paddingVertical: 6,
																borderRadius: 9,
																backgroundColor: theme.recessed,
																borderWidth: 1,
																borderColor: theme.border,
															}}
														>
															<Plus size={11} color={theme.accent} strokeWidth={2.5} />
															<Text style={{ fontSize: 12, fontWeight: '700', color: theme.text }}>{shortName}</Text>
														</TouchableOpacity>
													);
												})}
										</View>
									</View>
								)}

								{/* Uren + KM op bon naast elkaar (net als Desktop AgendaEventModal) */}
								<View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
									<View style={{ flex: 1, gap: 4 }}>
										<View style={styles.locationHeader}>
											<Text style={[styles.label, { color: theme.textMuted }]}>UREN OP BON</Text>
											<Text style={[styles.pickerCode, { color: theme.accent }]}>
												{startTimeStr}→{endTimeStr}
											</Text>
										</View>
										<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
											<TouchableOpacity
												activeOpacity={0.8}
												onPress={() => {
													void Haptics.selectionAsync().catch(() => {});
													setWbHoursManuallyEdited(true);
													const cur = Math.max(0.25, Number(String(wbHours || '0').replace(',', '.')) || 0);
													const next = Math.max(0.25, Math.round((cur - 0.25) * 100) / 100);
													setWbHours(String(next));
												}}
												style={{
													paddingHorizontal: 9,
													paddingVertical: 9,
													borderRadius: 10,
													backgroundColor: theme.recessed,
													borderWidth: 1,
													borderColor: theme.border,
												}}
											>
												<Text style={{ fontSize: 11, fontWeight: '800', color: theme.text }}>-</Text>
											</TouchableOpacity>
											<TextInput
												value={wbHours}
												onChangeText={(txt) => {
													setWbHoursManuallyEdited(true);
													setWbHours(txt);
												}}
												keyboardType="numeric"
												placeholder="1.5"
												placeholderTextColor={theme.textMuted}
												style={[
													styles.input,
													{ flex: 1, textAlign: 'center', backgroundColor: theme.recessed, color: theme.text, borderColor: theme.accentBorder, fontWeight: '800' },
												]}
											/>
											<TouchableOpacity
												activeOpacity={0.8}
												onPress={() => {
													void Haptics.selectionAsync().catch(() => {});
													setWbHoursManuallyEdited(true);
													const cur = Math.max(0, Number(String(wbHours || '0').replace(',', '.')) || 0);
													const next = Math.round((cur + 0.25) * 100) / 100;
													setWbHours(String(next));
												}}
												style={{
													paddingHorizontal: 9,
													paddingVertical: 9,
													borderRadius: 10,
													backgroundColor: theme.accentSoft,
													borderWidth: 1,
													borderColor: theme.accentBorder,
												}}
											>
												<Text style={{ fontSize: 11, fontWeight: '800', color: theme.accent }}>+</Text>
											</TouchableOpacity>
										</View>
									</View>

									<View style={{ flex: 1, gap: 4 }}>
										<Text style={[styles.label, { color: theme.textMuted }]}>KM (KANTOOR → WERF)</Text>
										<TextInput
											value={wbDistanceKm}
											onChangeText={(txt) => {
												setWbDistanceManuallyEdited(true);
												setWbDistanceKm(txt);
											}}
											keyboardType="numeric"
											placeholder={officeEstimate ? String(officeEstimate.distanceKm) : 'km'}
											placeholderTextColor={theme.textMuted}
											style={[styles.input, { backgroundColor: theme.recessed, color: theme.text, borderColor: theme.border }]}
										/>
									</View>
								</View>

								{/* Automatisch geregistreerde rijtijd (enkel voor het rijden) */}
								{Boolean(event?.werkbon?.travelMemo || event?.werkbon?.outboundTravelMinutes || event?.werkbon?.returnTravelMinutes) && (
									<View
										style={{
											gap: 4,
											marginTop: 4,
											paddingHorizontal: 10,
											paddingVertical: 8,
											borderRadius: 10,
											backgroundColor: theme.recessed,
											borderWidth: 1,
											borderColor: theme.accentBorder,
										}}
									>
										<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
											<Car size={12} color={theme.accent} strokeWidth={2.3} />
											<Text style={[styles.label, { color: theme.accent }]}>AUTOMATISCHE RIJTIJD (ENKEL VOOR HET RIJDEN)</Text>
										</View>
										<Text style={{ fontSize: 11, fontWeight: '600', color: theme.text, lineHeight: 15 }}>
											{event?.werkbon?.travelMemo ||
												`Heenrit: ${event?.werkbon?.outboundTravelMinutes || 0} min${event?.werkbon?.returnTravelMinutes ? ` | Terugrit: ${event.werkbon.returnTravelMinutes} min` : ''}`}
										</Text>
									</View>
								)}

								{/* Handmatig afvinken: Werf is correct uitgevoerd */}
								{mode === 'view' && (
									<TouchableOpacity
										activeOpacity={0.85}
										onPress={() => {
											void Haptics.selectionAsync().catch(() => {});
											setIsCompleted((v) => !v);
										}}
										style={{
											flexDirection: 'row',
											alignItems: 'center',
											gap: 10,
											marginTop: 4,
											paddingHorizontal: 12,
											paddingVertical: 10,
											borderRadius: 12,
											borderWidth: 1,
											backgroundColor: isCompleted ? theme.accentSoft : theme.recessed,
											borderColor: isCompleted ? theme.accent : theme.border,
										}}
									>
										<View
											style={{
												width: 22,
												height: 22,
												borderRadius: 6,
												borderWidth: 1.5,
												alignItems: 'center',
												justifyContent: 'center',
												backgroundColor: isCompleted ? theme.accent : 'transparent',
												borderColor: isCompleted ? theme.accent : theme.border,
											}}
										>
											{isCompleted && <Check size={13} color={theme.accentOnPrimary} strokeWidth={2.8} />}
										</View>
										<View style={{ flex: 1 }}>
											<Text style={{ fontSize: 12, fontWeight: '800', color: theme.text }}>Afgewerkt</Text>
										</View>
									</TouchableOpacity>
								)}
							</View>
						)}

						{/* Core Details */}
						<View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
							{/* Planning vs Wachtrij Mode Switcher */}
							<View style={{ gap: 6, marginTop: 2 }}>
								<Text style={[styles.label, { color: theme.textMuted }]}>PLANNING & WACHTRIJ</Text>
								<View style={styles.typeRow}>
									<TouchableOpacity
										activeOpacity={0.8}
										onPress={() => {
											void Haptics.selectionAsync().catch(() => {});
											setIsQueued(false);
										}}
										style={[
											styles.typePill,
											{
												backgroundColor: !isQueued ? theme.accentSoft : theme.recessed,
												borderColor: !isQueued ? theme.accent : theme.border,
											},
										]}
									>
										<Text style={[styles.typePillText, { color: !isQueued ? theme.accent : theme.textMuted }]}>Inplannen op Agenda</Text>
									</TouchableOpacity>
									<TouchableOpacity
										activeOpacity={0.8}
										onPress={() => {
											void Haptics.selectionAsync().catch(() => {});
											setIsQueued(true);
										}}
										style={[
											styles.typePill,
											{
												backgroundColor: isQueued ? theme.accentSoft : theme.recessed,
												borderColor: isQueued ? theme.accent : theme.border,
											},
										]}
									>
										<Text style={[styles.typePillText, { color: isQueued ? theme.accent : theme.textMuted }]}>In Wachtrij zetten</Text>
									</TouchableOpacity>
								</View>
							</View>

							{!isQueued && (
								<View style={{ gap: 8 }}>
									{/* Hele dag (Geen urenblok) toggle */}
									<TouchableOpacity
										activeOpacity={0.85}
										onPress={() => {
											void Haptics.selectionAsync().catch(() => {});
											setHasSpecificTime((prev) => {
												const next = !prev;
												if (!next && (activeDateTimePicker === 'start' || activeDateTimePicker === 'end')) {
													setActiveDateTimePicker('none');
												}
												return next;
											});
										}}
										style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 2 }}
									>
										<Text style={[styles.typePillText, { color: theme.text }]}>Hele dag (geen urenblok)</Text>
										<View
											style={{
												width: 38,
												height: 20,
												borderRadius: 10,
												padding: 2,
												backgroundColor: !hasSpecificTime ? theme.accent : theme.recessed,
												borderWidth: 1,
												borderColor: !hasSpecificTime ? theme.accent : theme.border,
												justifyContent: 'center',
												alignItems: !hasSpecificTime ? 'flex-end' : 'flex-start',
											}}
										>
											<View
												style={{
													width: 14,
													height: 14,
													borderRadius: 7,
													backgroundColor: !hasSpecificTime ? theme.accentOnPrimary : theme.textMuted,
												}}
											/>
										</View>
									</TouchableOpacity>

									<View style={styles.dateRow}>
										{/* Date Picker Button */}
										<View style={{ flex: 1.45 }}>
											<Text style={[styles.label, { color: theme.textMuted }]}>DATUM</Text>
											<TouchableOpacity
												activeOpacity={0.8}
												onPress={() => {
													void Haptics.selectionAsync().catch(() => {});
													setActiveDateTimePicker((p) => (p === 'date' ? 'none' : 'date'));
												}}
												style={[
													styles.dateTimeBtn,
													{
														backgroundColor: activeDateTimePicker === 'date' ? theme.accentSoft : theme.recessed,
														borderColor: activeDateTimePicker === 'date' ? theme.accent : theme.border,
													},
												]}
											>
												<Calendar size={14} color={activeDateTimePicker === 'date' ? theme.accent : theme.textMuted} strokeWidth={2.2} />
												<Text style={[styles.dateTimeBtnText, { color: activeDateTimePicker === 'date' ? theme.accent : theme.text }]} numberOfLines={1}>
													{formatDutchDateDisplay(dateStr)}
												</Text>
											</TouchableOpacity>
										</View>

										{/* Start Clock Button */}
										{hasSpecificTime && (
											<View style={{ flex: 0.9 }}>
												<Text style={[styles.label, { color: theme.textMuted }]}>START</Text>
												<TouchableOpacity
													activeOpacity={0.8}
													onPress={() => {
														void Haptics.selectionAsync().catch(() => {});
														setActiveDateTimePicker((p) => (p === 'start' ? 'none' : 'start'));
													}}
													style={[
														styles.dateTimeBtn,
														{
															backgroundColor: activeDateTimePicker === 'start' ? theme.accentSoft : theme.recessed,
															borderColor: activeDateTimePicker === 'start' ? theme.accent : theme.border,
														},
													]}
												>
													<Clock size={14} color={activeDateTimePicker === 'start' ? theme.accent : theme.textMuted} strokeWidth={2.2} />
													<Text style={[styles.dateTimeBtnText, { color: activeDateTimePicker === 'start' ? theme.accent : theme.text }]}>{startTimeStr}</Text>
												</TouchableOpacity>
											</View>
										)}

										{/* End Clock Button */}
										{hasSpecificTime && (
											<View style={{ flex: 0.9 }}>
												<Text style={[styles.label, { color: theme.textMuted }]}>EINDE</Text>
												<TouchableOpacity
													activeOpacity={0.8}
													onPress={() => {
														void Haptics.selectionAsync().catch(() => {});
														setActiveDateTimePicker((p) => (p === 'end' ? 'none' : 'end'));
													}}
													style={[
														styles.dateTimeBtn,
														{
															backgroundColor: activeDateTimePicker === 'end' ? theme.accentSoft : theme.recessed,
															borderColor: activeDateTimePicker === 'end' ? theme.accent : theme.border,
														},
													]}
												>
													<Clock size={14} color={activeDateTimePicker === 'end' ? theme.accent : theme.textMuted} strokeWidth={2.2} />
													<Text style={[styles.dateTimeBtnText, { color: activeDateTimePicker === 'end' ? theme.accent : theme.text }]}>{endTimeStr}</Text>
												</TouchableOpacity>
											</View>
										)}
									</View>

									{activeDateTimePicker === 'date' && (
										<CalendarDatePicker value={dateStr} onChange={(nextYmd) => setDateStr(nextYmd)} onDone={() => setActiveDateTimePicker('none')} theme={theme} />
									)}

									{activeDateTimePicker === 'start' && (
										<ClockTimePicker
											label="STARTUUR KIEZEN"
											value={startTimeStr}
											onChange={(nextStart) => {
												const prevStartMins = hhmmToMinutes(startTimeStr);
												const prevEndMins = hhmmToMinutes(endTimeStr);
												const duration = Math.max(30, prevEndMins > prevStartMins ? prevEndMins - prevStartMins : 90);
												setStartTimeStr(nextStart);
												if (hhmmToMinutes(nextStart) >= prevEndMins) {
													setEndTimeStr(addMinutesToHHMM(nextStart, duration));
												}
											}}
											onDone={() => setActiveDateTimePicker('end')}
											theme={theme}
										/>
									)}

									{activeDateTimePicker === 'end' && (
										<ClockTimePicker
											label="EINDUUR KIEZEN"
											value={endTimeStr}
											referenceStartValue={startTimeStr}
											isEndTime
											onChange={(nextEnd) => setEndTimeStr(nextEnd)}
											onDone={() => setActiveDateTimePicker('none')}
											theme={theme}
										/>
									)}
								</View>
							)}

							{/* Optioneel Deadline-veld (werkt voor zowel Inplannen op Agenda als In Wachtrij) */}
							<View style={{ gap: 8, marginTop: 4 }}>
								<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
									<TouchableOpacity
										activeOpacity={0.85}
										onPress={() => {
											void Haptics.selectionAsync().catch(() => {});
											setHasDeadline((prev) => {
												const next = !prev;
												if (next && !deadlineDateStr) {
													setDeadlineDateStr(dateStr || new Date().toISOString().slice(0, 10));
												}
												if (!next && activeDateTimePicker === 'deadline') {
													setActiveDateTimePicker('none');
												}
												return next;
											});
										}}
										style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
									>
										<View
											style={{
												width: 38,
												height: 20,
												borderRadius: 10,
												padding: 2,
												backgroundColor: hasDeadline ? theme.accent : theme.recessed,
												borderWidth: 1,
												borderColor: hasDeadline ? theme.accent : theme.border,
												justifyContent: 'center',
												alignItems: hasDeadline ? 'flex-end' : 'flex-start',
											}}
										>
											<View
												style={{
													width: 14,
													height: 14,
													borderRadius: 7,
													backgroundColor: hasDeadline ? theme.accentOnPrimary : theme.textMuted,
												}}
											/>
										</View>
										<Text style={[styles.typePillText, { color: theme.text }]}>Deadline koppelen</Text>
									</TouchableOpacity>

									{hasDeadline && (
										<TouchableOpacity
											activeOpacity={0.8}
											onPress={() => {
												void Haptics.selectionAsync().catch(() => {});
												setActiveDateTimePicker((p) => (p === 'deadline' ? 'none' : 'deadline'));
											}}
											style={[
												styles.dateTimeBtn,
												{
													paddingHorizontal: 10,
													paddingVertical: 7,
													backgroundColor: activeDateTimePicker === 'deadline' ? theme.accentSoft : theme.recessed,
													borderColor: activeDateTimePicker === 'deadline' ? theme.accent : theme.accentBorder,
												},
											]}
										>
											<Calendar size={13} color={theme.accent} strokeWidth={2.2} />
											<Text style={[styles.dateTimeBtnText, { color: theme.accent }]}>Uiterlijk: {formatDutchDateDisplay(deadlineDateStr || dateStr)}</Text>
										</TouchableOpacity>
									)}
								</View>

								{hasDeadline && activeDateTimePicker === 'deadline' && (
									<CalendarDatePicker
										value={deadlineDateStr || dateStr}
										onChange={(nextYmd) => setDeadlineDateStr(nextYmd)}
										onDone={() => setActiveDateTimePicker('none')}
										theme={theme}
									/>
								)}
							</View>

							<View style={styles.locationHeader}>
								<Text style={[styles.label, { color: theme.textMuted }]}>LOCATIE / WERFADRES</Text>
								{Boolean(location.trim()) && (
									<TouchableOpacity activeOpacity={0.8} onPress={handleOpenMaps} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
										<MapPin size={12} color={theme.accent} strokeWidth={2.2} />
										<Text style={[styles.mapLinkText, { color: theme.accent }]}>Open in Kaarten</Text>
										<ExternalLink size={11} color={theme.accent} strokeWidth={2.2} />
									</TouchableOpacity>
								)}
							</View>
							<TextInput
								value={location}
								onChangeText={setLocation}
								placeholder="Straat, nr, gemeente"
								placeholderTextColor={theme.textMuted}
								style={[styles.input, { backgroundColor: theme.recessed, color: theme.text, borderColor: theme.border }]}
							/>

							{drivingEstimate && (
								<TouchableOpacity
									activeOpacity={0.82}
									onPress={() => openDrivingNavigation(location)}
									style={[styles.drivingBadgeRow, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}
								>
									<Car size={13} color={theme.accent} strokeWidth={2.2} />
									<Text style={[styles.drivingBadgeText, { color: theme.text }]} numberOfLines={1}>
										{drivingEstimate.detailLabel} vanaf huidige locatie
									</Text>
									<Text style={[styles.drivingRouteAction, { color: theme.accent }]}>Route →</Text>
								</TouchableOpacity>
							)}

							<Text style={[styles.label, { color: theme.textMuted }]}>OMSCHRIJVING & NOTITIES</Text>
							<TextInput
								value={bodyText}
								onChangeText={setBodyText}
								placeholder="Extra werfinstructies, contactpersoon, benodigd materiaal..."
								placeholderTextColor={theme.textMuted}
								multiline
								style={[styles.input, styles.textArea, { backgroundColor: theme.recessed, color: theme.text, borderColor: theme.border }]}
							/>
						</View>

						{/* To-do lijst / Checklist (matches Desktop AgendaChecklistEditor) */}
						{(isWerkbon || eventType === 'taak' || eventType === 'uitvoering' || /programmatie/i.test(String(eventType || '')) || checklist.length > 0) && (
							<View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
								<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
									<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
										<ListChecks size={14} color={theme.accent} strokeWidth={2.2} />
										<Text style={[styles.label, { color: theme.textMuted }]}>TO-DO LIJST</Text>
									</View>
									{checklist.length > 0 && (
										<View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, backgroundColor: theme.recessed, borderWidth: 1, borderColor: theme.border }}>
											<Text style={{ fontSize: 10, fontWeight: '800', color: theme.textMuted }}>
												{checklist.filter((c) => c.done).length}/{checklist.length}
											</Text>
										</View>
									)}
								</View>

								<View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
									<TextInput
										value={draftChecklistText}
										onChangeText={setDraftChecklistText}
										placeholder="Nieuw to-do punt toevoegen..."
										placeholderTextColor={theme.textMuted}
										onSubmitEditing={handleAddChecklistItem}
										returnKeyType="done"
										style={[styles.input, { flex: 1, backgroundColor: theme.recessed, color: theme.text, borderColor: theme.border }]}
									/>
									<TouchableOpacity
										activeOpacity={0.8}
										disabled={!draftChecklistText.trim()}
										onPress={handleAddChecklistItem}
										style={{
											width: 38,
											height: 38,
											borderRadius: 10,
											alignItems: 'center',
											justifyContent: 'center',
											backgroundColor: draftChecklistText.trim() ? theme.accent : theme.recessed,
											borderWidth: 1,
											borderColor: draftChecklistText.trim() ? theme.accent : theme.border,
										}}
									>
										<Plus size={16} color={draftChecklistText.trim() ? theme.accentOnPrimary : theme.textMuted} strokeWidth={2.4} />
									</TouchableOpacity>
								</View>

								{checklist.length === 0 ? (
									<Text style={{ fontSize: 11, color: theme.textMuted }}>Nog geen to-do punten. Voeg hierboven items toe om tijdens de opdracht af te vinken.</Text>
								) : (
									<View style={{ gap: 6 }}>
										{checklist.map((item) => (
											<View
												key={item.id}
												style={{
													flexDirection: 'row',
													alignItems: 'center',
													justifyContent: 'space-between',
													gap: 8,
													paddingHorizontal: 10,
													paddingVertical: 8,
													borderRadius: 10,
													borderWidth: 1,
													backgroundColor: theme.recessed,
													borderColor: item.done ? theme.accentBorder : theme.border,
												}}
											>
												<TouchableOpacity
													activeOpacity={0.8}
													onPress={() => {
														void Haptics.selectionAsync().catch(() => {});
														setChecklist((prev) => {
															const next = prev.map((c) => (c.id === item.id ? { ...c, done: !c.done } : c));
															if (next.length > 0) {
																setIsCompleted(next.every((c) => c.done));
															}
															return next;
														});
													}}
													style={{ flexDirection: 'row', alignItems: 'center', gap: 9, flex: 1 }}
												>
													<View
														style={{
															width: 18,
															height: 18,
															borderRadius: 5,
															borderWidth: 1.5,
															alignItems: 'center',
															justifyContent: 'center',
															backgroundColor: item.done ? theme.accent : 'transparent',
															borderColor: item.done ? theme.accent : theme.border,
														}}
													>
														{item.done && <Check size={11} color={theme.accentOnPrimary} strokeWidth={2.8} />}
													</View>
													<Text
														style={{
															flex: 1,
															fontSize: 12,
															fontWeight: '600',
															color: item.done ? theme.textMuted : theme.text,
															textDecorationLine: item.done ? 'line-through' : 'none',
														}}
													>
														{item.text}
													</Text>
												</TouchableOpacity>
												<TouchableOpacity
													activeOpacity={0.75}
													onPress={() => {
														void Haptics.selectionAsync().catch(() => {});
														setChecklist((prev) => {
															const next = prev.filter((c) => c.id !== item.id);
															if (next.length > 0 && next.every((c) => c.done)) {
																setIsCompleted(true);
															}
															return next;
														});
													}}
													style={{ padding: 4 }}
												>
													<Trash2 size={13} color={theme.textMuted} strokeWidth={2.1} />
												</TouchableOpacity>
											</View>
										))}
									</View>
								)}
							</View>
						)}

						{/* Action Buttons */}
						<View style={styles.actionsFooter}>
							<TouchableOpacity activeOpacity={0.85} onPress={() => void handleSave()} disabled={saving} style={[styles.saveBtn, { backgroundColor: theme.accent }]}>
								{saving ? (
									<ActivityIndicator size="small" color="#090b09" />
								) : (
									<Text style={styles.saveBtnText}>
										{mode === 'create'
											? isQueued
												? 'Toevoegen aan Wachtrij'
												: 'Opslaan & Inplannen'
											: isQueued && !event?.isQueued
												? 'Verplaatsen naar Wachtrij'
												: !isQueued && event?.isQueued
													? 'Inplannen op Agenda'
													: 'Wijzigingen Opslaan'}
									</Text>
								)}
							</TouchableOpacity>

							{mode === 'view' && event?.id && !event.isQueued && !isQueued && (
								<TouchableOpacity
									activeOpacity={0.85}
									onPress={() => void handleSave(true)}
									disabled={saving}
									style={[styles.secondaryQueueBtn, { backgroundColor: theme.recessed, borderColor: theme.accentBorder }]}
								>
									<Text style={[styles.secondaryQueueBtnText, { color: theme.accent }]}>Zet terug in Wachtrij</Text>
								</TouchableOpacity>
							)}

							{mode === 'view' && event?.id && (
								<TouchableOpacity
									activeOpacity={0.8}
									onPress={handleDelete}
									disabled={deleting}
									style={[styles.deleteBtn, { backgroundColor: 'rgba(239, 68, 68, 0.12)', borderColor: theme.accentRed, flexDirection: 'row', gap: 6 }]}
								>
									{deleting ? (
										<ActivityIndicator size="small" color={theme.accentRed} />
									) : (
										<>
											<Trash2 size={15} color={theme.accentRed} strokeWidth={2.2} />
											<Text style={[styles.deleteBtnText, { color: theme.accentRed }]}>Verwijderen</Text>
										</>
									)}
								</TouchableOpacity>
							)}
						</View>
					</ScrollView>
				</View>
			</View>
		</Modal>
	);
}

const styles = StyleSheet.create({
	backdrop: {
		flex: 1,
		backgroundColor: 'rgba(0, 0, 0, 0.65)',
		justifyContent: 'flex-end',
	},
	sheet: {
		height: '90%',
		borderTopLeftRadius: 28,
		borderTopRightRadius: 28,
		borderTopWidth: 1,
		overflow: 'hidden',
	},
	header: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 18,
		paddingVertical: 14,
		borderBottomWidth: 1,
	},
	overline: {
		fontSize: 10,
		fontWeight: '800',
		letterSpacing: 1.1,
	},
	headerTitle: {
		fontSize: 17,
		fontWeight: '800',
		marginTop: 2,
	},
	closeBtn: {
		paddingHorizontal: 14,
		paddingVertical: 8,
		borderRadius: 16,
		borderWidth: 1,
	},
	closeBtnText: {
		fontSize: 12,
		fontWeight: '800',
	},
	scrollContent: {
		padding: 16,
		gap: 12,
		paddingBottom: 36,
	},
	errorBanner: {
		padding: 12,
		borderRadius: 16,
		borderWidth: 1,
	},
	errorText: {
		fontSize: 12,
		fontWeight: '700',
	},
	typeRow: {
		flexDirection: 'row',
		gap: 8,
	},
	typePill: {
		flex: 1,
		paddingVertical: 10,
		borderRadius: 16,
		borderWidth: 1,
		alignItems: 'center',
	},
	typePillText: {
		fontSize: 12,
		fontWeight: '800',
	},
	typeSubText: {
		fontSize: 9,
		fontWeight: '700',
		marginTop: 1,
		opacity: 0.85,
	},
	card: {
		borderRadius: 22,
		borderWidth: 1,
		padding: 16,
		gap: 10,
	},
	switchRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 10,
	},
	fieldTitle: {
		fontSize: 14,
		fontWeight: '800',
	},
	fieldSub: {
		fontSize: 11,
		marginTop: 2,
	},
	label: {
		fontSize: 10,
		fontWeight: '800',
		letterSpacing: 0.9,
	},
	input: {
		borderRadius: 14,
		borderWidth: 1,
		paddingHorizontal: 12,
		paddingVertical: 10,
		fontSize: 13,
	},
	textAreaSmall: {
		minHeight: 62,
	},
	textArea: {
		minHeight: 84,
	},
	dateRow: {
		flexDirection: 'row',
		gap: 8,
		marginTop: 4,
	},
	dateTimeBtn: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 7,
		borderRadius: 14,
		borderWidth: 1,
		paddingHorizontal: 11,
		paddingVertical: 11,
		marginTop: 4,
	},
	dateTimeBtnText: {
		fontSize: 12,
		fontWeight: '800',
		flex: 1,
	},
	locationHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	mapLinkText: {
		fontSize: 11,
		fontWeight: '800',
	},
	drivingBadgeRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 7,
		borderRadius: 12,
		borderWidth: 1,
		paddingHorizontal: 11,
		paddingVertical: 8,
	},
	drivingBadgeText: {
		flex: 1,
		fontSize: 12,
		fontWeight: '700',
	},
	drivingRouteAction: {
		fontSize: 11,
		fontWeight: '800',
	},
	statusPillsRow: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 6,
	},
	statusChip: {
		paddingHorizontal: 11,
		paddingVertical: 7,
		borderRadius: 14,
		borderWidth: 1,
	},
	statusChipText: {
		fontSize: 11,
		fontWeight: '800',
	},
	selectorBtn: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 14,
		paddingVertical: 12,
		borderRadius: 14,
		borderWidth: 1,
	},
	selectorBtnText: {
		fontSize: 13,
		fontWeight: '700',
		flex: 1,
	},
	pickerDropdown: {
		borderRadius: 16,
		borderWidth: 1,
		padding: 10,
		gap: 6,
	},
	pickerOption: {
		paddingVertical: 9,
		paddingHorizontal: 8,
		borderBottomWidth: 1,
		borderRadius: 10,
	},
	pickerCode: {
		fontSize: 11,
		fontWeight: '800',
	},
	pickerName: {
		fontSize: 12,
		fontWeight: '600',
	},
	actionsFooter: {
		gap: 10,
		marginTop: 4,
	},
	queuedHintBox: {
		borderRadius: 14,
		borderWidth: 1,
		paddingHorizontal: 12,
		paddingVertical: 10,
		gap: 3,
	},
	queuedHintTitle: {
		fontSize: 12,
		fontWeight: '800',
	},
	queuedHintSub: {
		fontSize: 11,
		lineHeight: 16,
	},
	secondaryQueueBtn: {
		paddingVertical: 12,
		borderRadius: 18,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	secondaryQueueBtnText: {
		fontSize: 13,
		fontWeight: '800',
	},
	saveBtn: {
		paddingVertical: 14,
		borderRadius: 18,
		alignItems: 'center',
		justifyContent: 'center',
	},
	saveBtnText: {
		color: '#090b09',
		fontSize: 14,
		fontWeight: '900',
	},
	deleteBtn: {
		paddingVertical: 12,
		borderRadius: 18,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	deleteBtnText: {
		fontSize: 13,
		fontWeight: '800',
	},
});
