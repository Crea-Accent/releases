/** @format */

import * as Haptics from 'expo-haptics';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Modal, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Circle, Svg } from 'react-native-svg';
import {
	computeFuzzySearchScore,
	fetchAllDossiers,
	fetchCafcaOrderDetail,
	fetchDossierBestellingen,
	fetchDossierDetail,
	fetchDossierOfferteLines,
	fetchDossierPlannerStats,
	logDossierTimelineUpdate,
	printCafcaProjectLabel,
	type CafcaOrderLineDetail,
	type DossierCafcaOrderItem,
	type DossierEstimateLineItem,
	type DossierPlannerStats,
	type StudioDossierDetail,
	type StudioDossierSummary,
	type StudioProjectSummary,
} from '../api';
import { Check, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, Layers, Mail, MapPin, Plus, RefreshCw, Search, Ticket, User, X } from '../icons';
import { openDrivingNavigation, openNavigationAppPicker } from '../location';
import { type MobileMetadata } from '../metadata';
import { type MobileThemePalette } from '../theme';
import { MobileDevHeaderButton } from '../components/MobileDebugOverlay';
import { MobileSiteProgressView } from '../components/MobileSiteProgressView';

interface DossiersScreenProps {
	metadata: MobileMetadata;
	theme: MobileThemePalette;
	active?: boolean;
	openDossierTarget?: { id?: string; code?: string; nonce: number } | null;
	onOpenAccount?: () => void;
}

function DossierProgressRing({
	pct,
	color,
	trackColor,
	textColor,
	size = 44,
	strokeWidth = 4.5,
}: {
	pct: number;
	color: string;
	trackColor: string;
	textColor: string;
	size?: number;
	strokeWidth?: number;
}) {
	const clamped = Math.min(100, Math.max(0, Number.isFinite(pct) ? pct : 0));
	const radius = (size - strokeWidth) / 2;
	const circumference = 2 * Math.PI * radius;
	const offset = circumference - (clamped / 100) * circumference;
	return (
		<View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
			<Svg width={size} height={size} style={{ transform: [{ rotate: '-90deg' }] }}>
				<Circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={trackColor} strokeWidth={strokeWidth} />
				<Circle
					cx={size / 2}
					cy={size / 2}
					r={radius}
					fill="none"
					stroke={color}
					strokeWidth={strokeWidth}
					strokeLinecap="round"
					strokeDasharray={`${circumference} ${circumference}`}
					strokeDashoffset={offset}
				/>
			</Svg>
			<Text style={{ position: 'absolute', fontSize: 10, fontWeight: '800', color: textColor }}>{Math.round(clamped)}%</Text>
		</View>
	);
}

function getInitials(name?: string): string {
	const clean = String(name || '').trim();
	if (!clean) return 'CA';
	const parts = clean.split(/\s+/).filter(Boolean);
	if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
	return clean.slice(0, 2).toUpperCase();
}

type DossierTabId = 'overview' | 'statistiek' | 'offerte' | 'projecten' | 'bestelbonnen' | 'subdossiers' | 'programmatie' | 'mails' | 'timeline' | 'werkbonnen';

const PROGRAMMATIE_PLATFORMS = [
	{ id: 'duotecno', label: 'Duotecno' },
	{ id: 'niko', label: 'Niko Home Control' },
	{ id: 'siemens', label: 'Siemens LOGO!' },
	{ id: 'dali', label: 'DALI' },
	{ id: 'casambi', label: 'Casambi' },
] as const;

function isProgrammatieEvent(ev: { category?: string; title?: string; description?: string; metadata?: Record<string, any> }): boolean {
	const text = `${ev.title || ''} ${ev.description || ''} ${ev.metadata?.fileName || ''} ${ev.metadata?.relativePath || ''}`.toLowerCase();
	const ext = String(ev.metadata?.fileExt || '').toLowerCase();
	return (
		ev.category === 'duotecno' ||
		/\b(programmati|duotecno|progmulti|duotecno_def|niko|nhc|siemens|logo!?|dali|dali-2|dali2|dt13-dal|casambi)\b/i.test(text) ||
		/\.(duotecno|nhc2?|lsc|lld|cproj|casambi)$/i.test(ext)
	);
}

function classifyProgrammatiePlatform(ev: { title?: string; description?: string; metadata?: Record<string, any> }): (typeof PROGRAMMATIE_PLATFORMS)[number]['id'] {
	const text = `${ev.title || ''} ${ev.description || ''} ${ev.metadata?.fileName || ''} ${ev.metadata?.relativePath || ''}`.toLowerCase();
	const ext = String(ev.metadata?.fileExt || '').toLowerCase();
	if (/\.(cproj|casambi)$/i.test(ext) || /\bcasambi\b/i.test(text)) return 'casambi';
	if (/\b(dali|dali-2|dali2|dt13-dal|ecg)\b/i.test(text)) return 'dali';
	if (/\.(lsc|lld)$/i.test(ext) || /\b(siemens|logo!?)\b/i.test(text)) return 'siemens';
	if (/\.(nhc2?)$/i.test(ext) || /\b(niko|nhc|home\s*control)\b/i.test(text)) return 'niko';
	return 'duotecno';
}

const DOSSIER_STAGES = [
	{ key: 'lead', label: 'Lead', pct: 6, color: '#94a3b8' },
	{ key: 'opmaak', label: 'Opmaak', pct: 12, color: '#38bdf8' },
	{ key: 'controle', label: 'Controle', pct: 18, color: '#0ea5e9' },
	{ key: 'indienen', label: 'Indienen', pct: 24, color: '#06b6d4' },
	{ key: 'aanvraag', label: 'Aanvraag', pct: 30, color: '#f59e0b' },
	{ key: 'goedgekeurd', label: 'Goedgekeurd', pct: 38, color: '#10b981' },
	{ key: 'voorbereiding', label: 'Voorbereiding', pct: 44, color: '#14b8a6' },
	{ key: 'bestelling', label: 'Bestelling', pct: 50, color: '#3b82f6' },
	{ key: 'in_te_plannen', label: 'In te plannen', pct: 56, color: '#8b5cf6' },
	{ key: 'ingepland', label: 'Ingepland', pct: 62, color: '#7c3aed' },
	{ key: 'ruwbouw', label: 'Ruwbouw', pct: 68, color: '#f97316' },
	{ key: 'afwerking', label: 'Afwerking', pct: 74, color: '#eab308' },
	{ key: 'keuring', label: 'Keuring', pct: 80, color: '#a855f7' },
	{ key: 'programmatie', label: 'Programmatie', pct: 88, color: '#6366f1' },
	{ key: 'nazorg', label: 'Nazorg', pct: 94, color: '#ec4899' },
	{ key: 'opgeleverd', label: 'Opgeleverd', pct: 100, color: '#22c55e' },
] as const;

type DossierStageKey = (typeof DOSSIER_STAGES)[number]['key'];

function resolveStageInfo(status?: string) {
	const s = String(status || '').toLowerCase();
	let idx = 0;
	if (s === 'opgeleverd' || s === 'oplevering' || s === 'afgerond') idx = 15;
	else if (s === 'nazorg' || s === 'aftercare' || s === 'service') idx = 14;
	else if (s === 'programmatie' || s === 'programmation') idx = 13;
	else if (s === 'keuring') idx = 12;
	else if (s === 'afwerking' || s === 'finish') idx = 11;
	else if (s === 'ruwbouw' || s === 'uitvoering') idx = 10;
	else if (s === 'ingepland') idx = 9;
	else if (s === 'in_te_plannen' || s === 'te_plannen') idx = 8;
	else if (s === 'bestelling' || s === 'bestellingsfase') idx = 7;
	else if (s === 'voorbereiding' || s === 'werkvoorbereiding') idx = 6;
	else if (s === 'goedgekeurd' || s === 'approved') idx = 5;
	else if (s === 'aanvraag' || s === 'offerte') idx = 4;
	else if (s === 'indienen') idx = 3;
	else if (s === 'controle') idx = 2;
	else if (s === 'opmaak' || s === 'ontwerp' || s === 'studie' || s === 'active') idx = 1;
	return { index: idx, stage: DOSSIER_STAGES[idx] || DOSSIER_STAGES[0] };
}

function isDossierLead(d: StudioDossierSummary): boolean {
	return (d.projects?.length || 0) === 0 && (d.offertes?.length || 0) === 0;
}

function getEffectiveDossierStatus(d: StudioDossierSummary): string | undefined {
	if (isDossierLead(d) && resolveStageInfo(d.status).stage.key === 'aanvraag') return 'lead';
	return d.status;
}

function resolveDossierTypeKey(d: StudioDossierSummary): string {
	const raw = String(d.dossierType || '')
		.trim()
		.toLowerCase();
	if (raw === 'appartement' || raw === 'apartment') return 'appartement';
	if ((d.projects?.length || 0) > 1 || /\b(app|appartement|residentie|park)\b/i.test(String(d.name || ''))) {
		return raw || 'appartement';
	}
	return raw;
}

function formatDossierTypeLabel(raw?: string): string {
	const s = String(raw || '')
		.trim()
		.toLowerCase();
	if (!s) return '';
	if (s === 'woning' || s === 'residential' || s === 'house') return 'Woning';
	if (s === 'appartement' || s === 'apartment') return 'Appartement';
	if (s === 'bedrijf' || s === 'commercial' || s === 'kantoor') return 'Bedrijf';
	if (s === 'nieuwbouw') return 'Nieuwbouw';
	if (s === 'renovatie') return 'Renovatie';
	return raw || '';
}

function cleanProjectCardTitle(project: StudioProjectSummary, dossier: StudioDossierSummary): string {
	const raw = String(project.name || '').trim();
	const dosName = String(dossier.name || '').trim();
	if (dosName && raw.toLowerCase().startsWith(dosName.toLowerCase())) {
		const stripped = raw
			.slice(dosName.length)
			.replace(/^[\s—–-]+/, '')
			.trim();
		if (stripped) return stripped;
	}
	return project.subdossierLabel || raw || project.projectCode || '';
}

function formatShortDate(iso?: string): string {
	if (!iso) return '';
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return '';
	return d.toLocaleDateString('nl-BE', { day: '2-digit', month: '2-digit', year: '2-digit' });
}

