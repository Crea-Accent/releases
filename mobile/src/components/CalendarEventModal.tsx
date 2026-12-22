/** @format */

import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { Calendar, Camera, Car, Check, ChevronDown, ChevronUp, Clock, ExternalLink, Folder, ImageIcon, ListChecks, MapPin, PenTool, Plus, Trash2, X } from '../icons';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Linking, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import {
	type AgendaChecklistItem,
	attachSketchToDossierTimeline,
	buildMobileDossierSearchKeywords,
	buildMobileProjectSearchKeywords,
	type CalendarAttachmentItem,
	type CalendarPenStroke,
	computeMobileFuzzyScore,
	createCalendarItem,
	deleteCalendarItem,
	extractSortedCafcaProjects,
	fetchAllDossiers,
	fetchCalendarTypes,
	fetchPlaceAutocomplete,
	isRealDossierSummary,
	type PlaceAutocompletePrediction,
	type StudioCalendarEvent,
	type StudioCalendarEventType,
	type StudioDossierSummary,
	type StudioTeamMember,
	updateCalendarItem,
	uploadCalendarAttachment,
} from '../api';
import { getEventTypeVisual, getMobileAgendaTypes } from '../agendaColors';
import { type DrivingTimeEstimate, getDrivingEstimateToAddress, getOfficeDrivingEstimateToAddress, getUserCurrentCoords, openDrivingNavigation, openNavigationAppPicker } from '../location';
import { type MobileThemePalette } from '../theme';
import { addMinutesToHHMM, CalendarDatePicker, ClockTimePicker, formatDutchDateDisplay, hhmmToMinutes } from './DateTimeClockPicker';
import { buildSketchSvgBase64, PenNotesModal, PenNotesPreview } from './PenNotesCanvas';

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
	defaultUnassigned?: boolean;
	defaultDateStr?: string;
	userId: string;
	domain: string;
	theme: MobileThemePalette;
	onClose: () => void;
	onSaved: (event: StudioCalendarEvent) => void;
	onDeleted?: (eventId: string) => void;
	onOpenDossier?: (dossierId: string) => void;
}