export function DossiersScreen({ metadata, theme, active = true, openDossierTarget, onOpenAccount }: DossiersScreenProps) {
	const [loading, setLoading] = useState(true);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [refreshing, setRefreshing] = useState(false);
	const [dossiers, setDossiers] = useState<StudioDossierSummary[]>([]);
	const [search, setSearch] = useState('');
	const [debouncedSearch, setDebouncedSearch] = useState('');
	const [stageFilter, setStageFilter] = useState<'all' | DossierStageKey>('all');

	// Detail workspace state
	const [selectedDossier, setSelectedDossier] = useState<StudioDossierSummary | null>(null);
	const [detail, setDetail] = useState<StudioDossierDetail | null>(null);
	const [detailLoading, setDetailLoading] = useState(false);
	const [activeTab, setActiveTab] = useState<DossierTabId>('overview');
	const [tabMenuOpen, setTabMenuOpen] = useState(false);
	const [selectedProjectId, setSelectedProjectId] = useState<string>('all');
	const [expandedMailId, setExpandedMailId] = useState<string | null>(null);
	const [timelineNote, setTimelineNote] = useState('');
	const [savingNote, setSavingNote] = useState(false);
	const [labelModalOpen, setLabelModalOpen] = useState(false);
	const [labelProjectCode, setLabelProjectCode] = useState('');
	const [labelCopies, setLabelCopies] = useState(1);
	const [printingLabel, setPrintingLabel] = useState(false);
	const [labelFeedback, setLabelFeedback] = useState<{ ok: boolean; text: string } | null>(null);
	const [tabSearch, setTabSearch] = useState('');
	const [expandedOfferteCode, setExpandedOfferteCode] = useState<string | null>(null);
	const [offerteLinesByCode, setOfferteLinesByCode] = useState<Record<string, DossierEstimateLineItem[]>>({});
	const [loadingOfferteCode, setLoadingOfferteCode] = useState<string | null>(null);
	const [dossierOrders, setDossierOrders] = useState<DossierCafcaOrderItem[]>([]);
	const [loadingDossierOrders, setLoadingDossierOrders] = useState(false);
	const [orderStatusFilter, setOrderStatusFilter] = useState<'all' | 'open' | 'overdue' | 'delivered'>('all');
	const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
	const [orderLinesByOrderId, setOrderLinesByOrderId] = useState<Record<string, CafcaOrderLineDetail[]>>({});
	const [loadingOrderId, setLoadingOrderId] = useState<string | null>(null);
	const [plannerStats, setPlannerStats] = useState<DossierPlannerStats | null>(null);

	const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const baseDossiersRef = useRef<StudioDossierSummary[]>([]);
	const searchCacheRef = useRef<Map<string, { items: StudioDossierSummary[]; at: number }>>(new Map());
	const requestSeqRef = useRef(0);

	useEffect(() => {
		if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
		searchTimerRef.current = setTimeout(() => {
			setDebouncedSearch(search.trim());
		}, 320);
		return () => {
			if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
		};
	}, [search]);

	const loadDossiers = useCallback(
		async (query: string, force = false) => {
			const clean = query.trim().toLowerCase();
			const cacheKey = clean;
			const now = Date.now();
			const CACHE_TTL_MS = 5 * 60 * 1000;

			if (!force) {
				if (clean.length === 1 && baseDossiersRef.current.length > 0) {
					setDossiers(baseDossiersRef.current);
					setLoading(false);
					return;
				}
				const cached = searchCacheRef.current.get(cacheKey);
				if (cached && now - cached.at < CACHE_TTL_MS) {
					setDossiers(cached.items);
					setLoading(false);
					setRefreshing(false);
					return;
				}
			} else {
				searchCacheRef.current.clear();
			}

			const seq = ++requestSeqRef.current;
			setLoadError(null);
			try {
				const list = await fetchAllDossiers(metadata.domain, {
					search: query || undefined,
					limit: query ? 250 : 100,
				});
				if (seq !== requestSeqRef.current) return;
				searchCacheRef.current.set(cacheKey, { items: list, at: Date.now() });
				if (!clean) {
					baseDossiersRef.current = list;
				}
				setDossiers(list);
			} catch (err: any) {
				if (seq === requestSeqRef.current) {
					setLoadError(err?.message || 'Kon dossiers niet laden.');
				}
			} finally {
				if (seq === requestSeqRef.current) {
					setLoading(false);
					setRefreshing(false);
				}
			}
		},
		[metadata.domain]
	);

	useEffect(() => {
		if (!active) return;
		if (dossiers.length === 0 && baseDossiersRef.current.length === 0) {
			setLoading(true);
		}
		void loadDossiers(debouncedSearch);
	}, [active, debouncedSearch, loadDossiers]);

	const openDossierWorkspace = useCallback(
		async (d: StudioDossierSummary) => {
			void Haptics.selectionAsync().catch(() => {});
			setSelectedDossier(d);
			setDetail(null);
			setActiveTab('overview');
			setTabMenuOpen(false);
			setSelectedProjectId('all');
			setExpandedMailId(null);
			setTimelineNote('');
			setTabSearch('');
			setExpandedOfferteCode(null);
			setDossierOrders([]);
			setPlannerStats(null);
			setDetailLoading(true);
			const uid = metadata.activeUserId || metadata.activeUserEmail || undefined;
			void fetchDossierPlannerStats(d.id, uid, metadata.domain).then((stats) => {
				setPlannerStats(stats);
			});
			try {
				const loaded = await fetchDossierDetail(d.id, uid, metadata.domain);
				setDetail(loaded);
			} catch {
			} finally {
				setDetailLoading(false);
			}
		},
		[metadata.activeUserEmail, metadata.activeUserId, metadata.domain]
	);

	useEffect(() => {
		if (!openDossierTarget?.nonce) return;
		const targetId = String(openDossierTarget.id || '')
			.trim()
			.toLowerCase();
		const targetCode = String(openDossierTarget.code || '')
			.trim()
			.toLowerCase();
		if (!targetId && !targetCode) return;

		let cancelled = false;
		const resolveAndOpen = async () => {
			let pool = baseDossiersRef.current.length > 0 ? baseDossiersRef.current : dossiers;
			let match = pool.find((d) => (targetId && d.id.toLowerCase() === targetId) || (targetCode && d.dossierCode.toLowerCase() === targetCode));
			if (!match) {
				try {
					const all = await fetchAllDossiers(metadata.domain);
					if (cancelled) return;
					if (all.length > 0) {
						baseDossiersRef.current = all;
						pool = all;
						match = pool.find((d) => (targetId && d.id.toLowerCase() === targetId) || (targetCode && d.dossierCode.toLowerCase() === targetCode));
					}
				} catch {}
			}
			if (match && !cancelled) {
				void openDossierWorkspace(match);
			}
		};
		void resolveAndOpen();
		return () => {
			cancelled = true;
		};
	}, [openDossierTarget, dossiers, metadata.domain, openDossierWorkspace]);

	const handleRefreshDetail = async () => {
		if (!selectedDossier) return;
		setDetailLoading(true);
		const uid = metadata.activeUserId || metadata.activeUserEmail || undefined;
		void fetchDossierPlannerStats(selectedDossier.id, uid, metadata.domain).then((stats) => {
			setPlannerStats(stats);
		});
		try {
			const loaded = await fetchDossierDetail(selectedDossier.id, uid, metadata.domain);
			setDetail(loaded);
		} catch {
		} finally {
			setDetailLoading(false);
		}
	};

	useEffect(() => {
		if (!selectedDossier || activeTab !== 'bestelbonnen') return;
		const activeDoss = detail?.dossier || selectedDossier;
		const projs: StudioProjectSummary[] = detail?.projects || activeDoss.projects || [];
		const selProj = selectedProjectId !== 'all' ? projs.find((p) => p.id === selectedProjectId) : null;
		const projectCode = selProj?.projectCode ? String(selProj.projectCode).trim() : '';
		const dossierCode = String(activeDoss.dossierCode || '').trim();
		if (!projectCode && !dossierCode) return;

		let cancelled = false;
		setLoadingDossierOrders(true);
		void fetchDossierBestellingen(projectCode ? { projectCode } : { dossierCode }, metadata.domain)
			.then((orders) => {
				if (!cancelled) setDossierOrders(orders);
			})
			.catch(() => {
				if (!cancelled) setDossierOrders([]);
			})
			.finally(() => {
				if (!cancelled) setLoadingDossierOrders(false);
			});
		return () => {
			cancelled = true;
		};
	}, [activeTab, detail?.dossier, detail?.projects, metadata.domain, selectedDossier, selectedProjectId]);

	const handleAddTimelineNote = async () => {
		if (!selectedDossier || !timelineNote.trim() || savingNote) return;
		setSavingNote(true);
		try {
			await logDossierTimelineUpdate(
				selectedDossier.id,
				{
					projectId: selectedProjectId !== 'all' ? selectedProjectId : undefined,
					category: 'note',
					title: 'Notitie (Mobiel)',
					description: timelineNote.trim(),
					actorName: metadata.activeUserName || 'Technieker',
					actorEmail: metadata.activeUserEmail || undefined,
				},
				metadata.domain
			);
			setTimelineNote('');
			void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
			await handleRefreshDetail();
		} catch {
		} finally {
			setSavingNote(false);
		}
	};

	const visibleDossiers = useMemo(() => {
		const q = search.trim();
		const stageFiltered = stageFilter === 'all' ? dossiers : dossiers.filter((d) => resolveStageInfo(getEffectiveDossierStatus(d)).stage.key === stageFilter);
		if (!q) return stageFiltered;
		return stageFiltered
			.map((d, idx) => {
				const projHaystack = Array.isArray(d.projects) ? d.projects.map((p) => `${p?.projectCode || ''} ${p?.name || ''} ${p?.subdossierLabel || ''}`).join(' ') : '';
				return {
					d,
					idx,
					score: computeFuzzySearchScore(q, `${d.dossierCode} ${d.name} ${d.clientName || ''} ${d.address || ''} ${projHaystack}`),
				};
			})
			.filter((entry) => entry.score > 0)
			.sort((a, b) => b.score - a.score || a.idx - b.idx)
			.map((entry) => entry.d);
	}, [dossiers, search, stageFilter]);

	// --- WORKSPACE DETAIL VIEW ---
	if (selectedDossier) {
		const activeDossier = detail?.dossier || selectedDossier;
		const projects: StudioProjectSummary[] = detail?.projects || activeDossier.projects || [];
		const mailThreads = detail?.mailThreads || [];
		const timelineEvents = !detail
			? []
			: selectedProjectId !== 'all' && Array.isArray(detail.projectTimelines?.[selectedProjectId])
				? detail.projectTimelines[selectedProjectId]
				: detail.masterTimeline || [];
		const werkbonnen = activeDossier.werkbonnen || [];
		const offertes = activeDossier.offertes || [];
		const selectedProject = selectedProjectId !== 'all' ? projects.find((p) => p.id === selectedProjectId) || null : null;
		const { index: stageIdx, stage } = resolveStageInfo(getEffectiveDossierStatus(activeDossier));
		const typeLabel = formatDossierTypeLabel(activeDossier.dossierType);
		const resolvedAddress = activeDossier.address || (activeDossier.name?.includes(',') ? activeDossier.name.split(',').slice(1).join(',').trim() : '');

		const scopedOffertes = selectedProject ? offertes.filter((o) => o.projectId === selectedProject.id) : offertes;
		const isAppartement = resolveDossierTypeKey(activeDossier) === 'appartement';
		const showProgrammatie = isAppartement ? Boolean(selectedProject) : !selectedProject;
		const bestellingenCount = selectedProject ? selectedProject.totalOrdersCount || 0 : projects.reduce((sum, p) => sum + (p.totalOrdersCount || 0), 0);
		const mailsCount = Math.max(mailThreads.length, (selectedProject ? selectedProject.mailThreadCount : activeDossier.mailThreadCount) || 0);
		const scopedWerkbonCount = werkbonnen.filter((w) => !selectedProject || w.projectId === selectedProject.id).length;

		const workspaceTabs: Array<{ id: DossierTabId; label: string }> = [
			{ id: 'overview', label: 'Overzicht' },
			{ id: 'statistiek', label: 'Werfstatistiek' },
			{ id: 'offerte', label: scopedOffertes.length > 0 ? `Offerte (${scopedOffertes.length})` : 'Offerte' },
			{ id: 'projecten', label: projects.length > 0 ? `Projecten (${projects.length})` : 'Projecten' },
			{ id: 'bestelbonnen', label: bestellingenCount > 0 ? `Bestellingen (${bestellingenCount})` : 'Bestellingen' },
			...(showProgrammatie ? [{ id: 'programmatie' as DossierTabId, label: 'Programmatie' }] : []),
			{ id: 'mails', label: mailsCount > 0 ? `Mails (${mailsCount})` : 'Mails' },
			{ id: 'timeline', label: timelineEvents.length > 0 ? `Tijdlijn (${timelineEvents.length})` : 'Tijdlijn' },
			{ id: 'werkbonnen', label: scopedWerkbonCount > 0 ? `Werkbonnen (${scopedWerkbonCount})` : 'Werkbonnen' },
		];

		return (
			<View style={[styles.container, { backgroundColor: theme.background }]}>
				{/* Rustige Workspace Header */}
				<View style={[styles.detailHeader, { backgroundColor: theme.foreground, borderBottomColor: theme.border }]}>
					<View style={styles.detailHeaderTop}>
						<TouchableOpacity activeOpacity={0.8} onPress={() => setSelectedDossier(null)} style={[styles.iconBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
							<ChevronLeft size={18} color={theme.text} strokeWidth={2.3} />
						</TouchableOpacity>

						<View style={{ flex: 1, minWidth: 0 }}>
							<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
								<View style={[styles.stageDot, { backgroundColor: stage.color }]} />
								<Text style={{ fontSize: 11, fontWeight: '700', color: theme.textMuted }}>{activeDossier.dossierCode}</Text>
								<Text style={{ fontSize: 11, fontWeight: '700', color: stage.color }}>· {stage.label}</Text>
							</View>
							<Text style={[styles.detailTitle, { color: theme.text }]} numberOfLines={1}>
								{activeDossier.name}
							</Text>
						</View>

						<MobileDevHeaderButton metadata={metadata} theme={theme} />
						{projects.length > 0 && (
							<TouchableOpacity
								activeOpacity={0.8}
								onPress={() => {
									const activeProj = selectedProjectId !== 'all' ? projects.find((p) => p.id === selectedProjectId) : projects[0];
									const code = String(activeProj?.projectCode || activeProj?.id || '').trim();
									setLabelProjectCode(code);
									setLabelCopies(1);
									setLabelFeedback(null);
									setLabelModalOpen(true);
								}}
								style={[styles.iconBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}
							>
								<Ticket size={16} color={theme.text} strokeWidth={2.2} />
							</TouchableOpacity>
						)}

						<TouchableOpacity activeOpacity={0.8} onPress={() => void handleRefreshDetail()} style={[styles.iconBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
							<RefreshCw size={15} color={detailLoading ? theme.accent : theme.textMuted} strokeWidth={2.2} />
						</TouchableOpacity>
					</View>

					{/* Compacte Projecten Roadmap in header (1-lijn fasemeter + horizontale projectchips) */}
					{projects.length > 0 &&
						(() => {
							const indexedProjects = projects.map((project, originalIdx) => {
								const info = resolveStageInfo(project.status);
								return {
									project,
									shortCode: `P${originalIdx + 1}`,
									title: cleanProjectCardTitle(project, activeDossier),
									stageIdx: info.index,
									stage: info.stage,
								};
							});
							const selectedProjItem = selectedProjectId !== 'all' ? indexedProjects.find((p) => p.project.id === selectedProjectId) : null;

							return (
								<View style={{ gap: 8 }}>
									{/* 1-lijn Stage Metro Bar */}
									<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ alignItems: 'center', paddingVertical: 2 }}>
										<View style={{ flexDirection: 'row', alignItems: 'center', position: 'relative' }}>
											<View
												style={{
													position: 'absolute',
													left: 16,
													right: 16,
													top: '50%',
													height: 1.5,
													backgroundColor: theme.border,
												}}
											/>
											<View style={{ flexDirection: 'row', gap: 8 }}>
												{DOSSIER_STAGES.map((st, idx) => {
													const count = indexedProjects.filter((p) => p.stageIdx === idx).length;
													const hasProj = count > 0;
													const isCurr = idx === stageIdx;
													return (
														<View
															key={st.key}
															style={[
																styles.roadmapStagePill,
																{
																	backgroundColor: theme.card,
																	borderColor: hasProj || isCurr ? st.color : theme.border,
																	opacity: hasProj || isCurr ? 1 : 0.6,
																},
															]}
														>
															<View style={[styles.stageDot, { backgroundColor: st.color }]} />
															<Text style={{ fontSize: 10, fontWeight: '700', color: hasProj || isCurr ? theme.text : theme.textMuted }}>{st.label}</Text>
															{count > 0 && <Text style={{ fontSize: 10, fontWeight: '800', color: st.color }}>{count}</Text>}
														</View>
													);
												})}
											</View>
										</View>
									</ScrollView>

									{/* Horizontale Subdossier / Project chips */}
									<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, alignItems: 'center' }}>
										{selectedProjItem && (
											<TouchableOpacity
												activeOpacity={0.8}
												onPress={() => setSelectedProjectId('all')}
												style={[styles.roadmapChip, { backgroundColor: theme.accentSoft, borderColor: theme.accent }]}
											>
												<Text style={{ fontSize: 11, fontWeight: '700', color: theme.accent }}>Alle ({projects.length})</Text>
											</TouchableOpacity>
										)}
										{indexedProjects.map(({ project, shortCode, title, stage: pStage }) => {
											const isSel = selectedProjectId === project.id;
											return (
												<TouchableOpacity
													key={project.id}
													activeOpacity={0.8}
													onPress={() => setSelectedProjectId(isSel ? 'all' : project.id)}
													style={[
														styles.roadmapChip,
														{
															backgroundColor: isSel ? theme.accentSoft : theme.card,
															borderColor: isSel ? theme.accent : theme.border,
														},
													]}
												>
													<View style={[styles.stageDot, { backgroundColor: pStage.color }]} />
													<Text style={{ fontSize: 11, fontWeight: '800', color: isSel ? theme.accent : theme.textMuted }}>{shortCode}</Text>
													<Text style={{ fontSize: 11, fontWeight: '600', color: theme.text }} numberOfLines={1}>
														{project.subdossierLabel || title}
													</Text>
												</TouchableOpacity>
											);
										})}
									</ScrollView>
								</View>
							);
						})()}

					{/* Workspace Tab Selector */}
					<View style={{ gap: 6 }}>
						<TouchableOpacity activeOpacity={0.8} onPress={() => setTabMenuOpen((v) => !v)} style={[styles.tabSelectorBtn, { backgroundColor: theme.card, borderColor: theme.border }]}>
							<Text style={{ fontSize: 13, fontWeight: '700', color: theme.text }}>{workspaceTabs.find((tb) => tb.id === activeTab)?.label || 'Overzicht'}</Text>
							<ChevronDown size={16} color={theme.textMuted} strokeWidth={2.2} />
						</TouchableOpacity>
						{tabMenuOpen && (
							<View style={[styles.tabSelectorMenu, { backgroundColor: theme.card, borderColor: theme.border }]}>
								{workspaceTabs.map((tab, idx) => {
									const isSel = activeTab === tab.id;
									return (
										<TouchableOpacity
											key={tab.id}
											activeOpacity={0.8}
											onPress={() => {
												setActiveTab(tab.id);
												setTabSearch('');
												setTabMenuOpen(false);
											}}
											style={[styles.tabSelectorOption, idx > 0 && { borderTopWidth: 1, borderTopColor: theme.border }, isSel && { backgroundColor: theme.accentSoft }]}
										>
											<Text style={{ fontSize: 13, fontWeight: '700', color: isSel ? theme.accent : theme.text }}>{tab.label}</Text>
											{isSel && <Check size={15} color={theme.accent} strokeWidth={2.4} />}
										</TouchableOpacity>
									);
								})}
							</View>
						)}
					</View>
				</View>

				{/* Tab Body */}
				<ScrollView contentContainerStyle={styles.detailBody} keyboardShouldPersistTaps="handled">
					{detailLoading && !detail && (
						<View style={{ paddingVertical: 20, alignItems: 'center' }}>
							<ActivityIndicator size="small" color={theme.accent} />
						</View>
					)}

					{activeTab === 'overview' && (
						<>
							{/* Dossier & Werfgegevens */}
							<View style={[styles.sectionCard, { borderColor: theme.border }]}>
								<Text style={[styles.sectionHeading, { color: theme.textMuted }]}>DOSSIER & WERFGEGEVENS</Text>

								{activeDossier.clientName ? (
									<View style={styles.detailRow}>
										<Text style={[styles.detailLabel, { color: theme.textMuted }]}>Klant</Text>
										<Text style={[styles.detailValue, { color: theme.text }]}>{activeDossier.clientName}</Text>
									</View>
								) : null}

								{resolvedAddress ? (
									<TouchableOpacity
										activeOpacity={0.8}
										onPress={() => openDrivingNavigation(resolvedAddress)}
										onLongPress={() => openNavigationAppPicker(resolvedAddress)}
										style={styles.detailRow}
									>
										<Text style={[styles.detailLabel, { color: theme.textMuted }]}>Adres</Text>
										<View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
											<Text style={[styles.detailValue, { color: theme.accent, flex: 1 }]}>{resolvedAddress}</Text>
											<ExternalLink size={12} color={theme.accent} strokeWidth={2.2} />
										</View>
									</TouchableOpacity>
								) : null}

								{activeDossier.contractor ? (
									<View style={styles.detailRow}>
										<Text style={[styles.detailLabel, { color: theme.textMuted }]}>Aannemer</Text>
										<Text style={[styles.detailValue, { color: theme.text }]}>{activeDossier.contractor}</Text>
									</View>
								) : null}

								{activeDossier.architect ? (
									<View style={styles.detailRow}>
										<Text style={[styles.detailLabel, { color: theme.textMuted }]}>Architect</Text>
										<Text style={[styles.detailValue, { color: theme.text }]}>{activeDossier.architect}</Text>
									</View>
								) : null}

								{Array.isArray(activeDossier.contactEmails) && activeDossier.contactEmails.length > 0 ? (
									<View style={styles.detailRow}>
										<Text style={[styles.detailLabel, { color: theme.textMuted }]}>E-mail</Text>
										<Text style={[styles.detailValue, { color: theme.text }]}>{activeDossier.contactEmails.join(', ')}</Text>
									</View>
								) : null}

								{typeLabel ? (
									<View style={styles.detailRow}>
										<Text style={[styles.detailLabel, { color: theme.textMuted }]}>Type</Text>
										<Text style={[styles.detailValue, { color: theme.text }]}>{typeLabel}</Text>
									</View>
								) : null}

								<View style={styles.detailRow}>
									<Text style={[styles.detailLabel, { color: theme.textMuted }]}>Status</Text>
									<Text style={[styles.detailValue, { color: activeDossier.isActive !== false ? theme.accentGreen : theme.textMuted }]}>
										{activeDossier.isActive !== false ? 'Actief' : 'Inactief'}
									</Text>
								</View>

								{activeDossier.notes ? (
									<View style={styles.detailRow}>
										<Text style={[styles.detailLabel, { color: theme.textMuted }]}>Notities</Text>
										<Text style={[styles.detailValue, { color: theme.text }]}>{activeDossier.notes}</Text>
									</View>
								) : null}
							</View>

							{/* Dossier Voortgang & Statistieken in Dossier view; Subdossiers/Units in Project view (zoals Desktop) */}
							{!selectedProject ? (
								(() => {
									const approvedOffertesList = offertes.filter((o) => o.status === 'approved');
									const totalApprovedPrice = approvedOffertesList.reduce((s, o) => s + Math.max(0, Number(o.amountExVat ?? o.amount ?? 0)), 0);
									const sentOffertesCount = offertes.filter((o) => o.status === 'sent').length;
									const draftOffertesCount = offertes.filter((o) => o.status === 'draft').length;
									const openOrdersTotal = projects.reduce((s, p) => s + (p.openOrdersCount || 0), 0);
									const overdueOrdersTotal = projects.reduce((s, p) => s + (p.overdueOrdersCount || 0), 0);
									const activeProjCount = projects.filter((p) => p.isActive !== false).length;

									const tasks = Array.isArray(plannerStats?.tasks) ? plannerStats.tasks : [];
									const parentIds = new Set(tasks.map((t) => t.parentId).filter(Boolean));
									const leafTasks = tasks.filter((t) => !t.isSummary && !parentIds.has(t.id) && !String(t.id || '').startsWith('plan_pending_'));
									const totalBudgetHours = Math.round(leafTasks.reduce((s, t) => s + Number(t.budgetHours || 0), 0) * 100) / 100;
									const totalWorkedHours = Math.round(Number(plannerStats?.totalWorkedHours || 0) * 100) / 100;
									const hoursPct = totalBudgetHours > 0 ? Math.min(100, Math.round((totalWorkedHours / totalBudgetHours) * 1000) / 10) : 0;

									const extractProjCode = (raw?: string): string => {
										const m = String(raw || '').match(/\b(P20\d{5,})\b/i);
										return m
											? m[1].toUpperCase()
											: String(raw || '')
													.trim()
													.toUpperCase();
									};
									const projProgMap = new Map<string, { w: number; h: number }>();
									for (const t of leafTasks) {
										const pid = extractProjCode(t.projectId);
										if (!pid) continue;
										const hrs = Math.max(0.1, Number(t.budgetHours || 0));
										const prog = Math.min(100, Math.max(0, Number(t.progress || 0)));
										const cur = projProgMap.get(pid) || { w: 0, h: 0 };
										cur.w += prog * hrs;
										cur.h += hrs;
										projProgMap.set(pid, cur);
									}
									const deliveredCodes = new Set(
										projects
											.filter((p) => {
												const st = String(p.status || '')
													.trim()
													.toLowerCase();
												return st === 'delivered' || st === 'opgeleverd';
											})
											.map((p) => extractProjCode(p.projectCode || p.id))
											.filter(Boolean)
									);
									let placedPrice = 0;
									for (const off of approvedOffertesList) {
										const price = Math.max(0, Number(off.amountExVat ?? off.amount ?? 0));
										if (price <= 0) continue;
										const pid = extractProjCode(off.projectId);
										const entry = pid ? projProgMap.get(pid) : undefined;
										const pct = entry && entry.h > 0 ? Math.min(100, Math.max(0, entry.w / entry.h)) : pid && deliveredCodes.has(pid) ? 100 : 0;
										placedPrice += price * (pct / 100);
									}
									placedPrice = Math.round(placedPrice * 100) / 100;
									const placedPct = totalApprovedPrice > 0 ? Math.min(100, Math.round((placedPrice / totalApprovedPrice) * 1000) / 10) : 0;

									const invoicedExVat = Math.round(Number(plannerStats?.invoiceTotals?.invoicedExVat || 0) * 100) / 100;
									const invoicedInclVat = Math.round(Number(plannerStats?.invoiceTotals?.invoicedInclVat || 0) * 100) / 100;
									const paidAmount = Math.round(Number(plannerStats?.invoiceTotals?.paidAmount || 0) * 100) / 100;
									const invoicedPct = totalApprovedPrice > 0 ? Math.min(100, Math.round((invoicedExVat / totalApprovedPrice) * 1000) / 10) : 0;
									const paidPct = invoicedInclVat > 0 ? Math.min(100, Math.round((paidAmount / invoicedInclVat) * 1000) / 10) : 0;
									const invCount = Number(plannerStats?.invoiceTotals?.invoiceCount || 0);

									const projectsPct = projects.length > 0 ? Math.min(100, Math.round((activeProjCount / projects.length) * 1000) / 10) : 0;

									return (
										<View style={[styles.sectionCard, { borderColor: theme.border, gap: 10 }]}>
											<Text style={[styles.sectionHeading, { color: theme.textMuted }]}>DOSSIER VOORTGANG & STATISTIEK</Text>
											<View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
												<View
													style={{
														flex: 1,
														minWidth: '45%',
														flexDirection: 'row',
														alignItems: 'center',
														gap: 10,
														padding: 10,
														borderRadius: 10,
														backgroundColor: theme.recessed,
														borderWidth: 1,
														borderColor: theme.border,
													}}
												>
													<DossierProgressRing pct={placedPct} color={theme.accent} trackColor={theme.border} textColor={theme.text} />
													<View style={{ flex: 1, minWidth: 0, gap: 2 }}>
														<Text style={{ fontSize: 11, fontWeight: '700', color: theme.text }} numberOfLines={1}>
															Geplaatst
														</Text>
														<Text style={{ fontSize: 10, color: theme.textMuted }} numberOfLines={1}>
															Prijsbasis
														</Text>
													</View>
												</View>

												<View
													style={{
														flex: 1,
														minWidth: '45%',
														flexDirection: 'row',
														alignItems: 'center',
														gap: 10,
														padding: 10,
														borderRadius: 10,
														backgroundColor: theme.recessed,
														borderWidth: 1,
														borderColor: theme.border,
													}}
												>
													<DossierProgressRing pct={invoicedPct} color={theme.accentOrange} trackColor={theme.border} textColor={theme.text} />
													<View style={{ flex: 1, minWidth: 0, gap: 2 }}>
														<Text style={{ fontSize: 11, fontWeight: '700', color: theme.text }} numberOfLines={1}>
															Gefactureerd
														</Text>
														<Text style={{ fontSize: 10, color: theme.textMuted }} numberOfLines={1}>
															{invCount > 0 ? `${invCount} facturen` : 'Geen facturen'}
														</Text>
													</View>
												</View>

												<View
													style={{
														flex: 1,
														minWidth: '45%',
														flexDirection: 'row',
														alignItems: 'center',
														gap: 10,
														padding: 10,
														borderRadius: 10,
														backgroundColor: theme.recessed,
														borderWidth: 1,
														borderColor: theme.border,
													}}
												>
													<DossierProgressRing pct={paidPct} color={paidPct >= 100 ? theme.accentGreen : theme.accent} trackColor={theme.border} textColor={theme.text} />
													<View style={{ flex: 1, minWidth: 0, gap: 2 }}>
														<Text style={{ fontSize: 11, fontWeight: '700', color: theme.text }} numberOfLines={1}>
															Betaald
														</Text>
														<Text style={{ fontSize: 10, color: theme.textMuted }} numberOfLines={1}>
															{invCount > 0 ? 'Van gefactureerd' : 'Geen facturen'}
														</Text>
													</View>
												</View>

												<View
													style={{
														flex: 1,
														minWidth: '45%',
														flexDirection: 'row',
														alignItems: 'center',
														gap: 10,
														padding: 10,
														borderRadius: 10,
														backgroundColor: theme.recessed,
														borderWidth: 1,
														borderColor: theme.border,
													}}
												>
													<DossierProgressRing pct={hoursPct} color={theme.accent} trackColor={theme.border} textColor={theme.text} />
													<View style={{ flex: 1, minWidth: 0, gap: 2 }}>
														<Text style={{ fontSize: 11, fontWeight: '700', color: theme.text }} numberOfLines={1}>
															Gewerkte uren
														</Text>
														<Text style={{ fontSize: 10, color: theme.textMuted }} numberOfLines={1}>
															{totalWorkedHours}u / {totalBudgetHours}u
														</Text>
													</View>
												</View>

												<View
													style={{
														flex: 1,
														minWidth: '45%',
														flexDirection: 'row',
														alignItems: 'center',
														gap: 10,
														padding: 10,
														borderRadius: 10,
														backgroundColor: theme.recessed,
														borderWidth: 1,
														borderColor: theme.border,
													}}
												>
													<DossierProgressRing pct={projectsPct} color={theme.accentGreen} trackColor={theme.border} textColor={theme.text} />
													<View style={{ flex: 1, minWidth: 0, gap: 2 }}>
														<Text style={{ fontSize: 11, fontWeight: '700', color: theme.text }} numberOfLines={1}>
															Projecten
														</Text>
														<Text style={{ fontSize: 10, color: overdueOrdersTotal > 0 ? theme.accentRed : theme.textMuted }} numberOfLines={1}>
															{activeProjCount}/{projects.length} · {openOrdersTotal} open
														</Text>
													</View>
												</View>

												<View
													style={{
														flex: 1,
														minWidth: '45%',
														flexDirection: 'row',
														alignItems: 'center',
														gap: 10,
														padding: 10,
														borderRadius: 10,
														backgroundColor: theme.recessed,
														borderWidth: 1,
														borderColor: theme.border,
													}}
												>
													<DossierProgressRing
														pct={offertes.length > 0 ? (approvedOffertesList.length / offertes.length) * 100 : 0}
														color={theme.accent}
														trackColor={theme.border}
														textColor={theme.text}
													/>
													<View style={{ flex: 1, minWidth: 0, gap: 2 }}>
														<Text style={{ fontSize: 11, fontWeight: '700', color: theme.text }} numberOfLines={1}>
															Offertes
														</Text>
														<Text style={{ fontSize: 10, color: theme.textMuted }} numberOfLines={1}>
															{approvedOffertesList.length} ok · {sentOffertesCount} verz · {draftOffertesCount} con
														</Text>
													</View>
												</View>
											</View>
										</View>
									);
								})()
							) : (
								<View style={[styles.sectionCard, { borderColor: theme.border }]}>
									<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
										<Text style={[styles.sectionHeading, { color: theme.textMuted }]}>SUBDOSSIERS / UNITS</Text>
										<Text style={{ fontSize: 11, fontWeight: '700', color: theme.textMuted }}>{projects.length}</Text>
									</View>
									{projects.length === 0 ? (
										<Text style={{ fontSize: 12, color: theme.textMuted }}>Geen subdossiers gekoppeld.</Text>
									) : (
										projects.map((p, idx) => {
											const pStage = resolveStageInfo(p.status).stage;
											const isSel = selectedProjectId === p.id;
											return (
												<TouchableOpacity
													key={p.id}
													activeOpacity={0.8}
													onPress={() => setSelectedProjectId(isSel ? 'all' : p.id)}
													style={[styles.subprojectRow, { borderTopColor: theme.border, backgroundColor: isSel ? theme.accentSoft : 'transparent' }]}
												>
													<View style={{ flex: 1, minWidth: 0, gap: 2 }}>
														<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
															<Text style={{ fontSize: 11, fontWeight: '800', color: theme.accent }}>P{idx + 1}</Text>
															<Text style={{ fontSize: 11, fontWeight: '700', color: theme.textMuted }}>{p.subdossierLabel || p.projectCode || '-'}</Text>
														</View>
														<Text style={{ fontSize: 13, fontWeight: '600', color: theme.text }} numberOfLines={1}>
															{p.name}
														</Text>
													</View>
													<View style={[styles.stageBadge, { backgroundColor: `${pStage.color}20`, borderColor: `${pStage.color}55` }]}>
														<View style={[styles.stageDot, { backgroundColor: pStage.color }]} />
														<Text style={{ fontSize: 9, fontWeight: '700', color: pStage.color }}>{pStage.label.toUpperCase()}</Text>
													</View>
												</TouchableOpacity>
											);
										})
									)}
								</View>
							)}
						</>
					)}

					{activeTab === 'statistiek' && (
						<MobileSiteProgressView
							dossierId={activeDossier.id}
							projectCode={selectedProjectId !== 'all' ? projects.find((p) => p.id === selectedProjectId)?.projectCode : undefined}
							userId={metadata.activeUserId || metadata.activeUserEmail || undefined}
							domain={metadata.domain}
							theme={theme}
						/>
					)}

					{activeTab === 'offerte' &&
						(() => {
							const q = tabSearch.trim().toLowerCase();
							const filteredOffertes = !q
								? scopedOffertes
								: scopedOffertes.filter((off) => {
										const offCode = String(off.code || off.id || '').trim();
										const hay = `${off.code || ''} ${off.title || ''} ${off.discipline || ''} ${off.statusLabel || off.status || ''}`.toLowerCase();
										if (hay.includes(q)) return true;
										const lines = offerteLinesByCode[offCode];
										return Array.isArray(lines) && lines.some((ln) => `${ln.descr} ${ln.longDescr} ${ln.callId}`.toLowerCase().includes(q));
									});
							return (
								<View style={{ gap: 10 }}>
									<View style={[styles.lookupBar, { backgroundColor: theme.card, borderColor: theme.border, flex: 0 }]}>
										<Search size={15} color={theme.textMuted} />
										<TextInput
											value={tabSearch}
											onChangeText={setTabSearch}
											placeholder="Zoek in offertes..."
											placeholderTextColor={theme.textMuted}
											style={[styles.searchInput, { color: theme.text, fontSize: 13 }]}
										/>
										{Boolean(tabSearch) && (
											<TouchableOpacity activeOpacity={0.7} onPress={() => setTabSearch('')}>
												<X size={14} color={theme.textMuted} />
											</TouchableOpacity>
										)}
									</View>

									{filteredOffertes.length === 0 ? (
										<View style={[styles.sectionCard, { borderColor: theme.border }]}>
											<Text style={{ fontSize: 12, color: theme.textMuted }}>Geen offertes gevonden voor dit dossier.</Text>
										</View>
									) : (
										filteredOffertes.map((off) => {
											const offCode = String(off.code || off.id || '').trim();
											const isExpanded = expandedOfferteCode === offCode;
											const amountVal = typeof off.amountExVat === 'number' ? off.amountExVat : typeof off.amount === 'number' ? off.amount : 0;
											const lines = offerteLinesByCode[offCode];
											const isLoadingLines = loadingOfferteCode === offCode;
											const filteredLines = Array.isArray(lines)
												? !q
													? lines
													: lines.filter((ln) => ln.descr.toLowerCase().includes(q) || ln.longDescr.toLowerCase().includes(q) || ln.callId.toLowerCase().includes(q))
												: [];
											const statusColor =
												off.status === 'approved'
													? theme.accentGreen
													: off.status === 'declined'
														? theme.accentRed
														: off.status === 'sent'
															? theme.accentOrange
															: theme.textMuted;
											return (
												<View key={off.id} style={[styles.sectionCard, { borderColor: theme.border, padding: 0, overflow: 'hidden' }]}>
													<TouchableOpacity
														activeOpacity={0.8}
														onPress={() => {
															if (isExpanded) {
																setExpandedOfferteCode(null);
																return;
															}
															setExpandedOfferteCode(offCode);
															if (!offerteLinesByCode[offCode] && off.code) {
																setLoadingOfferteCode(offCode);
																void fetchDossierOfferteLines(off.code, metadata.domain)
																	.then((loaded) => {
																		setOfferteLinesByCode((prev) => ({ ...prev, [offCode]: loaded }));
																	})
																	.catch(() => {
																		setOfferteLinesByCode((prev) => ({ ...prev, [offCode]: [] }));
																	})
																	.finally(() => {
																		setLoadingOfferteCode((prev) => (prev === offCode ? null : prev));
																	});
															}
														}}
														style={{ padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}
													>
														{isExpanded ? <ChevronDown size={15} color={theme.textMuted} /> : <ChevronRight size={15} color={theme.textMuted} />}
														<View style={{ flex: 1, minWidth: 0, gap: 3 }}>
															<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
																{off.code ? (
																	<View style={[styles.miniTag, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}>
																		<Text style={{ fontSize: 10, fontWeight: '800', color: theme.accent }}>{off.code}</Text>
																	</View>
																) : null}
																{off.statusLabel || off.status ? (
																	<View style={[styles.miniTag, { backgroundColor: theme.recessed, borderColor: statusColor }]}>
																		<Text style={{ fontSize: 10, fontWeight: '700', color: statusColor }}>{off.statusLabel || off.status}</Text>
																	</View>
																) : null}
															</View>
															<Text style={{ fontSize: 13, fontWeight: '700', color: theme.text }} numberOfLines={2}>
																{off.title}
															</Text>
															<Text style={{ fontSize: 11, color: theme.textMuted }}>
																{[
																	off.discipline || '',
																	amountVal > 0 ? `€ ${amountVal.toLocaleString('nl-BE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '',
																]
																	.filter(Boolean)
																	.join(' · ') || '-'}
															</Text>
														</View>
													</TouchableOpacity>

													{isExpanded && (
														<View style={{ borderTopWidth: 1, borderTopColor: theme.border, backgroundColor: theme.recessed, padding: 10, gap: 6 }}>
															{isLoadingLines ? (
																<ActivityIndicator size="small" color={theme.accent} style={{ paddingVertical: 10 }} />
															) : filteredLines.length === 0 ? (
																<Text style={{ fontSize: 12, color: theme.textMuted, paddingVertical: 6 }}>Geen offerteregels gevonden.</Text>
															) : (
																filteredLines.map((ln, lIdx) =>
																	ln.isHeading ? (
																		<View key={`${ln.seqNr}-${lIdx}`} style={{ paddingTop: lIdx > 0 ? 6 : 0, paddingBottom: 2 }}>
																			<Text style={{ fontSize: 12, fontWeight: '800', color: theme.text }}>{ln.descr}</Text>
																		</View>
																	) : (
																		<View
																			key={`${ln.seqNr}-${lIdx}`}
																			style={{
																				paddingVertical: 6,
																				borderTopWidth: lIdx > 0 ? 1 : 0,
																				borderTopColor: theme.border,
																				gap: 2,
																			}}
																		>
																			<View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
																				<View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
																					<Text style={{ fontSize: 12, fontWeight: '600', color: theme.text }}>{ln.descr || ln.callId || '—'}</Text>
																					{ln.isVariant && (
																						<View style={[styles.miniTag, { backgroundColor: theme.card, borderColor: theme.border }]}>
																							<Text style={{ fontSize: 9, fontWeight: '700', color: theme.textMuted }}>Variant</Text>
																						</View>
																					)}
																				</View>
																				{ln.totalPrice > 0 && (
																					<Text style={{ fontSize: 12, fontWeight: '700', color: theme.text }}>
																						€ {ln.totalPrice.toLocaleString('nl-BE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
																					</Text>
																				)}
																			</View>
																			<Text style={{ fontSize: 11, color: theme.textMuted }}>
																				{[
																					ln.callId || '',
																					ln.quantity > 0 ? `${ln.quantity}${ln.unit ? ` ${ln.unit}` : ''}` : '',
																					ln.unitPrice > 0
																						? `€ ${ln.unitPrice.toLocaleString('nl-BE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/stuk`
																						: '',
																				]
																					.filter(Boolean)
																					.join(' · ')}
																			</Text>
																		</View>
																	)
																)
															)}
														</View>
													)}
												</View>
											);
										})
									)}
								</View>
							);
						})()}

					{activeTab === 'projecten' &&
						(() => {
							const q = tabSearch.trim().toLowerCase();
							const filteredProjects = !q
								? projects
								: projects.filter((p) => `${p.name} ${p.projectCode || ''} ${p.subdossierLabel || ''} ${p.discipline || ''}`.toLowerCase().includes(q));
							return (
								<View style={{ gap: 10 }}>
									<Text style={[styles.sectionHeading, { color: theme.textMuted }]}>PROJECTEN ({filteredProjects.length})</Text>
									<View style={[styles.lookupBar, { backgroundColor: theme.card, borderColor: theme.border, flex: 0 }]}>
										<Search size={15} color={theme.textMuted} />
										<TextInput
											value={tabSearch}
											onChangeText={setTabSearch}
											placeholder="Zoek project, code of discipline..."
											placeholderTextColor={theme.textMuted}
											style={[styles.searchInput, { color: theme.text, fontSize: 13 }]}
										/>
										{Boolean(tabSearch) && (
											<TouchableOpacity activeOpacity={0.7} onPress={() => setTabSearch('')}>
												<X size={14} color={theme.textMuted} />
											</TouchableOpacity>
										)}
									</View>
									{filteredProjects.length === 0 ? (
										<View style={[styles.sectionCard, { borderColor: theme.border }]}>
											<Text style={{ fontSize: 12, color: theme.textMuted }}>Geen projecten gevonden.</Text>
										</View>
									) : (
										filteredProjects.map((p) => {
											const origIdx = projects.findIndex((item) => item.id === p.id);
											const pStage = resolveStageInfo(p.status).stage;
											const isSelectedProj = selectedProjectId === p.id;
											const openOrd = p.openOrdersCount || 0;
											const overdueOrd = p.overdueOrdersCount || 0;
											return (
												<View
													key={p.id}
													style={[
														styles.sectionCard,
														{
															borderColor: isSelectedProj ? theme.accent : theme.border,
															backgroundColor: isSelectedProj ? theme.accentSoft : theme.card,
															gap: 8,
														},
													]}
												>
													<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
														<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', flex: 1 }}>
															<View style={[styles.miniTag, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
																<Text style={{ fontSize: 10, fontWeight: '800', color: theme.text }}>
																	P{origIdx + 1} · {p.subdossierLabel || p.projectCode || '-'}
																</Text>
															</View>
															<View style={[styles.stageBadge, { backgroundColor: `${pStage.color}20`, borderColor: `${pStage.color}55` }]}>
																<View style={[styles.stageDot, { backgroundColor: pStage.color }]} />
																<Text style={{ fontSize: 9, fontWeight: '700', color: pStage.color }}>{pStage.label.toUpperCase()}</Text>
															</View>
															{p.discipline ? (
																<View style={[styles.miniTag, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
																	<Text style={{ fontSize: 10, fontWeight: '700', color: theme.textMuted }}>{p.discipline}</Text>
																</View>
															) : null}
															{openOrd > 0 && (
																<View
																	style={[
																		styles.miniTag,
																		{
																			backgroundColor: theme.recessed,
																			borderColor: overdueOrd > 0 ? theme.accentRed : theme.accentOrange,
																		},
																	]}
																>
																	<Text style={{ fontSize: 10, fontWeight: '700', color: overdueOrd > 0 ? theme.accentRed : theme.accentOrange }}>
																		{overdueOrd > 0 ? `${openOrd} open · ${overdueOrd} te laat` : `${openOrd} open`}
																	</Text>
																</View>
															)}
														</View>
														<TouchableOpacity
															activeOpacity={0.8}
															onPress={() => setSelectedProjectId(isSelectedProj ? 'all' : p.id)}
															style={{
																paddingHorizontal: 10,
																paddingVertical: 6,
																borderRadius: 8,
																backgroundColor: isSelectedProj ? theme.accent : theme.recessed,
																borderWidth: 1,
																borderColor: isSelectedProj ? theme.accent : theme.border,
															}}
														>
															<Text style={{ fontSize: 11, fontWeight: '800', color: isSelectedProj ? theme.accentOnPrimary : theme.text }}>
																{isSelectedProj ? 'Geselecteerd' : `Selecteer P${origIdx + 1}`}
															</Text>
														</TouchableOpacity>
													</View>
													<Text style={{ fontSize: 14, fontWeight: '700', color: theme.text }}>{p.name}</Text>
													{p.folderPath ? (
														<Text style={{ fontSize: 11, color: theme.textMuted }} numberOfLines={1}>
															{p.folderPath}
														</Text>
													) : null}
												</View>
											);
										})
									)}
								</View>
							);
						})()}

					{activeTab === 'bestelbonnen' &&
						(() => {
							const todayIso = new Date().toISOString().slice(0, 10);
							const q = tabSearch.trim().toLowerCase();
							const openCount = dossierOrders.filter((o) => !o.delivered).length;
							const overdueCount = dossierOrders.filter((o) => !o.delivered && Boolean(o.deliveryDate) && o.deliveryDate < todayIso).length;
							const deliveredCount = dossierOrders.filter((o) => o.delivered).length;
							const filteredOrders = dossierOrders.filter((o) => {
								const isOverdue = !o.delivered && Boolean(o.deliveryDate) && o.deliveryDate < todayIso;
								if (orderStatusFilter === 'open' && o.delivered) return false;
								if (orderStatusFilter === 'overdue' && !isOverdue) return false;
								if (orderStatusFilter === 'delivered' && !o.delivered) return false;
								if (!q) return true;
								return o.id.toLowerCase().includes(q) || o.supplierName.toLowerCase().includes(q) || o.ref.toLowerCase().includes(q) || o.projectId.toLowerCase().includes(q);
							});

							return (
								<View style={{ gap: 10 }}>
									<View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
										<Text style={[styles.sectionHeading, { color: theme.textMuted }]}>BESTELBONNEN ({filteredOrders.length})</Text>
										{openCount > 0 && (
											<View style={[styles.miniTag, { backgroundColor: theme.recessed, borderColor: theme.accentOrange }]}>
												<Text style={{ fontSize: 10, fontWeight: '700', color: theme.accentOrange }}>{openCount} open</Text>
											</View>
										)}
										{overdueCount > 0 && (
											<View style={[styles.miniTag, { backgroundColor: theme.recessed, borderColor: theme.accentRed }]}>
												<Text style={{ fontSize: 10, fontWeight: '700', color: theme.accentRed }}>{overdueCount} te laat</Text>
											</View>
										)}
									</View>

									<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
										{(
											[
												{ id: 'all', label: `Alle (${dossierOrders.length})` },
												{ id: 'open', label: `Open (${openCount})` },
												{ id: 'overdue', label: `Te laat (${overdueCount})` },
												{ id: 'delivered', label: `Geleverd (${deliveredCount})` },
											] as const
										).map((f) => {
											const isSel = orderStatusFilter === f.id;
											return (
												<TouchableOpacity
													key={f.id}
													activeOpacity={0.8}
													onPress={() => setOrderStatusFilter(f.id)}
													style={[
														styles.miniTag,
														{
															paddingHorizontal: 10,
															paddingVertical: 5,
															backgroundColor: isSel ? theme.accentSoft : theme.card,
															borderColor: isSel ? theme.accent : theme.border,
														},
													]}
												>
													<Text style={{ fontSize: 11, fontWeight: '700', color: isSel ? theme.accent : theme.textMuted }}>{f.label}</Text>
												</TouchableOpacity>
											);
										})}
									</ScrollView>

									<View style={[styles.lookupBar, { backgroundColor: theme.card, borderColor: theme.border, flex: 0 }]}>
										<Search size={15} color={theme.textMuted} />
										<TextInput
											value={tabSearch}
											onChangeText={setTabSearch}
											placeholder="Zoek bestelbon, leverancier of ref..."
											placeholderTextColor={theme.textMuted}
											style={[styles.searchInput, { color: theme.text, fontSize: 13 }]}
										/>
										{Boolean(tabSearch) && (
											<TouchableOpacity activeOpacity={0.7} onPress={() => setTabSearch('')}>
												<X size={14} color={theme.textMuted} />
											</TouchableOpacity>
										)}
									</View>

									{loadingDossierOrders ? (
										<ActivityIndicator size="small" color={theme.accent} style={{ paddingVertical: 16 }} />
									) : filteredOrders.length === 0 ? (
										<View style={[styles.sectionCard, { borderColor: theme.border }]}>
											<Text style={{ fontSize: 12, color: theme.textMuted }}>Geen bestelbonnen gevonden voor dit dossier/project.</Text>
										</View>
									) : (
										<View style={[styles.sectionCard, { borderColor: theme.border, padding: 0, overflow: 'hidden' }]}>
											{filteredOrders.map((order, idx) => {
												const isOverdue = !order.delivered && Boolean(order.deliveryDate) && order.deliveryDate < todayIso;
												const statusLabel = order.delivered ? 'Geleverd' : isOverdue ? 'Te laat' : order.backorder ? 'Backorder' : order.partialDelivery ? 'Deels' : 'Open';
												const statusColor = order.delivered ? theme.accentGreen : isOverdue || order.backorder ? theme.accentRed : theme.accentOrange;
												const isExp = expandedOrderId === order.id;
												const lines = orderLinesByOrderId[order.id];
												const isLoadingLines = loadingOrderId === order.id;
												return (
													<View
														key={order.id}
														style={{
															borderTopWidth: idx > 0 ? 1 : 0,
															borderTopColor: theme.border,
														}}
													>
														<TouchableOpacity
															activeOpacity={0.8}
															onPress={() => {
																if (isExp) {
																	setExpandedOrderId(null);
																	return;
																}
																setExpandedOrderId(order.id);
																if (!orderLinesByOrderId[order.id]) {
																	setLoadingOrderId(order.id);
																	void fetchCafcaOrderDetail(order.id, metadata.domain)
																		.then((res) => {
																			setOrderLinesByOrderId((prev) => ({ ...prev, [order.id]: res?.lines || [] }));
																		})
																		.catch(() => {
																			setOrderLinesByOrderId((prev) => ({ ...prev, [order.id]: [] }));
																		})
																		.finally(() => {
																			setLoadingOrderId((prev) => (prev === order.id ? null : prev));
																		});
																}
															}}
															style={{ padding: 12, gap: 4 }}
														>
															<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
																<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
																	{isExp ? <ChevronDown size={14} color={theme.textMuted} /> : <ChevronRight size={14} color={theme.textMuted} />}
																	<View style={[styles.miniTag, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}>
																		<Text style={{ fontSize: 10, fontWeight: '800', color: theme.accent }}>{order.id}</Text>
																	</View>
																	<Text style={{ fontSize: 13, fontWeight: '700', color: theme.text, flex: 1 }} numberOfLines={1}>
																		{order.supplierName || 'Onbekend'}
																	</Text>
																</View>
																<View style={[styles.miniTag, { backgroundColor: theme.recessed, borderColor: statusColor }]}>
																	<Text style={{ fontSize: 10, fontWeight: '700', color: statusColor }}>{statusLabel}</Text>
																</View>
															</View>
															<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
																<Text style={{ flex: 1, fontSize: 11, color: theme.textMuted }} numberOfLines={1}>
																	{[
																		order.projectId,
																		order.ref ? `Ref: ${order.ref}` : '',
																		order.deliveryDate ? `Lev: ${order.deliveryDate.slice(0, 10)}` : order.date ? order.date.slice(0, 10) : '',
																	]
																		.filter(Boolean)
																		.join(' · ')}
																</Text>
																<Text style={{ fontSize: 12, fontWeight: '700', color: theme.text }}>
																	€ {order.totalPrice.toLocaleString('nl-BE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
																</Text>
															</View>
														</TouchableOpacity>
														{isExp && (
															<View style={{ borderTopWidth: 1, borderTopColor: theme.border, backgroundColor: theme.recessed, padding: 10, gap: 6 }}>
																{isLoadingLines ? (
																	<ActivityIndicator size="small" color={theme.accent} style={{ paddingVertical: 8 }} />
																) : !lines || lines.length === 0 ? (
																	<Text style={{ fontSize: 11, color: theme.textMuted }}>Geen bestelbonregels gevonden.</Text>
																) : (
																	lines.map((ln, lIdx) => (
																		<View
																			key={`${ln.seqNr}-${lIdx}`}
																			style={{
																				flexDirection: 'row',
																				justifyContent: 'space-between',
																				alignItems: 'center',
																				gap: 8,
																				paddingTop: lIdx > 0 ? 6 : 0,
																				borderTopWidth: lIdx > 0 ? 1 : 0,
																				borderTopColor: theme.border,
																			}}
																		>
																			<View style={{ flex: 1, minWidth: 0 }}>
																				<Text style={{ fontSize: 12, fontWeight: '600', color: theme.text }} numberOfLines={2}>
																					{ln.description || ln.sku || ln.ean || '—'}
																				</Text>
																				{ln.sku || ln.ean ? <Text style={{ fontSize: 10, color: theme.textMuted }}>{ln.sku || ln.ean}</Text> : null}
																			</View>
																			<Text
																				style={{ fontSize: 11, fontWeight: '700', color: ln.quantityDelivered >= ln.quantity ? theme.accentGreen : theme.text }}
																			>
																				{ln.quantityDelivered}/{ln.quantity}
																			</Text>
																		</View>
																	))
																)}
															</View>
														)}
													</View>
												);
											})}
										</View>
									)}
								</View>
							);
						})()}

					{activeTab === 'subdossiers' && (
						<View style={[styles.sectionCard, { borderColor: theme.border }]}>
							<Text style={[styles.sectionHeading, { color: theme.textMuted }]}>ALLE SUBDOSSIERS ({projects.length})</Text>
							{projects.length === 0 ? (
								<Text style={{ fontSize: 12, color: theme.textMuted }}>Geen subdossiers gekoppeld.</Text>
							) : (
								projects.map((p, idx) => {
									const pStage = resolveStageInfo(p.status).stage;
									return (
										<View key={p.id} style={[styles.subprojectRow, { borderTopColor: theme.border }]}>
											<View style={{ flex: 1, minWidth: 0, gap: 3 }}>
												<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
													<Text style={{ fontSize: 11, fontWeight: '800', color: theme.accent }}>P{idx + 1}</Text>
													<Text style={{ fontSize: 11, fontWeight: '700', color: theme.textMuted }}>{p.subdossierLabel || p.projectCode || '-'}</Text>
													{p.discipline ? <Text style={{ fontSize: 10, fontWeight: '600', color: theme.textMuted }}>· {p.discipline}</Text> : null}
												</View>
												<Text style={{ fontSize: 13, fontWeight: '700', color: theme.text }}>{p.name}</Text>
												{(p.hasTrikker || p.hasCanbus || p.duotecnoVersion) && (
													<View style={{ flexDirection: 'row', gap: 6, marginTop: 2 }}>
														{p.hasTrikker && (
															<View style={[styles.miniTag, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
																<Text style={{ fontSize: 10, fontWeight: '700', color: theme.text }}>Trikker</Text>
															</View>
														)}
														{(p.hasCanbus || p.duotecnoVersion) && (
															<View style={[styles.miniTag, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
																<Text style={{ fontSize: 10, fontWeight: '700', color: theme.text }}>Duotecno{p.duotecnoVersion ? ` ${p.duotecnoVersion}` : ''}</Text>
															</View>
														)}
													</View>
												)}
											</View>
											<View style={[styles.stageBadge, { backgroundColor: `${pStage.color}20`, borderColor: `${pStage.color}55` }]}>
												<View style={[styles.stageDot, { backgroundColor: pStage.color }]} />
												<Text style={{ fontSize: 9, fontWeight: '700', color: pStage.color }}>{pStage.label.toUpperCase()}</Text>
											</View>
										</View>
									);
								})
							)}
						</View>
					)}

					{activeTab === 'mails' &&
						(() => {
							const q = tabSearch.trim().toLowerCase();
							const scopedMails = mailThreads.filter((thread: any) => {
								if (selectedProject && thread.projectId && thread.projectId !== selectedProject.id) return false;
								if (!q) return true;
								const msgText = Array.isArray(thread.messages) ? thread.messages.map((m: any) => `${m.from?.name || ''} ${m.from?.email || ''} ${m.bodyPreview || ''}`).join(' ') : '';
								return `${thread.subject || ''} ${thread.snippet || ''} ${msgText}`.toLowerCase().includes(q);
							});
							return (
								<View style={{ gap: 10 }}>
									<View style={[styles.lookupBar, { backgroundColor: theme.card, borderColor: theme.border, flex: 0 }]}>
										<Search size={15} color={theme.textMuted} />
										<TextInput
											value={tabSearch}
											onChangeText={setTabSearch}
											placeholder="Zoek in projectmails..."
											placeholderTextColor={theme.textMuted}
											style={[styles.searchInput, { color: theme.text, fontSize: 13 }]}
										/>
										{Boolean(tabSearch) && (
											<TouchableOpacity activeOpacity={0.7} onPress={() => setTabSearch('')}>
												<X size={14} color={theme.textMuted} />
											</TouchableOpacity>
										)}
									</View>
									{scopedMails.length === 0 ? (
										<View style={[styles.sectionCard, { borderColor: theme.border }]}>
											<Text style={{ fontSize: 12, color: theme.textMuted }}>Geen projectmails gevonden voor dit dossier.</Text>
										</View>
									) : (
										scopedMails.map((thread) => {
											const isExp = expandedMailId === thread.id;
											return (
												<View key={thread.id} style={[styles.sectionCard, { backgroundColor: theme.card, borderColor: theme.border, gap: 6 }]}>
													<TouchableOpacity
														activeOpacity={0.8}
														onPress={() => setExpandedMailId(isExp ? null : thread.id)}
														style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}
													>
														<View style={{ flex: 1 }}>
															<Text style={{ fontSize: 13, fontWeight: '700', color: theme.text }}>{thread.subject || '(Geen onderwerp)'}</Text>
															{thread.snippet ? (
																<Text style={{ fontSize: 11, color: theme.textMuted, marginTop: 2 }} numberOfLines={isExp ? undefined : 2}>
																	{thread.snippet}
																</Text>
															) : null}
														</View>
														<View style={{ alignItems: 'flex-end', gap: 2 }}>
															<Text style={{ fontSize: 10, color: theme.textMuted }}>{formatShortDate(thread.lastMessageAt)}</Text>
															{thread.messageCount ? <Text style={{ fontSize: 10, fontWeight: '700', color: theme.accent }}>{thread.messageCount} berichten</Text> : null}
														</View>
													</TouchableOpacity>
													{isExp && Array.isArray(thread.messages) && thread.messages.length > 0 && (
														<View style={{ borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 8, gap: 8 }}>
															{thread.messages.map((m) => (
																<View key={m.id} style={[styles.mailMsgBox, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
																	<View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 6 }}>
																		<Text style={{ fontSize: 11, fontWeight: '700', color: theme.text }} numberOfLines={1}>
																			{m.from?.name || m.from?.email || 'Onbekend'}
																		</Text>
																		<Text style={{ fontSize: 10, color: theme.textMuted }}>{formatShortDate(m.sentAt)}</Text>
																	</View>
																	<Text style={{ fontSize: 12, color: theme.text, marginTop: 3 }}>{m.bodyText || m.bodyPreview || ''}</Text>
																</View>
															))}
														</View>
													)}
												</View>
											);
										})
									)}
								</View>
							);
						})()}

					{activeTab === 'timeline' && (
						<View style={{ gap: 10 }}>
							{/* Quick note composer */}
							<View style={[styles.sectionCard, { borderColor: theme.border }]}>
								<View style={styles.searchRow}>
									<TextInput
										value={timelineNote}
										onChangeText={setTimelineNote}
										placeholder="Voeg notitie toe aan tijdlijn..."
										placeholderTextColor={theme.textMuted}
										style={[styles.noteInput, { backgroundColor: theme.recessed, color: theme.text, borderColor: theme.border }]}
									/>
									<TouchableOpacity
										activeOpacity={0.85}
										disabled={savingNote || !timelineNote.trim()}
										onPress={() => void handleAddTimelineNote()}
										style={[styles.addBtn, { backgroundColor: theme.accent, opacity: savingNote || !timelineNote.trim() ? 0.45 : 1 }]}
									>
										{savingNote ? <ActivityIndicator size="small" color={theme.accentOnPrimary} /> : <Plus size={16} color={theme.accentOnPrimary} strokeWidth={2.4} />}
									</TouchableOpacity>
								</View>
							</View>

							{timelineEvents.length === 0 ? (
								<View style={[styles.sectionCard, { borderColor: theme.border }]}>
									<Text style={{ fontSize: 12, color: theme.textMuted }}>Nog geen tijdlijn-activiteit geregistreerd.</Text>
								</View>
							) : (
								timelineEvents.map((ev) => (
									<View key={ev.id} style={[styles.sectionCard, { backgroundColor: theme.card, borderColor: theme.border, gap: 4 }]}>
										<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
											<View style={[styles.miniTag, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}>
												<Text style={{ fontSize: 9, fontWeight: '800', color: theme.accent }}>{String(ev.category || 'update').toUpperCase()}</Text>
											</View>
											<Text style={{ fontSize: 10, color: theme.textMuted }}>{formatShortDate(ev.occurredAt)}</Text>
										</View>
										<Text style={{ fontSize: 13, fontWeight: '700', color: theme.text }}>{ev.title}</Text>
										{ev.description ? <Text style={{ fontSize: 12, color: theme.textMuted }}>{ev.description}</Text> : null}
										{ev.actorName ? <Text style={{ fontSize: 10, color: theme.textMuted }}>Door {ev.actorName}</Text> : null}
									</View>
								))
							)}
						</View>
					)}

					{activeTab === 'werkbonnen' &&
						(() => {
							const scopedWerkbonnen = werkbonnen.filter((w) => !selectedProject || w.projectId === selectedProject.id);
							return (
								<View style={{ gap: 10 }}>
									<View style={[styles.sectionCard, { borderColor: theme.border }]}>
										<Text style={[styles.sectionHeading, { color: theme.textMuted }]}>WERKBONNEN ({scopedWerkbonnen.length})</Text>
										{scopedWerkbonnen.length === 0 ? (
											<Text style={{ fontSize: 12, color: theme.textMuted }}>Geen werkbonnen gekoppeld.</Text>
										) : (
											scopedWerkbonnen.map((wb) => (
												<View key={wb.id} style={[styles.subprojectRow, { borderTopColor: theme.border }]}>
													<View style={{ flex: 1 }}>
														<Text style={{ fontSize: 13, fontWeight: '700', color: theme.text }}>{wb.title || wb.code || wb.id}</Text>
														<Text style={{ fontSize: 11, color: theme.textMuted }}>
															{[wb.code, wb.date ? formatShortDate(wb.date) : '', wb.technician].filter(Boolean).join(' · ')}
														</Text>
													</View>
													{wb.status ? (
														<View style={[styles.miniTag, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
															<Text style={{ fontSize: 10, fontWeight: '700', color: theme.text }}>{wb.status}</Text>
														</View>
													) : null}
												</View>
											))
										)}
									</View>
								</View>
							);
						})()}

					{activeTab === 'programmatie' &&
						(() => {
							const progEvents = timelineEvents.filter(isProgrammatieEvent);
							const scopeId = selectedProjectId !== 'all' ? selectedProjectId : '__dossier__';
							const casambi = (activeDossier.casambiNetworks || []).find((n) => n.scopeId === scopeId) || null;
							return (
								<View>
									{casambi && (casambi.networkName || casambi.networkId || casambi.adminEmail || casambi.notes) && (
										<View style={[styles.sectionCard, { borderColor: theme.border }]}>
											<Text style={[styles.sectionHeading, { color: theme.textMuted }]}>CASAMBI NETWERK</Text>
											{casambi.networkName ? (
												<View style={styles.detailRow}>
													<Text style={[styles.detailLabel, { color: theme.textMuted }]}>Netwerk</Text>
													<Text style={[styles.detailValue, { color: theme.text }]}>{casambi.networkName}</Text>
												</View>
											) : null}
											{casambi.networkId ? (
												<View style={styles.detailRow}>
													<Text style={[styles.detailLabel, { color: theme.textMuted }]}>Netwerk ID</Text>
													<Text style={[styles.detailValue, { color: theme.text }]}>{casambi.networkId}</Text>
												</View>
											) : null}
											{casambi.adminEmail ? (
												<View style={styles.detailRow}>
													<Text style={[styles.detailLabel, { color: theme.textMuted }]}>Admin</Text>
													<Text style={[styles.detailValue, { color: theme.text }]}>{casambi.adminEmail}</Text>
												</View>
											) : null}
											{casambi.notes ? (
												<View style={styles.detailRow}>
													<Text style={[styles.detailLabel, { color: theme.textMuted }]}>Notitie</Text>
													<Text style={[styles.detailValue, { color: theme.text }]}>{casambi.notes}</Text>
												</View>
											) : null}
										</View>
									)}
									{PROGRAMMATIE_PLATFORMS.map((plat) => {
										const list = progEvents.filter((ev) => classifyProgrammatiePlatform(ev) === plat.id);
										if (list.length === 0) return null;
										return (
											<View key={plat.id} style={[styles.sectionCard, { borderColor: theme.border }]}>
												<Text style={[styles.sectionHeading, { color: theme.textMuted }]}>
													{plat.label.toUpperCase()} ({list.length})
												</Text>
												{list.map((ev) => (
													<View key={ev.id} style={[styles.subprojectRow, { borderTopColor: theme.border }]}>
														<View style={{ flex: 1 }}>
															<Text style={{ fontSize: 13, fontWeight: '700', color: theme.text }}>{ev.title}</Text>
															{ev.description ? (
																<Text style={{ fontSize: 11, color: theme.textMuted }} numberOfLines={2}>
																	{ev.description}
																</Text>
															) : null}
														</View>
														<Text style={{ fontSize: 10, color: theme.textMuted }}>{formatShortDate(ev.occurredAt)}</Text>
													</View>
												))}
											</View>
										);
									})}
									{progEvents.length === 0 && !casambi && (
										<View style={[styles.sectionCard, { borderColor: theme.border }]}>
											<Text style={{ fontSize: 12, color: theme.textMuted }}>Nog geen programmatie-bestanden of updates gevonden.</Text>
										</View>
									)}
								</View>
							);
						})()}
				</ScrollView>

				<Modal visible={labelModalOpen} transparent animationType="fade" onRequestClose={() => !printingLabel && setLabelModalOpen(false)}>
					<View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 20 }}>
						<View style={{ backgroundColor: theme.card, borderColor: theme.border, borderWidth: 1, borderRadius: 16, padding: 18, gap: 12, maxHeight: '80%' }}>
							<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
								<Text style={{ fontSize: 16, fontWeight: '800', color: theme.text, flex: 1 }}>Projectlabel afdrukken</Text>
								<TouchableOpacity onPress={() => !printingLabel && setLabelModalOpen(false)} style={{ padding: 4 }}>
									<X size={18} color={theme.textMuted} />
								</TouchableOpacity>
							</View>

							<Text style={{ fontSize: 12, color: theme.textMuted }}>Kies het project waarvan je een sticker wilt afdrukken:</Text>

							<ScrollView style={{ maxHeight: 240 }} contentContainerStyle={{ gap: 6 }}>
								{projects.map((p, idx) => {
									const pCode = String(p.projectCode || p.id || '').trim();
									if (!pCode) return null;
									const isSel = labelProjectCode === pCode;
									const title = cleanProjectCardTitle(p, activeDossier);
									return (
										<TouchableOpacity
											key={p.id || pCode}
											activeOpacity={0.8}
											disabled={printingLabel}
											onPress={() => {
												setLabelProjectCode(pCode);
												setLabelFeedback(null);
											}}
											style={{
												flexDirection: 'row',
												alignItems: 'center',
												justifyContent: 'space-between',
												gap: 10,
												paddingHorizontal: 12,
												paddingVertical: 10,
												borderRadius: 10,
												borderWidth: 1,
												borderColor: isSel ? theme.accent : theme.border,
												backgroundColor: isSel ? theme.accentSoft : theme.recessed,
											}}
										>
											<View style={{ flex: 1, minWidth: 0, gap: 2 }}>
												<Text style={{ fontSize: 11, fontWeight: '800', color: isSel ? theme.accent : theme.textMuted }} numberOfLines={1}>
													P{idx + 1} · {pCode}
												</Text>
												<Text style={{ fontSize: 13, fontWeight: '700', color: theme.text }} numberOfLines={1}>
													{p.subdossierLabel || title}
												</Text>
											</View>
											{isSel && <Check size={16} color={theme.accent} strokeWidth={2.5} />}
										</TouchableOpacity>
									);
								})}
							</ScrollView>

							<View
								style={{
									flexDirection: 'row',
									alignItems: 'center',
									justifyContent: 'space-between',
									padding: 10,
									borderRadius: 10,
									borderWidth: 1,
									borderColor: theme.border,
									backgroundColor: theme.recessed,
								}}
							>
								<Text style={{ fontSize: 12, fontWeight: '700', color: theme.textMuted }}>Aantal labels</Text>
								<View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
									<TouchableOpacity
										activeOpacity={0.8}
										disabled={printingLabel}
										onPress={() => setLabelCopies((c) => Math.max(1, c - 1))}
										style={{
											width: 32,
											height: 32,
											borderRadius: 8,
											borderWidth: 1,
											borderColor: theme.border,
											backgroundColor: theme.card,
											alignItems: 'center',
											justifyContent: 'center',
										}}
									>
										<Text style={{ fontSize: 16, fontWeight: '800', color: theme.text }}>-</Text>
									</TouchableOpacity>
									<Text style={{ minWidth: 24, textAlign: 'center', fontSize: 14, fontWeight: '800', color: theme.text }}>{labelCopies}</Text>
									<TouchableOpacity
										activeOpacity={0.8}
										disabled={printingLabel}
										onPress={() => setLabelCopies((c) => Math.min(20, c + 1))}
										style={{
											width: 32,
											height: 32,
											borderRadius: 8,
											borderWidth: 1,
											borderColor: theme.border,
											backgroundColor: theme.card,
											alignItems: 'center',
											justifyContent: 'center',
										}}
									>
										<Text style={{ fontSize: 16, fontWeight: '800', color: theme.text }}>+</Text>
									</TouchableOpacity>
								</View>
							</View>

							{labelFeedback && (
								<View
									style={{
										padding: 10,
										borderRadius: 9,
										borderWidth: 1,
										borderColor: labelFeedback.ok ? theme.accentBorder : theme.accentRed,
										backgroundColor: labelFeedback.ok ? theme.accentSoft : theme.recessed,
									}}
								>
									<Text style={{ fontSize: 12, fontWeight: '700', color: labelFeedback.ok ? theme.accent : theme.accentRed }}>{labelFeedback.text}</Text>
								</View>
							)}

							<View style={{ flexDirection: 'row', gap: 10, marginTop: 2 }}>
								<TouchableOpacity
									activeOpacity={0.85}
									disabled={printingLabel}
									onPress={() => setLabelModalOpen(false)}
									style={{
										flex: 1,
										height: 42,
										borderRadius: 10,
										borderWidth: 1,
										borderColor: theme.border,
										backgroundColor: theme.recessed,
										alignItems: 'center',
										justifyContent: 'center',
									}}
								>
									<Text style={{ fontSize: 13, fontWeight: '700', color: theme.text }}>Sluiten</Text>
								</TouchableOpacity>
								<TouchableOpacity
									activeOpacity={0.85}
									disabled={printingLabel || !labelProjectCode}
									onPress={async () => {
										if (!labelProjectCode || printingLabel) return;
										setPrintingLabel(true);
										setLabelFeedback(null);
										try {
											const res = await printCafcaProjectLabel({ projectId: labelProjectCode, copies: labelCopies }, metadata.domain);
											if (res?.success) {
												void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
												setLabelFeedback({ ok: true, text: `Label ${labelProjectCode} (${labelCopies}x) verzonden naar ${res.printerIp || 'labelprinter'}.` });
											} else {
												setLabelFeedback({ ok: false, text: res?.error || 'Projectlabel afdrukken mislukt.' });
											}
										} catch (err: any) {
											setLabelFeedback({ ok: false, text: err?.message || 'Projectlabel afdrukken mislukt.' });
										} finally {
											setPrintingLabel(false);
										}
									}}
									style={{
										flex: 1,
										height: 42,
										borderRadius: 10,
										backgroundColor: theme.accent,
										opacity: printingLabel || !labelProjectCode ? 0.55 : 1,
										alignItems: 'center',
										justifyContent: 'center',
									}}
								>
									<Text style={{ fontSize: 13, fontWeight: '800', color: theme.accentOnPrimary }}>{printingLabel ? 'Afdrukken...' : 'Label afdrukken'}</Text>
								</TouchableOpacity>
							</View>
						</View>
					</View>
				</Modal>
			</View>
		);
	}

	// --- OVERVIEW LIST VIEW ---
	return (
		<View style={[styles.container, { backgroundColor: theme.background }]}>
			{/* Header (exact zoals Stock) */}
			<View style={[styles.topHeader, { backgroundColor: theme.foreground, borderBottomColor: theme.border }]}>
				<View style={styles.headerTopRow}>
					<View style={[styles.lookupBar, { backgroundColor: theme.card, borderColor: theme.border }]}>
						<Search size={16} color={theme.textMuted} />
						<TextInput
							value={search}
							onChangeText={setSearch}
							placeholder="Zoek dossier, project, klant of adres..."
							placeholderTextColor={theme.textMuted}
							autoCapitalize="none"
							returnKeyType="search"
							style={[styles.searchInput, { color: theme.text, fontSize: 13 }]}
						/>
						{search.length > 0 && (
							<TouchableOpacity activeOpacity={0.7} onPress={() => setSearch('')}>
								<X size={15} color={theme.textMuted} />
							</TouchableOpacity>
						)}
					</View>
					<MobileDevHeaderButton metadata={metadata} theme={theme} />
					{onOpenAccount && (
						<TouchableOpacity activeOpacity={0.8} onPress={onOpenAccount} style={[styles.userAvatarBtn, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}>
							<Text style={[styles.userAvatarText, { color: theme.accent }]}>{getInitials(metadata.activeUserName)}</Text>
						</TouchableOpacity>
					)}
				</View>
			</View>

			{/* Active Dossiers Flat List */}
			<ScrollView
				contentContainerStyle={styles.listContent}
				refreshControl={
					<RefreshControl
						refreshing={refreshing}
						onRefresh={() => {
							setRefreshing(true);
							void loadDossiers(debouncedSearch, true);
						}}
						tintColor={theme.accent}
					/>
				}
			>
				{loading && visibleDossiers.length === 0 ? (
					<View style={styles.loaderBox}>
						<ActivityIndicator size="small" color={theme.accent} />
					</View>
				) : loadError && visibleDossiers.length === 0 ? (
					<View style={[styles.emptyBox, { borderColor: theme.accentRed, margin: 16 }]}>
						<Text style={{ fontSize: 13, fontWeight: '700', color: theme.accentRed }}>Dossiers laden mislukt</Text>
						<Text style={{ fontSize: 12, color: theme.textMuted, textAlign: 'center' }}>{loadError}</Text>
						<TouchableOpacity
							activeOpacity={0.8}
							onPress={() => {
								setLoading(true);
								void loadDossiers(debouncedSearch, true);
							}}
							style={{ marginTop: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, backgroundColor: theme.accent }}
						>
							<Text style={{ fontSize: 12, fontWeight: '700', color: theme.accentOnPrimary }}>Opnieuw proberen</Text>
						</TouchableOpacity>
					</View>
				) : visibleDossiers.length === 0 ? (
					<View style={[styles.emptyBox, { borderColor: theme.border, margin: 16 }]}>
						<Text style={{ fontSize: 13, fontWeight: '700', color: theme.text }}>Geen actieve dossiers gevonden</Text>
						<Text style={{ fontSize: 12, color: theme.textMuted, textAlign: 'center' }}>
							{debouncedSearch ? 'Pas je zoekopdracht aan om andere actieve dossiers te vinden.' : 'Er zijn momenteel geen actieve dossiers beschikbaar.'}
						</Text>
					</View>
				) : (
					<View style={{ flex: 1 }}>
						{visibleDossiers.map((d) => {
							const { stage } = resolveStageInfo(getEffectiveDossierStatus(d));
							const subLine = [d.clientName && d.clientName !== d.name ? d.clientName : '', d.address || ''].filter(Boolean).join(' · ');

							return (
								<TouchableOpacity
									key={d.id}
									activeOpacity={0.75}
									onPress={() => void openDossierWorkspace(d)}
									style={[styles.dossierRow, { borderBottomWidth: 1, borderBottomColor: theme.border }]}
								>
									<View style={{ flex: 1, minWidth: 0, gap: 2 }}>
										<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
											<View style={[styles.stageDot, { backgroundColor: stage.color }]} />
											<Text style={{ fontSize: 11, fontWeight: '700', color: theme.textMuted }}>{d.dossierCode}</Text>
											<Text style={{ fontSize: 10, fontWeight: '700', color: stage.color }}>· {stage.label}</Text>
										</View>
										<Text style={{ fontSize: 14, fontWeight: '700', color: theme.text }} numberOfLines={1}>
											{d.name}
										</Text>
										{subLine ? (
											<Text style={{ fontSize: 12, color: theme.textMuted }} numberOfLines={1}>
												{subLine}
											</Text>
										) : null}
									</View>
									<ChevronRight size={16} color={theme.textMuted} strokeWidth={2} />
								</TouchableOpacity>
							);
						})}
					</View>
				)}
			</ScrollView>
		</View>
	);
}

const styles = StyleSheet.create({
	container: { flex: 1 },
	topHeader: {
		paddingHorizontal: 16,
		paddingTop: 12,
		paddingBottom: 10,
		borderBottomWidth: 1,
		gap: 10,
	},
	headerTopRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 12,
	},
	lookupBar: {
		flex: 1,
		height: 38,
		borderRadius: 9,
		borderWidth: 1,
		paddingHorizontal: 10,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	userAvatarBtn: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
	userAvatarText: { fontSize: 12, fontWeight: '800', letterSpacing: 0.4 },
	iconBtn: {
		width: 34,
		height: 34,
		borderRadius: 9,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	searchInput: { flex: 1, fontSize: 13, paddingVertical: 0 },
	filterRow: { gap: 6, paddingVertical: 2 },
	filterChip: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 5,
		paddingHorizontal: 10,
		paddingVertical: 5,
		borderRadius: 999,
		borderWidth: 1,
	},
	listContent: { minHeight: '100%' },
	loaderBox: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 48 },
	emptyBox: {
		borderRadius: 12,
		borderWidth: 1,
		padding: 24,
		alignItems: 'center',
		gap: 6,
	},
	dossierRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 10,
		paddingHorizontal: 16,
		paddingVertical: 13,
	},
	dossierCard: {
		borderRadius: 12,
		borderWidth: 1,
		padding: 13,
		gap: 8,
	},
	cardTopRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 8,
	},
	codePill: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 5,
		paddingHorizontal: 8,
		paddingVertical: 3,
		borderRadius: 6,
		borderWidth: 1,
	},
	stageDot: { width: 6, height: 6, borderRadius: 3 },
	stageBadge: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 5,
		paddingHorizontal: 8,
		paddingVertical: 3,
		borderRadius: 999,
		borderWidth: 1,
	},
	cardTitle: { fontSize: 15, fontWeight: '700', letterSpacing: -0.2 },
	metaLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
	cardBottomRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingTop: 4,
		gap: 8,
	},
	miniTag: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 4,
		paddingHorizontal: 7,
		paddingVertical: 2,
		borderRadius: 6,
		borderWidth: 1,
	},
	activePill: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 4,
	},
	detailHeader: {
		paddingHorizontal: 14,
		paddingTop: 12,
		paddingBottom: 10,
		borderBottomWidth: 1,
		gap: 10,
	},
	detailHeaderTop: {
		flexDirection: 'row',
		alignItems: 'flex-start',
		gap: 10,
	},
	detailTitle: { fontSize: 16, fontWeight: '800', marginTop: 4, letterSpacing: -0.2 },
	progressSection: { gap: 5 },
	progressTrack: { height: 6, borderRadius: 999, borderWidth: 1, overflow: 'hidden' },
	progressFill: { height: '100%', borderRadius: 999 },
	progressLabelsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
	tabSelectorBtn: {
		height: 36,
		borderRadius: 9,
		borderWidth: 1,
		paddingHorizontal: 12,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	tabSelectorMenu: {
		borderRadius: 10,
		borderWidth: 1,
		overflow: 'hidden',
	},
	tabSelectorOption: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 12,
		paddingVertical: 10,
	},
	detailBody: { minHeight: '100%' },
	sectionCard: {
		borderBottomWidth: 1,
		paddingHorizontal: 16,
		paddingVertical: 14,
		gap: 8,
	},
	sectionHeading: { fontSize: 10, fontWeight: '800', letterSpacing: 0.7 },
	detailRow: {
		flexDirection: 'row',
		alignItems: 'flex-start',
		gap: 10,
		paddingVertical: 3,
	},
	detailLabel: { width: 78, fontSize: 12, fontWeight: '600' },
	detailValue: { flex: 1, fontSize: 12, fontWeight: '600' },
	subprojectRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 10,
		paddingVertical: 9,
		borderTopWidth: 1,
	},
	mailMsgBox: {
		borderRadius: 8,
		borderWidth: 1,
		padding: 9,
	},
	searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
	noteInput: {
		flex: 1,
		height: 36,
		borderRadius: 8,
		borderWidth: 1,
		paddingHorizontal: 10,
		fontSize: 13,
	},
	addBtn: {
		width: 36,
		height: 36,
		borderRadius: 8,
		alignItems: 'center',
		justifyContent: 'center',
	},
	roadmapStagePill: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 5,
		paddingHorizontal: 9,
		paddingVertical: 4,
		borderRadius: 999,
		borderWidth: 1,
	},
	roadmapChip: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 5,
		paddingHorizontal: 9,
		paddingVertical: 5,
		borderRadius: 8,
		borderWidth: 1,
		maxWidth: 190,
	},
});