function normalizeModalEventType(raw?: string): StudioCalendarEventType {
	const cleaned = String(raw || '')
		.trim()
		.toLowerCase();
	if (cleaned === 'werkbon') return 'uitvoering';
	if (cleaned === 'afspraak') return 'bespreking';
	const available = getMobileAgendaTypes().filter((t) => t.id !== 'werkbon');
	if (available.some((t) => t.id === cleaned)) return cleaned as StudioCalendarEventType;
	return available[0]?.id || 'bespreking';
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
	defaultUnassigned = false,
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
	const [showTypePicker, setShowTypePicker] = useState(false);
	const [showTechPicker, setShowTechPicker] = useState(false);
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
	const [isUnassigned, setIsUnassigned] = useState<boolean>(Boolean(defaultUnassigned));
	const [attachments, setAttachments] = useState<CalendarAttachmentItem[]>([]);
	const [penStrokes, setPenStrokes] = useState<CalendarPenStroke[]>([]);
	const [uploadingPhoto, setUploadingPhoto] = useState<boolean>(false);
	const [showPenCanvas, setShowPenCanvas] = useState<boolean>(false);
	const [savingSketch, setSavingSketch] = useState<boolean>(false);
	const [typesRevision, setTypesRevision] = useState<number>(0);

	useEffect(() => {
		if (!visible) return;
		let cancelled = false;
		void fetchCalendarTypes(domain).then((types) => {
			if (!cancelled && types) {
				setTypesRevision((v) => v + 1);
			}
		});
		return () => {
			cancelled = true;
		};
	}, [visible, domain]);
	const [previewPhotoUrl, setPreviewPhotoUrl] = useState<string | null>(null);
	const [wbMaterials, setWbMaterials] = useState('');
	const [wbNotes, setWbNotes] = useState('');
	const [isCompleted, setIsCompleted] = useState<boolean>(false);

	const [saving, setSaving] = useState(false);
	const [deleting, setDeleting] = useState(false);
	const [errorMsg, setErrorMsg] = useState<string | null>(null);
	const [drivingEstimate, setDrivingEstimate] = useState<DrivingTimeEstimate | null>(null);
	const [officeEstimate, setOfficeEstimate] = useState<DrivingTimeEstimate | null>(null);
	const [locationPredictions, setLocationPredictions] = useState<PlaceAutocompletePrediction[]>([]);
	const [locationFocused, setLocationFocused] = useState(false);

	const currentSelfMember = useMemo(() => {
		const uidLower = (userId || '').trim().toLowerCase();
		const unameLower = (currentUserName || '').trim().toLowerCase();
		return (
			(uidLower ? teamMembers.find((m) => m.id.toLowerCase() === uidLower) : undefined) ||
			(unameLower ? teamMembers.find((m) => m.name.toLowerCase() === unameLower) : undefined) ||
			teamMembers.find((m) => Boolean(m.isCurrentUser)) ||
			(uidLower ? teamMembers.find((m) => m.email && m.email.toLowerCase() === uidLower) : undefined) ||
			teamMembers[0]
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
		let cancelled = false;
		const clean = location.trim();
		if (!visible || !locationFocused || clean.length < 2) {
			setLocationPredictions([]);
			return;
		}
		const timer = setTimeout(async () => {
			const preds = await fetchPlaceAutocomplete(clean, domain);
			if (!cancelled) {
				setLocationPredictions(preds);
			}
		}, 220);
		return () => {
			cancelled = true;
			clearTimeout(timer);
		};
	}, [visible, locationFocused, location, domain]);

	useEffect(() => {
		setErrorMsg(null);
		setShowDossierPicker(false);
		setShowProjectPicker(false);
		setShowTypePicker(false);
		setShowTechPicker(false);
		setLocationPredictions([]);
		setLocationFocused(false);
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
			const rawIds = [
				...(Array.isArray(event.werkbon?.technicianIds) ? event.werkbon!.technicianIds : []),
				...(Array.isArray(event.ownerIds) ? event.ownerIds : []),
				...(event.ownerId ? [event.ownerId] : []),
			];
			const rawNames = [
				...(Array.isArray(event.werkbon?.technicianNames) ? event.werkbon!.technicianNames : []),
				...(Array.isArray(event.ownerNames) ? event.ownerNames : []),
				...(event.ownerName
					? event.ownerName
							.split(',')
							.map((s) => s.trim())
							.filter(Boolean)
					: []),
			];
			const rawEmails = [
				...(Array.isArray(event.werkbon?.technicianEmails) ? event.werkbon!.technicianEmails : []),
				...(Array.isArray(event.ownerEmails) ? event.ownerEmails : []),
				...(event.ownerEmail ? [event.ownerEmail] : []),
			];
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
			const isEvUnassigned = Boolean(event.isUnassigned || (!event.ownerId && !event.ownerEmail && !(event.ownerIds || []).length));
			setIsUnassigned(isEvUnassigned);
			if (!isEvUnassigned && resolvedIds.length === 0 && currentSelfMember) {
				resolvedIds.push(currentSelfMember.id);
			}
			setSelectedTechIds(isEvUnassigned ? [] : resolvedIds);
			setAttachments(Array.isArray(event.attachments) ? event.attachments : []);
			const evStrokes = Array.isArray(event.penStrokes) ? event.penStrokes : [];
			setPenStrokes(evStrokes);
			setShowPenCanvas(false);
			setPreviewPhotoUrl(null);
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
			setIsUnassigned(Boolean(defaultUnassigned));
			setAttachments([]);
			setPenStrokes([]);
			setShowPenCanvas(false);
			setPreviewPhotoUrl(null);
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

	const handlePickPhoto = async (source: 'camera' | 'library') => {
		if (uploadingPhoto) return;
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
			setUploadingPhoto(true);
			const uploaded = await uploadCalendarAttachment(
				{
					base64: asset.base64!,
					name: asset.fileName || `werf-${Date.now()}.jpg`,
					mimeType: asset.mimeType || 'image/jpeg',
					dossierId: selectedDossierId || undefined,
					projectId: selectedProjectId && selectedProjectId !== 'all' ? selectedProjectId : undefined,
					eventDate: dateStr || undefined,
				},
				domain
			);
			setAttachments((prev) => [...prev, uploaded]);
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
			setPenStrokes(nextStrokes);
			let nextAttachments = attachments.filter((a) => a.kind !== 'sketch');

			if (nextStrokes.length > 0 || bgImage) {
				const svgBase64 = buildSketchSvgBase64(nextStrokes, theme.mode === 'dark' ? '#18181b' : '#ffffff', bgImage);
				if (svgBase64) {
					const uploadedSketch = await uploadCalendarAttachment(
						{
							base64: svgBase64,
							name: `schets-${Date.now()}.svg`,
							mimeType: 'image/svg+xml',
							kind: 'sketch',
							dossierId: selectedDossierId || undefined,
							projectId: selectedProjectId && selectedProjectId !== 'all' ? selectedProjectId : undefined,
							eventDate: dateStr || undefined,
						},
						domain
					);
					nextAttachments = [...nextAttachments, uploadedSketch];

					if (selectedDossierId) {
						void attachSketchToDossierTimeline(
							{
								dossierId: selectedDossierId,
								projectId: selectedProjectId || undefined,
								title: subject.trim() || event?.subject || 'Werfschets',
								attachment: uploadedSketch,
								actorName: currentUserName,
							},
							domain
						);
					}
				}
			}

			setAttachments(nextAttachments);

			// Direct koppelen aan bestaande bon / agenda-item (online én offline via queue)
			if (mode === 'view' && event?.id) {
				const targetsPayload = selectedDossierId ? [{ dossierId: selectedDossierId, projectId: selectedProjectId || undefined }] : undefined;
				const updated = await updateCalendarItem(
					{
						eventId: event.id,
						graphEventId: event.graphEventId,
						userId,
						penStrokes: nextStrokes,
						attachments: nextAttachments,
						...(targetsPayload ? { targets: targetsPayload } : {}),
						eventSnapshot: { ...event, penStrokes: nextStrokes, attachments: nextAttachments },
					},
					domain
				);
				onSaved({ ...updated, penStrokes: nextStrokes, attachments: nextAttachments });
			}

			setShowPenCanvas(false);
		} catch (err: any) {
			setErrorMsg(err?.message || 'Schets opslaan mislukt.');
		} finally {
			setSavingSketch(false);
		}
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
			const activeTechIds = isUnassigned ? [] : selectedTechIds.length > 0 ? selectedTechIds : currentSelfMember ? [currentSelfMember.id] : [];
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
						ownerId: isUnassigned ? '__unassigned__' : activeTechIds[0] || currentSelfMember?.id,
						technicianIds: activeTechIds,
						isUnassigned,
						checklist,
						attachments,
						penStrokes,
						isWerkbon,
						werkbon: werkbonPayload,
						targets: targetsPayload,
						eventSnapshot: { ...event, isQueued: targetQueued, isCompleted, deadlineAt, checklist, isUnassigned, attachments, penStrokes },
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
						ownerId: isUnassigned ? '__unassigned__' : activeTechIds[0] || currentSelfMember?.id,
						technicianIds: activeTechIds,
						isUnassigned,
						checklist,
						attachments,
						penStrokes,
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
		openDrivingNavigation(loc);
	};

	const availableEventTypes = useMemo(() => {
		void typesRevision;
		return getMobileAgendaTypes().filter((t) => t.id !== 'werkbon');
	}, [typesRevision]);
	const activeTypeDef = availableEventTypes.find((t) => t.id === eventType) || availableEventTypes[0] || { id: eventType, label: eventType };
	const activeTechList = isUnassigned ? [] : selectedTechIds.length > 0 ? selectedTechIds : currentSelfMember ? [currentSelfMember.id] : [];
	const syncBadgeLabel = isWerkbon ? (wbCode ? `Cafca: ${wbCode}` : 'Planning + Werkbon') : eventType === 'taak' && !taskSyncToOutlook ? 'Enkel voor mezelf' : 'Outlook-agenda';

	const renderCompactToggle = (checked: boolean) => (
		<View
			style={{
				width: 34,
				height: 19,
				borderRadius: 10,
				padding: 2,
				backgroundColor: checked ? theme.accent : theme.recessed,
				borderWidth: 1,
				borderColor: checked ? theme.accent : theme.border,
				justifyContent: 'center',
				alignItems: checked ? 'flex-end' : 'flex-start',
			}}
		>
			<View
				style={{
					width: 13,
					height: 13,
					borderRadius: 7,
					backgroundColor: checked ? theme.accentOnPrimary : theme.textMuted,
				}}
			/>
		</View>
	);

	return (
		<Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
			<View style={styles.backdrop}>
				<View style={[styles.sheet, { backgroundColor: theme.background, borderColor: theme.border }]}>
					{/* Clean Desktop-style Header: inline borderless title input + close button */}
					<View style={[styles.header, { backgroundColor: theme.background, borderBottomColor: theme.border, gap: 10 }]}>
						<View style={{ flex: 1 }}>
							<TextInput
								value={subject}
								onChangeText={setSubject}
								placeholder="Titel"
								placeholderTextColor={theme.textMuted}
								style={{
									fontSize: 17,
									fontWeight: '700',
									color: theme.text,
									paddingVertical: 4,
									paddingHorizontal: 0,
								}}
							/>
						</View>
						<TouchableOpacity activeOpacity={0.8} onPress={onClose} style={[styles.closeBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
							<X size={15} color={theme.text} strokeWidth={2.2} />
						</TouchableOpacity>
					</View>

					<ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
						{errorMsg && (
							<View style={[styles.errorBanner, { backgroundColor: 'rgba(239, 68, 68, 0.14)', borderColor: theme.accentRed }]}>
								<Text style={[styles.errorText, { color: theme.accentRed }]}>{errorMsg}</Text>
							</View>
						)}

						{/* Groep 1: Instellingen (Desktop label-links / control-rechts rijen, zonder losse cards) */}
						<View style={{ gap: 10 }}>
							{/* Type */}
							<View style={styles.desktopRow}>
								<Text style={[styles.desktopLabel, { color: theme.textMuted }]}>TYPE</Text>
								<TouchableOpacity
									activeOpacity={0.8}
									onPress={() => {
										void Haptics.selectionAsync().catch(() => {});
										setShowTypePicker((v) => !v);
										setShowDossierPicker(false);
										setShowProjectPicker(false);
										setShowTechPicker(false);
									}}
									style={[styles.desktopControlBtn, { backgroundColor: theme.card, borderColor: showTypePicker ? theme.accent : theme.border }]}
								>
									<View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
										<View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: getEventTypeVisual(isWerkbon ? 'werkbon' : eventType, theme).hex }} />
										<Text style={[styles.desktopControlText, { color: theme.text }]} numberOfLines={1}>
											{activeTypeDef.label}
										</Text>
									</View>
									{showTypePicker ? <ChevronUp size={14} color={theme.textMuted} /> : <ChevronDown size={14} color={theme.textMuted} />}
								</TouchableOpacity>
							</View>

							{showTypePicker && (
								<View style={[styles.pickerDropdown, { backgroundColor: theme.card, borderColor: theme.border }]}>
									{availableEventTypes.map((t) => {
										const active = eventType === t.id;
										const optVisual = getEventTypeVisual(t.id, theme);
										return (
											<TouchableOpacity
												key={t.id}
												activeOpacity={0.8}
												onPress={() => {
													void Haptics.selectionAsync().catch(() => {});
													setEventType(t.id);
													setShowTypePicker(false);
												}}
												style={[
													styles.pickerOption,
													{
														flexDirection: 'row',
														alignItems: 'center',
														justifyContent: 'space-between',
														backgroundColor: active ? optVisual.softBg : 'transparent',
														borderBottomColor: theme.border,
													},
												]}
											>
												<View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
													<View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: optVisual.hex }} />
													<Text style={[styles.desktopControlText, { color: active ? optVisual.textColor : theme.text }]}>{t.label}</Text>
												</View>
												{active && <Check size={14} color={optVisual.hex} strokeWidth={2.4} />}
											</TouchableOpacity>
										);
									})}
								</View>
							)}

							{/* Zichtbaarheid (enkel bij taak, net als Desktop) */}
							{eventType === 'taak' && (
								<View style={styles.desktopRow}>
									<Text style={[styles.desktopLabel, { color: theme.textMuted }]}>ZICHTBAARHEID</Text>
									<View style={[styles.desktopControlGroup, { flexDirection: 'row', gap: 6 }]}>
										{[
											{ sync: false, label: 'Alleen ik' },
											{ sync: true, label: 'Outlook' },
										].map((opt) => {
											const active = taskSyncToOutlook === opt.sync;
											return (
												<TouchableOpacity
													key={String(opt.sync)}
													activeOpacity={0.8}
													onPress={() => setTaskSyncToOutlook(opt.sync)}
													style={[
														styles.compactPill,
														{
															flex: 1,
															backgroundColor: active ? theme.accentSoft : theme.card,
															borderColor: active ? theme.accent : theme.border,
														},
													]}
												>
													<Text style={[styles.compactPillText, { color: active ? theme.accent : theme.textMuted }]}>{opt.label}</Text>
												</TouchableOpacity>
											);
										})}
									</View>
								</View>
							)}

							{/* Medewerkers */}
							<View style={styles.desktopRow}>
								<Text style={[styles.desktopLabel, { color: theme.textMuted }]}>MEDEWERKERS</Text>
								<TouchableOpacity
									activeOpacity={0.8}
									onPress={() => {
										void Haptics.selectionAsync().catch(() => {});
										setShowTechPicker((v) => !v);
										setShowTypePicker(false);
										setShowDossierPicker(false);
										setShowProjectPicker(false);
									}}
									style={[styles.desktopControlBtn, { backgroundColor: theme.card, borderColor: showTechPicker ? theme.accent : theme.border }]}
								>
									<Text style={[styles.desktopControlText, { color: isUnassigned ? theme.textMuted : theme.text }]} numberOfLines={1}>
										{isUnassigned
											? 'Niet toegewezen (Wachtrij)'
											: activeTechList
													.map((tid) => {
														const m = teamMembers.find((tm) => tm.id === tid);
														return m ? m.name.replace(/\b(?:crea[\s-]*accent|bvba|bv)\b/gi, '').trim() || m.name : currentUserName || tid;
													})
													.join(', ') ||
												currentUserName ||
												'Kies medewerker...'}
									</Text>
									{showTechPicker ? <ChevronUp size={14} color={theme.textMuted} /> : <ChevronDown size={14} color={theme.textMuted} />}
								</TouchableOpacity>
							</View>

							{showTechPicker && (
								<View style={[styles.pickerDropdown, { backgroundColor: theme.card, borderColor: theme.border }]}>
									{!isWerkbon && (
										<TouchableOpacity
											activeOpacity={0.8}
											onPress={() => {
												void Haptics.selectionAsync().catch(() => {});
												setIsUnassigned(true);
												setSelectedTechIds([]);
												setIsQueued(true);
												setShowTechPicker(false);
											}}
											style={[
												styles.pickerOption,
												{
													flexDirection: 'row',
													alignItems: 'center',
													justifyContent: 'space-between',
													backgroundColor: isUnassigned ? theme.accentSoft : 'transparent',
													borderBottomColor: theme.border,
												},
											]}
										>
											<Text style={[styles.desktopControlText, { color: isUnassigned ? theme.accent : theme.text }]}>Niet toegewezen (Wachtrij)</Text>
											{isUnassigned && <Check size={14} color={theme.accent} strokeWidth={2.4} />}
										</TouchableOpacity>
									)}
									{teamMembers.map((member) => {
										const cleanName = member.name.replace(/\b(?:crea[\s-]*accent|bvba|bv)\b/gi, '').trim() || member.name;
										const idx = activeTechList.indexOf(member.id);
										const isSelected = idx !== -1;
										const isDriver = idx === 0;
										return (
											<View
												key={member.id}
												style={[
													styles.pickerOption,
													{
														flexDirection: 'row',
														alignItems: 'center',
														justifyContent: 'space-between',
														backgroundColor: isSelected ? theme.accentSoft : 'transparent',
														borderBottomColor: theme.border,
														gap: 8,
													},
												]}
											>
												<TouchableOpacity
													activeOpacity={0.8}
													onPress={() => {
														void Haptics.selectionAsync().catch(() => {});
														setIsUnassigned(false);
														setSelectedTechIds((prev) => {
															const base = prev.length > 0 ? prev : currentSelfMember ? [currentSelfMember.id] : [];
															if (base.includes(member.id)) {
																return base.length > 1 ? base.filter((id) => id !== member.id) : base;
															}
															return [...base, member.id];
														});
													}}
													style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}
												>
													<View
														style={{
															width: 17,
															height: 17,
															borderRadius: 5,
															borderWidth: 1.5,
															alignItems: 'center',
															justifyContent: 'center',
															backgroundColor: isSelected ? theme.accent : 'transparent',
															borderColor: isSelected ? theme.accent : theme.border,
														}}
													>
														{isSelected && <Check size={11} color={theme.accentOnPrimary} strokeWidth={2.6} />}
													</View>
													<Text style={[styles.desktopControlText, { color: theme.text }]} numberOfLines={1}>
														{cleanName}
													</Text>
												</TouchableOpacity>

												{isWerkbon && isSelected && (
													<TouchableOpacity
														activeOpacity={0.8}
														onPress={() => {
															if (isDriver) return;
															void Haptics.selectionAsync().catch(() => {});
															setSelectedTechIds((prev) => {
																const base = prev.length > 0 ? prev : currentSelfMember ? [currentSelfMember.id] : [];
																return [member.id, ...base.filter((id) => id !== member.id)];
															});
														}}
														style={{
															flexDirection: 'row',
															alignItems: 'center',
															gap: 4,
															paddingHorizontal: 7,
															paddingVertical: 3,
															borderRadius: 6,
															backgroundColor: isDriver ? theme.accent : theme.recessed,
															borderWidth: isDriver ? 0 : 1,
															borderColor: theme.border,
														}}
													>
														{isDriver && <Car size={10} color={theme.accentOnPrimary} strokeWidth={2.2} />}
														<Text style={{ fontSize: 10, fontWeight: '700', color: isDriver ? theme.accentOnPrimary : theme.textMuted }}>
															{isDriver ? 'Chauffeur' : 'Maak chauffeur'}
														</Text>
													</TouchableOpacity>
												)}
											</View>
										);
									})}
								</View>
							)}

							{/* Dossier */}
							<View style={styles.desktopRow}>
								<View style={styles.desktopLabelWrap}>
									<Text style={[styles.desktopLabel, { color: theme.textMuted }]}>DOSSIER</Text>
									{selectedDossier && onOpenDossier && (
										<TouchableOpacity
											activeOpacity={0.8}
											onPress={() => {
												onClose();
												onOpenDossier(selectedDossier.id);
											}}
										>
											<Text style={{ fontSize: 10, fontWeight: '700', color: theme.accent }}>Open →</Text>
										</TouchableOpacity>
									)}
								</View>
								<TouchableOpacity
									activeOpacity={0.8}
									onPress={() => {
										setShowDossierPicker((v) => !v);
										setShowProjectPicker(false);
										setShowTypePicker(false);
										setShowTechPicker(false);
									}}
									style={[styles.desktopControlBtn, { backgroundColor: theme.card, borderColor: showDossierPicker ? theme.accent : theme.border }]}
								>
									<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
										<Folder size={13} color={selectedDossier ? theme.accent : theme.textMuted} strokeWidth={2.2} />
										<Text style={[styles.desktopControlText, { color: selectedDossier ? theme.text : theme.textMuted }]} numberOfLines={1}>
											{selectedDossier ? `${selectedDossier.dossierCode} · ${selectedDossier.name}` : 'Kies dossier...'}
										</Text>
									</View>
									{showDossierPicker ? <ChevronUp size={14} color={theme.textMuted} /> : <ChevronDown size={14} color={theme.textMuted} />}
								</TouchableOpacity>
							</View>

							{showDossierPicker && (
								<View style={[styles.pickerDropdown, { backgroundColor: theme.card, borderColor: theme.border }]}>
									<TextInput
										value={dossierSearch}
										onChangeText={setDossierSearch}
										placeholder="Zoek dossier..."
										placeholderTextColor={theme.textMuted}
										style={[styles.input, { backgroundColor: theme.recessed, color: theme.text, borderColor: theme.border }]}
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
												<Text style={[styles.pickerCode, { color: theme.accent }]}>Toon meer ({filteredDossiers.length - dossierRenderLimit} resterend)</Text>
											</TouchableOpacity>
										)}
									</ScrollView>
								</View>
							)}

							{/* Project */}
							<View style={styles.desktopRow}>
								<Text style={[styles.desktopLabel, { color: theme.textMuted }]}>PROJECT</Text>
								<TouchableOpacity
									activeOpacity={0.8}
									onPress={() => {
										setShowProjectPicker((v) => !v);
										setShowDossierPicker(false);
										setShowTypePicker(false);
										setShowTechPicker(false);
									}}
									style={[styles.desktopControlBtn, { backgroundColor: theme.card, borderColor: showProjectPicker ? theme.accent : theme.border }]}
								>
									<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
										<Folder size={13} color={selectedProject ? theme.accent : theme.textMuted} strokeWidth={2.2} />
										<Text style={[styles.desktopControlText, { color: selectedProject ? theme.text : theme.textMuted }]} numberOfLines={1}>
											{selectedProject ? `${selectedProject.projectCode || selectedProject.dossierCode} · ${selectedProject.name}` : 'Kies project...'}
										</Text>
									</View>
									{showProjectPicker ? <ChevronUp size={14} color={theme.textMuted} /> : <ChevronDown size={14} color={theme.textMuted} />}
								</TouchableOpacity>
							</View>

							{showProjectPicker && (
								<View style={[styles.pickerDropdown, { backgroundColor: theme.card, borderColor: theme.border }]}>
									<TextInput
										value={projectSearch}
										onChangeText={setProjectSearch}
										placeholder="Zoek project..."
										placeholderTextColor={theme.textMuted}
										style={[styles.input, { backgroundColor: theme.recessed, color: theme.text, borderColor: theme.border }]}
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
										{Boolean(selectedProjectId) && (
											<TouchableOpacity
												activeOpacity={0.8}
												onPress={() => {
													setSelectedProjectId('');
													setShowProjectPicker(false);
												}}
												style={[styles.pickerOption, { borderBottomColor: theme.border }]}
											>
												<Text style={[styles.pickerCode, { color: theme.textMuted }]}>Geen project</Text>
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
												<Text style={[styles.pickerCode, { color: theme.accent }]}>Toon meer ({filteredProjects.length - projectRenderLimit} resterend)</Text>
											</TouchableOpacity>
										)}
									</ScrollView>
								</View>
							)}

							{/* Locatie */}
							<View style={styles.desktopRow}>
								<View style={styles.desktopLabelWrap}>
									<Text style={[styles.desktopLabel, { color: theme.textMuted }]}>LOCATIE</Text>
									{selectedDossier?.address && location !== selectedDossier.address ? (
										<TouchableOpacity activeOpacity={0.8} onPress={() => setLocation(selectedDossier.address || '')}>
											<Text style={{ fontSize: 10, fontWeight: '700', color: theme.accent }}>Werfadres</Text>
										</TouchableOpacity>
									) : Boolean(location.trim()) ? (
										<TouchableOpacity
											activeOpacity={0.8}
											onPress={handleOpenMaps}
											onLongPress={() => location.trim() && openNavigationAppPicker(location.trim())}
											style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}
										>
											<MapPin size={10} color={theme.accent} strokeWidth={2.2} />
											<Text style={{ fontSize: 10, fontWeight: '700', color: theme.accent }}>Kaart</Text>
										</TouchableOpacity>
									) : null}
								</View>
								<TextInput
									value={location}
									onChangeText={(txt) => {
										setLocation(txt);
										setLocationFocused(true);
									}}
									placeholder=""
									placeholderTextColor={theme.textMuted}
									style={[styles.desktopControlInput, { backgroundColor: theme.card, color: theme.text, borderColor: theme.border }]}
								/>
							</View>

							{locationFocused && locationPredictions.length > 0 && (
								<View style={[styles.pickerDropdown, { backgroundColor: theme.card, borderColor: theme.border }]}>
									{locationPredictions.map((pred) => (
										<TouchableOpacity
											key={pred.placeId}
											activeOpacity={0.8}
											onPress={() => {
												void Haptics.selectionAsync().catch(() => {});
												setLocation(pred.description);
												setLocationPredictions([]);
												setLocationFocused(false);
											}}
											style={[styles.pickerOption, { flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomColor: theme.border }]}
										>
											<MapPin size={13} color={theme.accent} strokeWidth={2.2} />
											<Text style={[styles.desktopControlText, { color: theme.text, flex: 1 }]} numberOfLines={1}>
												{pred.description}
											</Text>
										</TouchableOpacity>
									))}
								</View>
							)}

							{drivingEstimate && (
								<TouchableOpacity
									activeOpacity={0.8}
									onPress={() => openDrivingNavigation(location)}
									onLongPress={() => openNavigationAppPicker(location)}
									style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 6, marginTop: -4 }}
								>
									<Car size={12} color={theme.accent} strokeWidth={2.2} />
									<Text style={{ fontSize: 11, color: theme.textMuted }} numberOfLines={1}>
										{drivingEstimate.detailLabel}
									</Text>
									<Text style={{ fontSize: 11, fontWeight: '700', color: theme.accent }}>Route →</Text>
								</TouchableOpacity>
							)}

							{/* Werkbon toggle (compacte Desktop-rij) */}
							<View style={styles.desktopRow}>
								<Text style={[styles.desktopLabel, { color: theme.textMuted }]}>WERKBON</Text>
								<View style={[styles.desktopControlGroup, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }]}>
									<TouchableOpacity
										activeOpacity={0.8}
										onPress={() => {
											void Haptics.selectionAsync().catch(() => {});
											setIsWerkbon((v) => !v);
										}}
										style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
									>
										{renderCompactToggle(isWerkbon)}
										<Text style={[styles.desktopControlText, { color: theme.text }]}>Cafca</Text>
									</TouchableOpacity>
									<View
										style={{
											paddingHorizontal: 7,
											paddingVertical: 2,
											borderRadius: 6,
											backgroundColor: isWerkbon ? theme.accentSoft : theme.card,
											borderWidth: 1,
											borderColor: isWerkbon ? theme.accentBorder : theme.border,
										}}
									>
										<Text style={{ fontSize: 10, fontWeight: '700', color: isWerkbon ? theme.accent : theme.textMuted }}>{syncBadgeLabel}</Text>
									</View>
								</View>
							</View>
						</View>

						{/* Groep 2: Planning (gescheiden door subtiele hairline border, net als Desktop) */}
						<View style={[styles.desktopSection, { borderTopColor: theme.border }]}>
							{/* Wachtrij */}
							<View style={styles.desktopRow}>
								<Text style={[styles.desktopLabel, { color: theme.textMuted }]}>WACHTRIJ</Text>
								<View style={[styles.desktopControlGroup, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]}>
									<TouchableOpacity
										activeOpacity={0.8}
										onPress={() => {
											void Haptics.selectionAsync().catch(() => {});
											setIsQueued((v) => !v);
											setActiveDateTimePicker('none');
										}}
										style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
									>
										{renderCompactToggle(isQueued)}
										<Text style={[styles.desktopControlText, { color: isQueued ? theme.accent : theme.textMuted }]}>{isQueued ? 'In wachtrij' : 'Ingepland'}</Text>
									</TouchableOpacity>
								</View>
							</View>

							{!isQueued && (
								<>
									{/* Hele dag */}
									<View style={styles.desktopRow}>
										<Text style={[styles.desktopLabel, { color: theme.textMuted }]}>HELE DAG</Text>
										<View style={[styles.desktopControlGroup, { flexDirection: 'row', alignItems: 'center' }]}>
											<TouchableOpacity
												activeOpacity={0.8}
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
												style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
											>
												{renderCompactToggle(!hasSpecificTime)}
											</TouchableOpacity>
										</View>
									</View>

									{/* Start */}
									<View style={styles.desktopRow}>
										<Text style={[styles.desktopLabel, { color: theme.textMuted }]}>START</Text>
										<View style={[styles.desktopControlGroup, { flexDirection: 'row', alignItems: 'center', gap: 6 }]}>
											<TouchableOpacity
												activeOpacity={0.8}
												onPress={() => {
													void Haptics.selectionAsync().catch(() => {});
													setActiveDateTimePicker((p) => (p === 'date' ? 'none' : 'date'));
												}}
												style={[
													styles.desktopControlBtn,
													{
														flex: 1.35,
														backgroundColor: activeDateTimePicker === 'date' ? theme.accentSoft : theme.card,
														borderColor: activeDateTimePicker === 'date' ? theme.accent : theme.border,
													},
												]}
											>
												<Calendar size={13} color={activeDateTimePicker === 'date' ? theme.accent : theme.textMuted} strokeWidth={2.2} />
												<Text style={[styles.desktopControlText, { color: activeDateTimePicker === 'date' ? theme.accent : theme.text }]} numberOfLines={1}>
													{formatDutchDateDisplay(dateStr)}
												</Text>
											</TouchableOpacity>

											{hasSpecificTime && (
												<TouchableOpacity
													activeOpacity={0.8}
													onPress={() => {
														void Haptics.selectionAsync().catch(() => {});
														setActiveDateTimePicker((p) => (p === 'start' ? 'none' : 'start'));
													}}
													style={[
														styles.desktopControlBtn,
														{
															flex: 0.85,
															backgroundColor: activeDateTimePicker === 'start' ? theme.accentSoft : theme.card,
															borderColor: activeDateTimePicker === 'start' ? theme.accent : theme.border,
														},
													]}
												>
													<Clock size={13} color={activeDateTimePicker === 'start' ? theme.accent : theme.textMuted} strokeWidth={2.2} />
													<Text style={[styles.desktopControlText, { color: activeDateTimePicker === 'start' ? theme.accent : theme.text }]}>{startTimeStr}</Text>
												</TouchableOpacity>
											)}
										</View>
									</View>

									{activeDateTimePicker === 'date' && (
										<CalendarDatePicker value={dateStr} onChange={(nextYmd) => setDateStr(nextYmd)} onDone={() => setActiveDateTimePicker('none')} theme={theme} />
									)}

									{activeDateTimePicker === 'start' && hasSpecificTime && (
										<ClockTimePicker
											label="STARTUUR KIEZEN"
											value={startTimeStr}
											onChange={(nextStart) => {
												const prevStartMins = hhmmToMinutes(startTimeStr);
												const prevEndMins = hhmmToMinutes(endTimeStr);
												const duration = Math.max(30, prevEndMins > prevStartMins ? prevEndMins - prevStartMins : 90);
												setStartTimeStr(nextStart);
												if (hhmmToMinutes(nextStart) >= prevEndMins) {
													const nextEnd = addMinutesToHHMM(nextStart, duration);
													setEndTimeStr(nextEnd);
													if (!wbHoursManuallyEdited) {
														setWbHours(String(Math.max(0.25, Math.round((duration / 60) * 100) / 100)));
													}
												} else if (!wbHoursManuallyEdited) {
													const diff = prevEndMins - hhmmToMinutes(nextStart);
													if (diff > 0) {
														setWbHours(String(Math.max(0.25, Math.round((diff / 60) * 100) / 100)));
													}
												}
											}}
											onDone={() => setActiveDateTimePicker('end')}
											theme={theme}
										/>
									)}

									{/* Einde */}
									{hasSpecificTime && (
										<View style={styles.desktopRow}>
											<Text style={[styles.desktopLabel, { color: theme.textMuted }]}>EIND</Text>
											<View style={[styles.desktopControlGroup, { flexDirection: 'row', alignItems: 'center', gap: 6 }]}>
												<TouchableOpacity
													activeOpacity={0.8}
													onPress={() => {
														void Haptics.selectionAsync().catch(() => {});
														setActiveDateTimePicker((p) => (p === 'end' ? 'none' : 'end'));
													}}
													style={[
														styles.desktopControlBtn,
														{
															flex: 1,
															backgroundColor: activeDateTimePicker === 'end' ? theme.accentSoft : theme.card,
															borderColor: activeDateTimePicker === 'end' ? theme.accent : theme.border,
														},
													]}
												>
													<Clock size={13} color={activeDateTimePicker === 'end' ? theme.accent : theme.textMuted} strokeWidth={2.2} />
													<Text style={[styles.desktopControlText, { color: activeDateTimePicker === 'end' ? theme.accent : theme.text }]}>{endTimeStr}</Text>
												</TouchableOpacity>
											</View>
										</View>
									)}

									{activeDateTimePicker === 'end' && hasSpecificTime && (
										<ClockTimePicker
											label="EINDUUR KIEZEN"
											value={endTimeStr}
											referenceStartValue={startTimeStr}
											isEndTime
											onChange={(nextEnd) => {
												setEndTimeStr(nextEnd);
												const diffMins = hhmmToMinutes(nextEnd) - hhmmToMinutes(startTimeStr);
												if (diffMins > 0 && !wbHoursManuallyEdited) {
													setWbHours(String(Math.max(0.25, Math.round((diffMins / 60) * 100) / 100)));
												}
											}}
											onDone={() => setActiveDateTimePicker('none')}
											theme={theme}
										/>
									)}
								</>
							)}

							{/* Deadline */}
							<View style={styles.desktopRow}>
								<Text style={[styles.desktopLabel, { color: theme.textMuted }]}>DEADLINE</Text>
								<View style={[styles.desktopControlGroup, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }]}>
									<TouchableOpacity
										activeOpacity={0.8}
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
									>
										{renderCompactToggle(hasDeadline)}
									</TouchableOpacity>
									{hasDeadline && (
										<TouchableOpacity
											activeOpacity={0.8}
											onPress={() => {
												void Haptics.selectionAsync().catch(() => {});
												setActiveDateTimePicker((p) => (p === 'deadline' ? 'none' : 'deadline'));
											}}
											style={[
												styles.desktopControlBtn,
												{
													flex: 1,
													backgroundColor: activeDateTimePicker === 'deadline' ? theme.accentSoft : theme.card,
													borderColor: activeDateTimePicker === 'deadline' ? theme.accent : theme.border,
												},
											]}
										>
											<Calendar size={13} color={theme.accent} strokeWidth={2.2} />
											<Text style={[styles.desktopControlText, { color: theme.accent }]} numberOfLines={1}>
												{formatDutchDateDisplay(deadlineDateStr || dateStr)}
											</Text>
										</TouchableOpacity>
									)}
								</View>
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

						{/* Groep 3: Werkbon details (compact & rustig, enkel wanneer werkbon aan staat) */}
						{isWerkbon && (
							<View style={[styles.desktopSection, { borderTopColor: theme.border }]}>
								<View style={styles.desktopRow}>
									<Text style={[styles.desktopLabel, { color: theme.textMuted }]}>UREN / KM</Text>
									<View style={[styles.desktopControlGroup, { flexDirection: 'row', alignItems: 'center', gap: 6 }]}>
										<TouchableOpacity
											activeOpacity={0.8}
											onPress={() => {
												void Haptics.selectionAsync().catch(() => {});
												setWbHoursManuallyEdited(true);
												const cur = Math.max(0.25, Number(String(wbHours || '0').replace(',', '.')) || 0);
												const next = Math.max(0.25, Math.round((cur - 0.25) * 100) / 100);
												setWbHours(String(next));
											}}
											style={[styles.stepBtn, { backgroundColor: theme.card, borderColor: theme.border }]}
										>
											<Text style={{ fontSize: 12, fontWeight: '700', color: theme.text }}>-</Text>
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
											style={[styles.desktopControlInput, { flex: 0.7, textAlign: 'center', backgroundColor: theme.card, color: theme.text, borderColor: theme.border }]}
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
											style={[styles.stepBtn, { backgroundColor: theme.card, borderColor: theme.border }]}
										>
											<Text style={{ fontSize: 12, fontWeight: '700', color: theme.accent }}>+</Text>
										</TouchableOpacity>
										<TextInput
											value={wbDistanceKm}
											onChangeText={(txt) => {
												setWbDistanceManuallyEdited(true);
												setWbDistanceKm(txt);
											}}
											keyboardType="numeric"
											placeholder={officeEstimate ? `${officeEstimate.distanceKm} km` : 'km'}
											placeholderTextColor={theme.textMuted}
											style={[styles.desktopControlInput, { flex: 1, backgroundColor: theme.card, color: theme.text, borderColor: theme.border }]}
										/>
									</View>
								</View>

								{mode === 'view' && (
									<View style={styles.desktopRow}>
										<Text style={[styles.desktopLabel, { color: theme.textMuted }]}>STATUS</Text>
										<View style={[styles.desktopControlGroup, { flexDirection: 'row', alignItems: 'center' }]}>
											<TouchableOpacity
												activeOpacity={0.8}
												onPress={() => {
													void Haptics.selectionAsync().catch(() => {});
													setIsCompleted((v) => !v);
												}}
												style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
											>
												<View
													style={{
														width: 18,
														height: 18,
														borderRadius: 5,
														borderWidth: 1.5,
														alignItems: 'center',
														justifyContent: 'center',
														backgroundColor: isCompleted ? theme.accent : 'transparent',
														borderColor: isCompleted ? theme.accent : theme.border,
													}}
												>
													{isCompleted && <Check size={11} color={theme.accentOnPrimary} strokeWidth={2.8} />}
												</View>
												<Text style={[styles.desktopControlText, { color: isCompleted ? theme.accent : theme.text }]}>Afgewerkt</Text>
											</TouchableOpacity>
										</View>
									</View>
								)}

								{Boolean(event?.werkbon?.travelMemo || event?.werkbon?.outboundTravelMinutes || event?.werkbon?.returnTravelMinutes) && (
									<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 2 }}>
										<Car size={12} color={theme.accent} strokeWidth={2.2} />
										<Text style={{ fontSize: 11, color: theme.textMuted, flex: 1 }}>
											{event?.werkbon?.travelMemo ||
												`Heenrit: ${event?.werkbon?.outboundTravelMinutes || 0} min${event?.werkbon?.returnTravelMinutes ? ` · Terugrit: ${event.werkbon.returnTravelMinutes} min` : ''}`}
										</Text>
									</View>
								)}
							</View>
						)}

						{/* Groep 4: To-do lijst, Foto's, Pen-notities & Notities */}
						{(isWerkbon || isQueued || eventType === 'taak' || eventType === 'uitvoering' || /programmatie/i.test(String(eventType || '')) || checklist.length > 0) && (
							<View style={[styles.desktopSection, { borderTopColor: theme.border }]}>
								<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
									<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
										<ListChecks size={13} color={theme.accent} strokeWidth={2.2} />
										<Text style={[styles.desktopLabel, { color: theme.textMuted }]}>TO-DO LIJST</Text>
									</View>
									{checklist.length > 0 && (
										<Text style={{ fontSize: 10, fontWeight: '700', color: theme.textMuted }}>
											{checklist.filter((c) => c.done).length}/{checklist.length}
										</Text>
									)}
								</View>

								<View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
									<TextInput
										value={draftChecklistText}
										onChangeText={setDraftChecklistText}
										onSubmitEditing={handleAddChecklistItem}
										placeholder="Nieuw to-do punt toevoegen..."
										placeholderTextColor={theme.textMuted}
										returnKeyType="done"
										style={[styles.desktopControlInput, { flex: 1, backgroundColor: theme.card, color: theme.text, borderColor: theme.border }]}
									/>
									<TouchableOpacity
										activeOpacity={0.8}
										onPress={handleAddChecklistItem}
										disabled={!draftChecklistText.trim()}
										style={{
											width: 34,
											height: 34,
											borderRadius: 8,
											alignItems: 'center',
											justifyContent: 'center',
											backgroundColor: draftChecklistText.trim() ? theme.accent : theme.card,
											borderWidth: 1,
											borderColor: draftChecklistText.trim() ? theme.accent : theme.border,
										}}
									>
										<Plus size={15} color={draftChecklistText.trim() ? theme.accentOnPrimary : theme.textMuted} strokeWidth={2.4} />
									</TouchableOpacity>
								</View>

								{checklist.length > 0 && (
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
													paddingVertical: 7,
													borderRadius: 8,
													borderWidth: 1,
													backgroundColor: theme.card,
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
													style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}
												>
													<View
														style={{
															width: 17,
															height: 17,
															borderRadius: 5,
															borderWidth: 1.5,
															alignItems: 'center',
															justifyContent: 'center',
															backgroundColor: item.done ? theme.accent : 'transparent',
															borderColor: item.done ? theme.accent : theme.border,
														}}
													>
														{item.done && <Check size={10} color={theme.accentOnPrimary} strokeWidth={2.8} />}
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
													style={{ padding: 3 }}
												>
													<Trash2 size={13} color={theme.textMuted} strokeWidth={2.1} />
												</TouchableOpacity>
											</View>
										))}
									</View>
								)}
							</View>
						)}

						{/* Foto's (Camera & Galerij) */}
						<View style={[styles.desktopSection, { borderTopColor: theme.border }]}>
							<View style={styles.desktopRow}>
								<Text style={[styles.desktopLabel, { color: theme.textMuted }]}>FOTO&apos;S</Text>
								<View style={[styles.desktopControlGroup, { flexDirection: 'row', alignItems: 'center', gap: 8 }]}>
									<TouchableOpacity
										activeOpacity={0.8}
										disabled={uploadingPhoto}
										onPress={() => void handlePickPhoto('camera')}
										style={[styles.desktopControlBtn, { flex: 1, backgroundColor: theme.card, borderColor: theme.border }]}
									>
										<Camera size={13} color={theme.accent} strokeWidth={2.2} />
										<Text style={[styles.desktopControlText, { color: theme.text }]}>Camera</Text>
									</TouchableOpacity>
									<TouchableOpacity
										activeOpacity={0.8}
										disabled={uploadingPhoto}
										onPress={() => void handlePickPhoto('library')}
										style={[styles.desktopControlBtn, { flex: 1, backgroundColor: theme.card, borderColor: theme.border }]}
									>
										<ImageIcon size={13} color={theme.accent} strokeWidth={2.2} />
										<Text style={[styles.desktopControlText, { color: theme.text }]}>Galerij</Text>
									</TouchableOpacity>
									{uploadingPhoto && <ActivityIndicator size="small" color={theme.accent} />}
								</View>
							</View>

							{attachments.length > 0 && (
								<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingTop: 4 }}>
									{attachments.map((att) => {
										const isSketch = att.kind === 'sketch' || /\.svg(\?|$)/i.test(att.url) || String(att.mimeType || '').includes('svg');
										return (
											<View key={att.id} style={{ position: 'relative' }}>
												<TouchableOpacity
													activeOpacity={0.85}
													onPress={() => {
														if (isSketch) {
															setShowPenCanvas(true);
														} else {
															setPreviewPhotoUrl(att.url);
														}
													}}
													style={{
														width: 68,
														height: 68,
														borderRadius: 9,
														overflow: 'hidden',
														borderWidth: 1,
														borderColor: theme.border,
														backgroundColor: theme.card,
														alignItems: 'center',
														justifyContent: 'center',
													}}
												>
													{isSketch ? (
														<View style={{ alignItems: 'center', justifyContent: 'center', gap: 4 }}>
															<PenTool size={18} color={theme.accent} strokeWidth={2.1} />
															<Text style={{ fontSize: 10, fontWeight: '700', color: theme.textMuted }}>Schets</Text>
														</View>
													) : (
														<Image source={{ uri: att.url }} style={{ width: 68, height: 68 }} resizeMode="cover" />
													)}
												</TouchableOpacity>
												<TouchableOpacity
													activeOpacity={0.8}
													onPress={() => setAttachments((prev) => prev.filter((a) => a.id !== att.id))}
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
										);
									})}
								</ScrollView>
							)}
						</View>

						{/* Schets / Pen-notities (Fullscreen niet-scrollbaar canvas) */}
						<View style={[styles.desktopSection, { borderTopColor: theme.border }]}>
							<View style={styles.desktopRow}>
								<Text style={[styles.desktopLabel, { color: theme.textMuted }]}>SCHETS</Text>
								<TouchableOpacity
									activeOpacity={0.8}
									onPress={() => {
										void Haptics.selectionAsync().catch(() => {});
										setShowPenCanvas(true);
									}}
									style={[
										styles.desktopControlBtn,
										{ backgroundColor: penStrokes.length > 0 ? theme.accentSoft : theme.card, borderColor: penStrokes.length > 0 ? theme.accent : theme.border },
									]}
								>
									<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
										<PenTool size={13} color={penStrokes.length > 0 ? theme.accent : theme.textMuted} strokeWidth={2.2} />
										<Text style={[styles.desktopControlText, { color: penStrokes.length > 0 ? theme.accent : theme.text }]}>
											{penStrokes.length > 0 ? `Schets bewerken (${penStrokes.length})` : 'Schetsen'}
										</Text>
									</View>
								</TouchableOpacity>
							</View>

							{penStrokes.length > 0 && <PenNotesPreview strokes={penStrokes} theme={theme} height={110} onPress={() => setShowPenCanvas(true)} />}

							<PenNotesModal
								visible={showPenCanvas}
								initialStrokes={penStrokes}
								theme={theme}
								saving={savingSketch}
								onDiscard={() => setShowPenCanvas(false)}
								onSave={handleSaveSketch}
							/>
						</View>

						{/* Notities */}
						<View style={[styles.desktopSection, { borderTopColor: theme.border }]}>
							<Text style={[styles.desktopLabel, { color: theme.textMuted }]}>NOTITIES</Text>
							<TextInput
								value={bodyText}
								onChangeText={setBodyText}
								placeholder="Extra werfinstructies, contactpersoon, benodigd materiaal..."
								placeholderTextColor={theme.textMuted}
								multiline
								style={[styles.input, styles.textArea, { backgroundColor: theme.card, color: theme.text, borderColor: theme.border }]}
							/>
						</View>
					</ScrollView>

					{/* Vaste Footer (net als Desktop modal footer) */}
					<View style={[styles.stickyFooter, { backgroundColor: theme.background, borderTopColor: theme.border }]}>
						<View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
							{mode === 'view' && event?.id && (
								<TouchableOpacity activeOpacity={0.85} onPress={handleDelete} disabled={deleting} style={[styles.footerIconBtn, { borderColor: theme.accentRed }]}>
									{deleting ? <ActivityIndicator size="small" color={theme.accentRed} /> : <Trash2 size={15} color={theme.accentRed} strokeWidth={2.2} />}
								</TouchableOpacity>
							)}
							{mode === 'view' && event?.id && !event.isQueued && !isQueued && (
								<TouchableOpacity
									activeOpacity={0.85}
									onPress={() => void handleSave(true)}
									disabled={saving}
									style={[styles.footerTextBtn, { backgroundColor: theme.card, borderColor: theme.border }]}
								>
									<Text style={{ fontSize: 12, fontWeight: '700', color: theme.textMuted }}>Wachtrij</Text>
								</TouchableOpacity>
							)}
						</View>

						<View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
							<TouchableOpacity activeOpacity={0.8} onPress={onClose} style={[styles.footerTextBtn, { backgroundColor: theme.card, borderColor: theme.border }]}>
								<Text style={{ fontSize: 12, fontWeight: '700', color: theme.text }}>Annuleren</Text>
							</TouchableOpacity>
							<TouchableOpacity activeOpacity={0.85} onPress={() => void handleSave()} disabled={saving} style={[styles.footerPrimaryBtn, { backgroundColor: theme.accent }]}>
								{saving ? (
									<ActivityIndicator size="small" color="#090b09" />
								) : (
									<Text style={{ fontSize: 12, fontWeight: '800', color: theme.accentOnPrimary }}>{mode === 'create' ? (isQueued ? 'In wachtrij' : 'Opslaan') : 'Opslaan'}</Text>
								)}
							</TouchableOpacity>
						</View>
					</View>
				</View>
			</View>

			{/* Fullscreen Foto Preview */}
			<Modal visible={Boolean(previewPhotoUrl)} transparent animationType="fade" onRequestClose={() => setPreviewPhotoUrl(null)}>
				<TouchableOpacity
					activeOpacity={1}
					onPress={() => setPreviewPhotoUrl(null)}
					style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.9)', justifyContent: 'center', alignItems: 'center', padding: 16 }}
				>
					{previewPhotoUrl && <Image source={{ uri: previewPhotoUrl }} style={{ width: '100%', height: '80%' }} resizeMode="contain" />}
				</TouchableOpacity>
			</Modal>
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
	desktopRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 12,
	},
	desktopLabelWrap: {
		width: 98,
		gap: 2,
	},
	desktopLabel: {
		width: 98,
		fontSize: 10,
		fontWeight: '700',
		letterSpacing: 0.7,
	},
	desktopControlBtn: {
		flex: 1,
		height: 36,
		borderRadius: 9,
		borderWidth: 1,
		paddingHorizontal: 10,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 6,
	},
	desktopControlGroup: {
		flex: 1,
	},
	desktopControlText: {
		fontSize: 12,
		fontWeight: '600',
		flexShrink: 1,
	},
	desktopControlInput: {
		flex: 1,
		height: 36,
		borderRadius: 9,
		borderWidth: 1,
		paddingHorizontal: 10,
		fontSize: 12,
		fontWeight: '600',
	},
	desktopSection: {
		borderTopWidth: 1,
		paddingTop: 12,
		gap: 10,
	},
	compactPill: {
		height: 34,
		borderRadius: 9,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 10,
	},
	compactPillText: {
		fontSize: 12,
		fontWeight: '600',
	},
	stepBtn: {
		width: 30,
		height: 36,
		borderRadius: 9,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	stickyFooter: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 16,
		paddingVertical: 12,
		borderTopWidth: 1,
	},
	footerIconBtn: {
		width: 36,
		height: 36,
		borderRadius: 9,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	footerTextBtn: {
		height: 36,
		paddingHorizontal: 14,
		borderRadius: 9,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	footerPrimaryBtn: {
		height: 36,
		paddingHorizontal: 18,
		borderRadius: 9,
		alignItems: 'center',
		justifyContent: 'center',
	},
});
