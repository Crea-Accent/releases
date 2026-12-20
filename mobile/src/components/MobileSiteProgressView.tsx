/** @format */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Check, ChevronDown, ChevronRight, Minus, Plus, RefreshCw, Save } from '../icons';
import { fetchDossierSiteProgress, saveDossierSiteProgress, type SiteProgressEstimate, type SiteProgressLineItem } from '../api';
import { type MobileThemePalette } from '../theme';

interface MobileSiteProgressViewProps {
	dossierId: string;
	projectCode?: string;
	userId?: string;
	domain?: string;
	theme: MobileThemePalette;
}

const formatEur = (v: number) => new Intl.NumberFormat('nl-BE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(Number.isFinite(v) ? v : 0);
const formatHours = (v: number) => `${(Math.round((Number.isFinite(v) ? v : 0) * 10) / 10).toString().replace('.', ',')}u`;

const isRoughLaborPhase = (p: { code: string; phaseGroup?: string }): boolean => {
	const code = String(p.code || '').toUpperCase();
	const grp = String(p.phaseGroup || '').toUpperCase();
	return grp === 'RUW' || grp === 'AF' || code.startsWith('PLFLEX') || code.startsWith('PLHELIA') || code.startsWith('PLBUIS') || code.startsWith('PLKABEL');
};

const computePhaseRatio = (ln: Pick<SiteProgressLineItem, 'laborPhases' | 'completedPhases' | 'costSplit'>): number => {
	const phases = ln.laborPhases || [];
	const done = ln.completedPhases || [];
	if (phases.length === 0 || done.length === 0) return 0;
	const weight = (p: { hours: number; price: number }) => (p.price > 0 ? p.price : p.hours);
	const totalWeight = phases.reduce((s, p) => s + weight(p), 0);
	const doneWeight = phases.filter((p) => done.includes(p.code)).reduce((s, p) => s + weight(p), 0);
	const laborDone = totalWeight > 0 ? Math.min(1, Math.max(0, doneWeight / totalWeight)) : 0;
	const split = ln.costSplit;
	if (!split) return laborDone;

	const roughPhases = phases.filter((p) => isRoughLaborPhase(p));
	const finishPhases = phases.filter((p) => !isRoughLaborPhase(p));
	const roughTotal = roughPhases.reduce((s, p) => s + weight(p), 0);
	const roughDone = roughPhases.filter((p) => done.includes(p.code)).reduce((s, p) => s + weight(p), 0);
	const finishTotal = finishPhases.reduce((s, p) => s + weight(p), 0);
	const finishDone = finishPhases.filter((p) => done.includes(p.code)).reduce((s, p) => s + weight(p), 0);

	const allDone = phases.every((p) => done.includes(p.code));
	const roughRatio = roughTotal > 0 ? Math.min(1, Math.max(0, roughDone / roughTotal)) : allDone ? 1 : 0;
	const finishRatio = finishTotal > 0 ? Math.min(1, Math.max(0, finishDone / finishTotal)) : allDone ? 1 : 0;

	return Math.min(1, Math.max(0, split.laborRatio * laborDone + split.roughMatRatio * roughRatio + split.finishMatRatio * finishRatio));
};

const computeLineRatio = (ln: Pick<SiteProgressLineItem, 'checked' | 'placedQty' | 'quantity' | 'laborPhases' | 'completedPhases' | 'costSplit'>): number => {
	if (ln.checked) return 1;
	const qtyRatio = ln.quantity > 0 ? Math.min(1, Math.max(0, ln.placedQty / ln.quantity)) : 0;
	return Math.max(computePhaseRatio(ln), qtyRatio);
};

export function MobileSiteProgressView({ dossierId, projectCode, userId, domain, theme }: MobileSiteProgressViewProps) {
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [estimates, setEstimates] = useState<SiteProgressEstimate[]>([]);
	const [availablePhases, setAvailablePhases] = useState<Array<{ code: string; descr: string; phaseGroup?: string; count: number; totalHours: number }>>([]);
	const [selectedPhaseGroup, setSelectedPhaseGroup] = useState<string | null>(null);
	const [selectedPhaseCode, setSelectedPhaseCode] = useState<string | null>(null);
	const [cafcaProgress, setCafcaProgress] = useState<Record<string, number>>({});
	const [expandedEstimates, setExpandedEstimates] = useState<Set<string>>(new Set());
	const [dirty, setDirty] = useState(false);

	const loadData = useCallback(async () => {
		setLoading(true);
		try {
			const res = await fetchDossierSiteProgress(dossierId, {
				projectCode,
				userId,
				domain,
			});
			const list = Array.isArray(res?.estimates) ? res.estimates : [];
			setEstimates(list);
			setAvailablePhases(Array.isArray(res?.availablePhases) ? res.availablePhases : []);
			setSelectedPhaseGroup(null);
			setSelectedPhaseCode(null);
			setCafcaProgress(res?.cafcaProjectProgress || {});
			setExpandedEstimates(new Set());
			setDirty(false);
		} catch (err: any) {
			Alert.alert('Laden mislukt', err?.message || 'Kon werfstatistiek niet ophalen.');
		} finally {
			setLoading(false);
		}
	}, [dossierId, projectCode, userId, domain]);

	useEffect(() => {
		void loadData();
	}, [loadData]);

	const updateLine = (estimateCode: string, chapterKey: string, lineKey: string, updater: (cur: SiteProgressLineItem) => { checked: boolean; placedQty: number; completedPhases?: string[] }) => {
		setDirty(true);
		setEstimates((prev) =>
			prev.map((est) => {
				if (est.estimateCode !== estimateCode) return est;
				const nextChapters = est.chapters.map((ch) => {
					if (ch.chapterKey !== chapterKey) return ch;
					const nextLines = ch.lines.map((ln) => {
						if (ln.lineKey !== lineKey) return ln;
						const nextState = updater(ln);
						return {
							...ln,
							checked: nextState.checked,
							placedQty: nextState.placedQty,
							...(nextState.completedPhases !== undefined ? { completedPhases: nextState.completedPhases } : {}),
						};
					});
					const chPlaced = nextLines.reduce((s, ln) => s + ln.totalPrice * computeLineRatio(ln), 0);
					const chPlacedHours = nextLines.reduce((s, ln) => s + (ln.totalHours || 0) * computeLineRatio(ln), 0);
					return {
						...ch,
						lines: nextLines,
						placedPrice: Math.round(chPlaced * 100) / 100,
						placedHours: Math.round(chPlacedHours * 100) / 100,
						pct: ch.totalPrice > 0 ? Math.min(100, Math.round((chPlaced / ch.totalPrice) * 100)) : 0,
					};
				});
				const estPlaced = nextChapters.reduce((s, ch) => s + ch.placedPrice, 0);
				const estPlacedHours = nextChapters.reduce((s, ch) => s + (ch.placedHours || 0), 0);
				return {
					...est,
					chapters: nextChapters,
					placedPrice: Math.round(estPlaced * 100) / 100,
					placedHours: Math.round(estPlacedHours * 100) / 100,
					pct: est.totalPrice > 0 ? Math.min(100, Math.round((estPlaced / est.totalPrice) * 100)) : 0,
				};
			})
		);
	};

	const handleToggleEstimatePhase = (estimateCode: string, phaseGroupKey: string) => {
		setDirty(true);
		const targetGroup = phaseGroupKey.trim().toUpperCase();
		setEstimates((prev) =>
			prev.map((est) => {
				if (est.estimateCode !== estimateCode) return est;
				const allLines = est.chapters.flatMap((c) => c.lines);
				const matchingLines = allLines.filter((ln) =>
					(ln.laborPhases || []).some(
						(p) =>
							String(p.phaseGroup || p.code || '')
								.trim()
								.toUpperCase() === targetGroup
					)
				);
				if (matchingLines.length === 0) return est;

				const allDone = matchingLines.every((ln) => {
					const targetCodes = (ln.laborPhases || [])
						.filter(
							(p) =>
								String(p.phaseGroup || p.code || '')
									.trim()
									.toUpperCase() === targetGroup
						)
						.map((p) => p.code);
					const done = ln.completedPhases || [];
					return ln.checked || (targetCodes.length > 0 && targetCodes.every((c) => done.includes(c)));
				});

				const nextChapters = est.chapters.map((ch) => {
					const nextLines = ch.lines.map((ln) => {
						const phases = ln.laborPhases || [];
						const targetCodes = phases
							.filter(
								(p) =>
									String(p.phaseGroup || p.code || '')
										.trim()
										.toUpperCase() === targetGroup
							)
							.map((p) => p.code);
						if (targetCodes.length === 0) return ln;
						const curDone = ln.completedPhases || [];
						const nextCompleted = allDone ? curDone.filter((c) => !targetCodes.includes(c)) : Array.from(new Set([...curDone, ...targetCodes]));
						const allPhasesDone = phases.length > 0 && phases.every((p) => nextCompleted.includes(p.code));
						return {
							...ln,
							completedPhases: nextCompleted,
							checked: !allDone ? ln.checked || allPhasesDone : false,
							placedQty: !allDone ? (ln.checked || allPhasesDone ? ln.quantity : ln.placedQty) : allPhasesDone ? ln.placedQty : 0,
						};
					});
					const chPlaced = nextLines.reduce((s, ln) => s + ln.totalPrice * computeLineRatio(ln), 0);
					const chPlacedHours = nextLines.reduce((s, ln) => s + (ln.totalHours || 0) * computeLineRatio(ln), 0);
					return {
						...ch,
						lines: nextLines,
						placedPrice: Math.round(chPlaced * 100) / 100,
						placedHours: Math.round(chPlacedHours * 100) / 100,
						pct: ch.totalPrice > 0 ? Math.min(100, Math.round((chPlaced / ch.totalPrice) * 100)) : 0,
					};
				});
				const estPlaced = nextChapters.reduce((s, ch) => s + ch.placedPrice, 0);
				const estPlacedHours = nextChapters.reduce((s, ch) => s + (ch.placedHours || 0), 0);
				return {
					...est,
					chapters: nextChapters,
					placedPrice: Math.round(estPlaced * 100) / 100,
					placedHours: Math.round(estPlacedHours * 100) / 100,
					pct: est.totalPrice > 0 ? Math.min(100, Math.round((estPlaced / est.totalPrice) * 100)) : 0,
				};
			})
		);
	};

	const phaseGroups = useMemo(() => {
		const labels: Record<string, string> = {
			RUW: 'Ruwbouw',
			PL: 'Plaatsing',
			AF: 'Afbraak',
			WU: 'Werkuren',
		};
		const map = new Map<string, { code: string; descr: string; totalHours: number }>();
		for (const ph of availablePhases) {
			const grp = String(ph.phaseGroup || ph.code || '')
				.trim()
				.toUpperCase();
			if (!grp) continue;
			const cur = map.get(grp) || { code: grp, descr: labels[grp] || grp, totalHours: 0 };
			cur.totalHours = Math.round((cur.totalHours + Number(ph.totalHours || 0)) * 100) / 100;
			map.set(grp, cur);
		}
		return Array.from(map.values()).sort((a, b) => b.totalHours - a.totalHours);
	}, [availablePhases]);

	const visibleSubPhases = useMemo(() => {
		if (!selectedPhaseGroup) return availablePhases;
		return availablePhases.filter(
			(ph) =>
				String(ph.phaseGroup || ph.code || '')
					.trim()
					.toUpperCase() === selectedPhaseGroup
		);
	}, [availablePhases, selectedPhaseGroup]);

	const handleCompletePhaseAll = (targetCode: string, mode: 'code' | 'group') => {
		setDirty(true);
		setEstimates((prev) =>
			prev.map((est) => {
				const nextChapters = est.chapters.map((ch) => {
					const nextLines = ch.lines.map((ln) => {
						const phases = ln.laborPhases || [];
						const matchedCodes = phases.filter((p) => (mode === 'code' ? p.code === targetCode : String(p.phaseGroup || p.code || '').toUpperCase() === targetCode)).map((p) => p.code);
						if (matchedCodes.length === 0) return ln;
						const nextCompleted = Array.from(new Set([...(ln.completedPhases || []), ...matchedCodes]));
						const allPhasesDone = phases.length > 0 && phases.every((p) => nextCompleted.includes(p.code));
						return {
							...ln,
							completedPhases: nextCompleted,
							checked: ln.checked || allPhasesDone,
							placedQty: ln.checked || allPhasesDone ? ln.quantity : ln.placedQty,
						};
					});
					const chPlaced = nextLines.reduce((s, ln) => s + ln.totalPrice * computeLineRatio(ln), 0);
					const chPlacedHours = nextLines.reduce((s, ln) => s + (ln.totalHours || 0) * computeLineRatio(ln), 0);
					return {
						...ch,
						lines: nextLines,
						placedPrice: Math.round(chPlaced * 100) / 100,
						placedHours: Math.round(chPlacedHours * 100) / 100,
						pct: ch.totalPrice > 0 ? Math.min(100, Math.round((chPlaced / ch.totalPrice) * 100)) : 0,
					};
				});
				const estPlaced = nextChapters.reduce((s, ch) => s + ch.placedPrice, 0);
				const estPlacedHours = nextChapters.reduce((s, ch) => s + (ch.placedHours || 0), 0);
				return {
					...est,
					chapters: nextChapters,
					placedPrice: Math.round(estPlaced * 100) / 100,
					placedHours: Math.round(estPlacedHours * 100) / 100,
					pct: est.totalPrice > 0 ? Math.min(100, Math.round((estPlaced / est.totalPrice) * 100)) : 0,
				};
			})
		);
	};

	const handleToggleChapter = (estimateCode: string, chapterKey: string) => {
		setDirty(true);
		setEstimates((prev) =>
			prev.map((est) => {
				if (est.estimateCode !== estimateCode) return est;
				const nextChapters = est.chapters.map((ch) => {
					if (ch.chapterKey !== chapterKey) return ch;
					const matchingLines = ch.lines.filter((ln) => {
						if (!selectedPhaseCode && !selectedPhaseGroup) return true;
						return (ln.laborPhases || []).some((p) => (selectedPhaseCode ? p.code === selectedPhaseCode : String(p.phaseGroup || p.code || '').toUpperCase() === selectedPhaseGroup));
					});
					if (matchingLines.length === 0) return ch;

					const allDone = matchingLines.every((ln) => {
						if (!selectedPhaseCode && !selectedPhaseGroup) return ln.checked;
						const targetCodes = (ln.laborPhases || [])
							.filter((p) => (selectedPhaseCode ? p.code === selectedPhaseCode : String(p.phaseGroup || p.code || '').toUpperCase() === selectedPhaseGroup))
							.map((p) => p.code);
						const done = ln.completedPhases || [];
						return ln.checked || (targetCodes.length > 0 && targetCodes.every((c) => done.includes(c)));
					});

					const nextLines = ch.lines.map((ln) => {
						const phases = ln.laborPhases || [];
						if (!selectedPhaseCode && !selectedPhaseGroup) {
							const nextChecked = !allDone;
							return {
								...ln,
								checked: nextChecked,
								placedQty: nextChecked ? ln.quantity : 0,
								completedPhases: nextChecked ? phases.map((p) => p.code) : [],
							};
						}
						const targetCodes = phases
							.filter((p) => (selectedPhaseCode ? p.code === selectedPhaseCode : String(p.phaseGroup || p.code || '').toUpperCase() === selectedPhaseGroup))
							.map((p) => p.code);
						if (targetCodes.length === 0) return ln;
						const curDone = ln.completedPhases || [];
						const nextCompleted = allDone ? curDone.filter((c) => !targetCodes.includes(c)) : Array.from(new Set([...curDone, ...targetCodes]));
						const allPhasesDone = phases.length > 0 && phases.every((p) => nextCompleted.includes(p.code));
						return {
							...ln,
							completedPhases: nextCompleted,
							checked: !allDone ? ln.checked || allPhasesDone : false,
							placedQty: !allDone ? (ln.checked || allPhasesDone ? ln.quantity : ln.placedQty) : allPhasesDone ? ln.placedQty : 0,
						};
					});
					const chPlaced = nextLines.reduce((s, ln) => s + ln.totalPrice * computeLineRatio(ln), 0);
					const chPlacedHours = nextLines.reduce((s, ln) => s + (ln.totalHours || 0) * computeLineRatio(ln), 0);
					return {
						...ch,
						lines: nextLines,
						placedPrice: Math.round(chPlaced * 100) / 100,
						placedHours: Math.round(chPlacedHours * 100) / 100,
						pct: ch.totalPrice > 0 ? Math.min(100, Math.round((chPlaced / ch.totalPrice) * 100)) : 0,
					};
				});
				const estPlaced = nextChapters.reduce((s, ch) => s + ch.placedPrice, 0);
				const estPlacedHours = nextChapters.reduce((s, ch) => s + (ch.placedHours || 0), 0);
				return {
					...est,
					chapters: nextChapters,
					placedPrice: Math.round(estPlaced * 100) / 100,
					placedHours: Math.round(estPlacedHours * 100) / 100,
					pct: est.totalPrice > 0 ? Math.min(100, Math.round((estPlaced / est.totalPrice) * 100)) : 0,
				};
			})
		);
	};

	const handleToggleEstimate = (estimateCode: string) => {
		setDirty(true);
		setEstimates((prev) =>
			prev.map((est) => {
				if (est.estimateCode !== estimateCode) return est;
				const allLines = est.chapters.flatMap((c) => c.lines);
				const allDone =
					allLines.length > 0 &&
					allLines.every((ln) => {
						if (!selectedPhaseCode && !selectedPhaseGroup) return ln.checked;
						const targetCodes = (ln.laborPhases || [])
							.filter((p) => (selectedPhaseCode ? p.code === selectedPhaseCode : String(p.phaseGroup || p.code || '').toUpperCase() === selectedPhaseGroup))
							.map((p) => p.code);
						const done = ln.completedPhases || [];
						return ln.checked || (targetCodes.length > 0 && targetCodes.every((c) => done.includes(c)));
					});
				const nextChapters = est.chapters.map((ch) => {
					const nextLines = ch.lines.map((ln) => {
						const phases = ln.laborPhases || [];
						if (!selectedPhaseCode && !selectedPhaseGroup) {
							const nextChecked = !allDone;
							return {
								...ln,
								checked: nextChecked,
								placedQty: nextChecked ? ln.quantity : 0,
								completedPhases: nextChecked ? phases.map((p) => p.code) : [],
							};
						}
						const targetCodes = phases
							.filter((p) => (selectedPhaseCode ? p.code === selectedPhaseCode : String(p.phaseGroup || p.code || '').toUpperCase() === selectedPhaseGroup))
							.map((p) => p.code);
						if (targetCodes.length === 0) return ln;
						const curDone = ln.completedPhases || [];
						const nextCompleted = allDone ? curDone.filter((c) => !targetCodes.includes(c)) : Array.from(new Set([...curDone, ...targetCodes]));
						const allPhasesDone = phases.length > 0 && phases.every((p) => nextCompleted.includes(p.code));
						return {
							...ln,
							completedPhases: nextCompleted,
							checked: !allDone ? ln.checked || allPhasesDone : false,
							placedQty: !allDone ? (ln.checked || allPhasesDone ? ln.quantity : ln.placedQty) : allPhasesDone ? ln.placedQty : 0,
						};
					});
					const chPlaced = nextLines.reduce((s, ln) => s + ln.totalPrice * computeLineRatio(ln), 0);
					const chPlacedHours = nextLines.reduce((s, ln) => s + (ln.totalHours || 0) * computeLineRatio(ln), 0);
					return {
						...ch,
						lines: nextLines,
						placedPrice: Math.round(chPlaced * 100) / 100,
						placedHours: Math.round(chPlacedHours * 100) / 100,
						pct: ch.totalPrice > 0 ? Math.min(100, Math.round((chPlaced / ch.totalPrice) * 100)) : 0,
					};
				});
				const estPlaced = nextChapters.reduce((s, ch) => s + ch.placedPrice, 0);
				const estPlacedHours = nextChapters.reduce((s, ch) => s + (ch.placedHours || 0), 0);
				return {
					...est,
					chapters: nextChapters,
					placedPrice: Math.round(estPlaced * 100) / 100,
					placedHours: Math.round(estPlacedHours * 100) / 100,
					pct: est.totalPrice > 0 ? Math.min(100, Math.round((estPlaced / est.totalPrice) * 100)) : 0,
				};
			})
		);
	};

	const displayedEstimates = useMemo(() => {
		if (!selectedPhaseCode && !selectedPhaseGroup) return estimates;
		return estimates
			.map((est) => ({
				...est,
				chapters: est.chapters
					.map((ch) => ({
						...ch,
						lines: ch.lines.filter((ln) =>
							(ln.laborPhases || []).some((p) => (selectedPhaseCode ? p.code === selectedPhaseCode : String(p.phaseGroup || p.code || '').toUpperCase() === selectedPhaseGroup))
						),
					}))
					.filter((ch) => ch.lines.length > 0),
			}))
			.filter((est) => est.chapters.length > 0);
	}, [estimates, selectedPhaseCode, selectedPhaseGroup]);

	const totals = useMemo(() => {
		let totalPrice = 0;
		let placedPrice = 0;
		for (const est of estimates) {
			totalPrice += est.totalPrice;
			placedPrice += est.placedPrice;
		}
		const pct = totalPrice > 0 ? Math.min(100, Math.round((placedPrice / totalPrice) * 100)) : 0;
		return { totalPrice, placedPrice, pct };
	}, [estimates]);

	const handleSave = async () => {
		setSaving(true);
		try {
			const payloadLines = estimates.flatMap((est) =>
				est.chapters.flatMap((ch) =>
					ch.lines.map((ln) => ({
						lineKey: ln.lineKey,
						estimateCode: est.estimateCode,
						projectCode: est.projectCode,
						chapterName: ch.name,
						checked: ln.checked,
						placedQty: ln.placedQty,
						totalQty: ln.quantity,
						totalPrice: ln.totalPrice,
						completedPhases: ln.completedPhases || [],
						phaseRatio: computePhaseRatio(ln),
					}))
				)
			);
			const res = await saveDossierSiteProgress(dossierId, { projectCode, userId, lines: payloadLines }, domain);
			setDirty(false);
			const updatedCafca: Record<string, number> = { ...cafcaProgress };
			for (const [code, info] of Object.entries(res?.cafcaUpdates || {})) {
				updatedCafca[code] = info.pct;
			}
			setCafcaProgress(updatedCafca);
			Alert.alert('Opgeslagen in Cafca', `Voortgang bijgewerkt naar ${res.calculatedPct}% (${formatEur(res.placedPrice)} / ${formatEur(res.totalPrice)}).`);
		} catch (err: any) {
			Alert.alert('Opslaan mislukt', err?.message || 'Kon werfstatistiek niet opslaan.');
		} finally {
			setSaving(false);
		}
	};

	if (loading) {
		return (
			<View style={[styles.centerBox, { backgroundColor: theme.foreground, borderColor: theme.border }]}>
				<ActivityIndicator color={theme.accent} />
				<Text style={{ fontSize: 12, color: theme.textMuted, marginTop: 8 }}>Offerteboom laden...</Text>
			</View>
		);
	}

	if (estimates.length === 0) {
		return (
			<View style={[styles.centerBox, { backgroundColor: theme.foreground, borderColor: theme.border }]}>
				<Text style={{ fontSize: 13, fontWeight: '700', color: theme.text }}>Geen goedgekeurde offertes gevonden</Text>
				<Text style={{ fontSize: 12, color: theme.textMuted, marginTop: 4, textAlign: 'center' }}>
					Zodra een offerte goedgekeurd is, verschijnt hier de volledige offerteboom om af te vinken.
				</Text>
			</View>
		);
	}

	return (
		<View style={{ gap: 12 }}>
			{/* Summary Card (Crea-Accent Mobile UI) */}
			<View style={[styles.card, { backgroundColor: theme.foreground, borderColor: theme.border }]}>
				<View style={styles.summaryHeader}>
					<View style={{ flex: 1 }}>
						<Text style={[styles.eyebrow, { color: theme.textMuted }]}>WERFSTATISTIEK (PRIJSBASIS)</Text>
						<View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 2 }}>
							<Text style={{ fontSize: 24, fontWeight: '800', color: theme.text }}>{totals.pct}%</Text>
							<Text style={{ fontSize: 12, fontWeight: '600', color: theme.textMuted }}>
								{formatEur(totals.placedPrice)} / {formatEur(totals.totalPrice)}
								{estimates.some((e) => (e.totalHours || 0) > 0)
									? ` · ${formatHours(estimates.reduce((s, e) => s + (e.placedHours || 0), 0))} / ${formatHours(estimates.reduce((s, e) => s + (e.totalHours || 0), 0))}`
									: ''}
							</Text>
						</View>
					</View>

					<TouchableOpacity activeOpacity={0.8} onPress={() => void loadData()} style={[styles.iconBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
						<RefreshCw size={15} color={theme.text} />
					</TouchableOpacity>
				</View>

				{/* Progress Bar */}
				<View style={[styles.progressTrack, { backgroundColor: theme.recessed }]}>
					<View style={[styles.progressFill, { width: `${totals.pct}%`, backgroundColor: theme.accent }]} />
				</View>

				{/* Save to Cafca CTA */}
				<TouchableOpacity
					activeOpacity={0.85}
					disabled={saving}
					onPress={() => void handleSave()}
					style={[styles.saveBtn, { backgroundColor: dirty ? theme.accent : theme.recessed, borderColor: dirty ? theme.accent : theme.border }]}
				>
					{saving ? <ActivityIndicator size="small" color={dirty ? '#fff' : theme.text} /> : <Save size={15} color={dirty ? '#fff' : theme.text} />}
					<Text style={{ fontSize: 13, fontWeight: '700', color: dirty ? '#fff' : theme.text }}>
						{saving ? 'Opslaan naar Cafca...' : dirty ? `Opslaan & naar Cafca (${totals.pct}%)` : `Gesynchroniseerd met Cafca (${totals.pct}%)`}
					</Text>
				</TouchableOpacity>
			</View>

			{availablePhases.length > 0 && (
				<View style={[styles.card, { backgroundColor: theme.foreground, borderColor: theme.border, paddingVertical: 10 }]}>
					<Text style={[styles.eyebrow, { color: theme.textMuted }]}>FILTER OP FASE (RUW / PL / AF)</Text>
					<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingVertical: 2 }}>
						<TouchableOpacity
							activeOpacity={0.8}
							onPress={() => {
								setSelectedPhaseGroup(null);
								setSelectedPhaseCode(null);
							}}
							style={[
								styles.phaseFilterPill,
								{
									backgroundColor: selectedPhaseGroup === null && selectedPhaseCode === null ? theme.accent : theme.recessed,
									borderColor: selectedPhaseGroup === null && selectedPhaseCode === null ? theme.accent : theme.border,
								},
							]}
						>
							<Text style={{ fontSize: 11, fontWeight: '700', color: selectedPhaseGroup === null && selectedPhaseCode === null ? '#fff' : theme.text }}>Alle</Text>
						</TouchableOpacity>
						{phaseGroups.map((grp) => {
							const active = selectedPhaseGroup === grp.code && selectedPhaseCode === null;
							return (
								<TouchableOpacity
									key={grp.code}
									activeOpacity={0.8}
									onPress={() => {
										setSelectedPhaseCode(null);
										setSelectedPhaseGroup(selectedPhaseGroup === grp.code ? null : grp.code);
									}}
									style={[
										styles.phaseFilterPill,
										{
											backgroundColor: active ? theme.accent : theme.recessed,
											borderColor: active ? theme.accent : theme.border,
										},
									]}
								>
									<Text style={{ fontSize: 11, fontWeight: '700', color: active ? '#fff' : theme.text }}>
										{grp.code} · {grp.descr}
									</Text>
								</TouchableOpacity>
							);
						})}
					</ScrollView>
					{visibleSubPhases.length > 0 && (
						<>
							<Text style={[styles.eyebrow, { color: theme.textMuted, marginTop: 4 }]}>SPECIFIEKE ARBEIDSREGELS</Text>
							<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingVertical: 2 }}>
								{visibleSubPhases.map((ph) => {
									const active = selectedPhaseCode === ph.code;
									return (
										<TouchableOpacity
											key={ph.code}
											activeOpacity={0.8}
											onPress={() => setSelectedPhaseCode(active ? null : ph.code)}
											style={[
												styles.phaseFilterPill,
												{
													backgroundColor: active ? theme.accent : theme.recessed,
													borderColor: active ? theme.accent : theme.border,
												},
											]}
										>
											<Text style={{ fontSize: 11, fontWeight: '700', color: active ? '#fff' : theme.text }}>
												{ph.code} · {ph.descr} ({ph.count})
											</Text>
										</TouchableOpacity>
									);
								})}
							</ScrollView>
						</>
					)}
					{(selectedPhaseCode || selectedPhaseGroup) && (
						<TouchableOpacity
							activeOpacity={0.85}
							onPress={() => handleCompletePhaseAll((selectedPhaseCode || selectedPhaseGroup)!, selectedPhaseCode ? 'code' : 'group')}
							style={[styles.bulkPhaseBtn, { backgroundColor: `${theme.accent}18`, borderColor: `${theme.accent}55` }]}
						>
							<Check size={14} color={theme.accent} />
							<Text style={{ fontSize: 12, fontWeight: '700', color: theme.accent }}>Alles met {selectedPhaseCode || selectedPhaseGroup} afboeken als klaar</Text>
						</TouchableOpacity>
					)}
				</View>
			)}

			{/* Offerte / Project Dropdowns (aaneengesloten lijst met duidelijke scheidingslijnen) */}
			<View style={[styles.listGroup, { backgroundColor: theme.foreground, borderColor: theme.border }]}>
				{displayedEstimates.map((est, estIdx) => {
					const isEstOpen = expandedEstimates.has(est.estimateCode);
					const totalLinesCount = est.chapters.reduce((s, c) => s + c.lines.length, 0);
					const estAllLines = est.chapters.flatMap((c) => c.lines);
					const isEstDone =
						estAllLines.length > 0 &&
						estAllLines.every((ln) => {
							if (!selectedPhaseCode && !selectedPhaseGroup) return ln.checked;
							const targetCodes = (ln.laborPhases || [])
								.filter((p) => (selectedPhaseCode ? p.code === selectedPhaseCode : String(p.phaseGroup || p.code || '').toUpperCase() === selectedPhaseGroup))
								.map((p) => p.code);
							const done = ln.completedPhases || [];
							return ln.checked || (targetCodes.length > 0 && targetCodes.every((c) => done.includes(c)));
						});
					const isEstPartial = !isEstDone && est.pct > 0;
					const estPhaseMap = new Map<string, { key: string; hours: number; allDone: boolean; anyDone: boolean }>();
					for (const ln of estAllLines) {
						const doneSet = new Set(ln.completedPhases || []);
						for (const p of ln.laborPhases || []) {
							const key = String(p.phaseGroup || p.code || '')
								.trim()
								.toUpperCase();
							if (!key) continue;
							const cur = estPhaseMap.get(key) || { key, hours: 0, allDone: true, anyDone: false };
							cur.hours += Math.max(0, Number(p.hours || 0));
							const isDone = ln.checked || doneSet.has(p.code);
							if (!isDone) cur.allDone = false;
							if (isDone) cur.anyDone = true;
							estPhaseMap.set(key, cur);
						}
					}
					const estPhaseButtons = Array.from(estPhaseMap.values()).sort((a, b) => b.hours - a.hours);

					return (
						<View key={est.estimateCode} style={estIdx > 0 ? { borderTopWidth: 1.5, borderTopColor: theme.border } : undefined}>
							<TouchableOpacity
								activeOpacity={0.75}
								onPress={() => {
									setExpandedEstimates((prev) => {
										const next = new Set(prev);
										if (next.has(est.estimateCode)) next.delete(est.estimateCode);
										else next.add(est.estimateCode);
										return next;
									});
								}}
								style={styles.estimateHeader}
							>
								<TouchableOpacity
									activeOpacity={0.75}
									onPress={() => handleToggleEstimate(est.estimateCode)}
									style={[
										styles.checkbox,
										{
											borderColor: isEstDone || isEstPartial ? theme.accent : theme.border,
											backgroundColor: isEstDone ? theme.accent : isEstPartial ? `${theme.accent}33` : 'transparent',
										},
									]}
								>
									{isEstDone && <Check size={12} color="#fff" strokeWidth={3} />}
								</TouchableOpacity>
								{isEstOpen ? <ChevronDown size={16} color={theme.textMuted} /> : <ChevronRight size={16} color={theme.textMuted} />}
								<View style={{ flex: 1, minWidth: 0 }}>
									<Text style={{ fontSize: 13, fontWeight: '800', color: theme.text }} numberOfLines={2}>
										{est.title}
									</Text>
									<Text style={{ fontSize: 11, color: theme.textMuted, marginTop: 2 }}>
										{est.projectCode ? `${est.projectCode} · ` : ''}
										{formatEur(est.placedPrice)} / {formatEur(est.totalPrice)}
										{(est.totalHours || 0) > 0 ? ` · ${formatHours(est.totalHours || 0)}` : ''}
										{totalLinesCount > 0 ? ` · ${totalLinesCount} lijnen` : ''}
										{typeof cafcaProgress[est.projectCode] === 'number' ? ` · Cafca: ${cafcaProgress[est.projectCode]}%` : ''}
									</Text>
								</View>
								<View style={[styles.pctPill, { backgroundColor: `${theme.accent}22`, borderColor: `${theme.accent}55` }]}>
									<Text style={{ fontSize: 12, fontWeight: '800', color: theme.accent }}>{est.pct}%</Text>
								</View>
							</TouchableOpacity>

							{estPhaseButtons.length > 0 && (
								<View style={styles.estPhaseRow}>
									{estPhaseButtons.map((ep) => {
										const bg = ep.allDone ? theme.accent : ep.anyDone ? `${theme.accent}28` : theme.recessed;
										const border = ep.allDone || ep.anyDone ? theme.accent : theme.border;
										const txtColor = ep.allDone ? '#fff' : ep.anyDone ? theme.accent : theme.text;
										return (
											<TouchableOpacity
												key={ep.key}
												activeOpacity={0.75}
												onPress={() => handleToggleEstimatePhase(est.estimateCode, ep.key)}
												style={[styles.estPhaseBtn, { backgroundColor: bg, borderColor: border }]}
											>
												{ep.allDone && <Check size={11} color="#fff" strokeWidth={3} />}
												<Text style={{ fontSize: 11, fontWeight: '700', color: txtColor }}>
													{ep.key}
													{ep.hours > 0 ? ` · ${formatHours(ep.hours)}` : ''}
												</Text>
											</TouchableOpacity>
										);
									})}
								</View>
							)}

							{isEstOpen &&
								est.chapters.map((ch) => {
									const isChapterDone =
										ch.lines.length > 0 &&
										ch.lines.every((ln) => {
											if (!selectedPhaseCode && !selectedPhaseGroup) return ln.checked;
											const targetCodes = (ln.laborPhases || [])
												.filter((p) => (selectedPhaseCode ? p.code === selectedPhaseCode : String(p.phaseGroup || p.code || '').toUpperCase() === selectedPhaseGroup))
												.map((p) => p.code);
											const done = ln.completedPhases || [];
											return ln.checked || (targetCodes.length > 0 && targetCodes.every((c) => done.includes(c)));
										});
									const isChapterPartial = !isChapterDone && ch.pct > 0;
									return (
										<View key={ch.chapterKey} style={[styles.chapterBox, { borderTopColor: theme.border }]}>
											{(est.chapters.length > 1 || ch.name !== est.title) && (
												<TouchableOpacity
													activeOpacity={0.75}
													onPress={() => handleToggleChapter(est.estimateCode, ch.chapterKey)}
													style={[styles.chapterHeader, { backgroundColor: theme.recessed }]}
												>
													<View
														style={[
															styles.checkbox,
															{
																width: 18,
																height: 18,
																borderRadius: 5,
																borderColor: isChapterDone || isChapterPartial ? theme.accent : theme.border,
																backgroundColor: isChapterDone ? theme.accent : isChapterPartial ? `${theme.accent}33` : 'transparent',
															},
														]}
													>
														{isChapterDone && <Check size={12} color="#fff" strokeWidth={3} />}
													</View>
													<Text style={{ flex: 1, fontSize: 11, fontWeight: '700', color: theme.textMuted }} numberOfLines={1}>
														{ch.name}
													</Text>
													<Text style={{ fontSize: 11, color: theme.textMuted }}>
														{formatEur(ch.totalPrice)}
														{(ch.totalHours || 0) > 0 ? ` · ${formatHours(ch.totalHours || 0)}` : ''}
													</Text>
													<Text style={{ fontSize: 11, fontWeight: '800', color: ch.pct === 100 ? theme.accent : theme.textMuted, minWidth: 34, textAlign: 'right' }}>
														{ch.pct}%
													</Text>
												</TouchableOpacity>
											)}

											<View>
												{ch.lines.map((ln) => {
													const hasMultiQty = ln.quantity > 1;
													const phases = ln.laborPhases || [];
													const donePhases = ln.completedPhases || [];
													const isPartial = !ln.checked && (ln.placedQty > 0 || donePhases.length > 0);
													return (
														<View key={ln.lineKey} style={[styles.lineRow, { borderTopColor: theme.border }]}>
															<TouchableOpacity
																activeOpacity={0.75}
																onPress={() =>
																	updateLine(est.estimateCode, ch.chapterKey, ln.lineKey, (cur) => {
																		const nextChecked = !cur.checked;
																		return {
																			checked: nextChecked,
																			placedQty: nextChecked ? cur.quantity : 0,
																			completedPhases: nextChecked ? (cur.laborPhases || []).map((p) => p.code) : [],
																		};
																	})
																}
																style={[
																	styles.checkbox,
																	{
																		borderColor: ln.checked || isPartial ? theme.accent : theme.border,
																		backgroundColor: ln.checked ? theme.accent : isPartial ? `${theme.accent}33` : 'transparent',
																	},
																]}
															>
																{ln.checked && <Check size={12} color="#fff" strokeWidth={3} />}
															</TouchableOpacity>

															<View style={{ flex: 1, minWidth: 0 }}>
																<Text style={{ fontSize: 12, fontWeight: '600', color: theme.text }} numberOfLines={2}>
																	{ln.description}
																</Text>
																<Text style={{ fontSize: 11, color: theme.textMuted, marginTop: 2 }}>
																	Aantal: {ln.quantity} {ln.unit} · {formatEur(ln.totalPrice)}
																	{(ln.totalHours || 0) > 0 ? ` · ${formatHours(ln.totalHours || 0)}` : ''}
																</Text>
																{phases.length > 0 && (
																	<View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
																		{phases.map((ph) => {
																			const isDone = ln.checked || donePhases.includes(ph.code);
																			return (
																				<TouchableOpacity
																					key={ph.code}
																					activeOpacity={0.75}
																					onPress={() =>
																						updateLine(est.estimateCode, ch.chapterKey, ln.lineKey, (cur) => {
																							const curDone = cur.checked ? phases.map((p) => p.code) : cur.completedPhases || [];
																							const nextDone = curDone.includes(ph.code) ? curDone.filter((c) => c !== ph.code) : [...curDone, ph.code];
																							const allDone = phases.length > 0 && phases.every((p) => nextDone.includes(p.code));
																							return {
																								checked: allDone,
																								placedQty: allDone ? cur.quantity : 0,
																								completedPhases: nextDone,
																							};
																						})
																					}
																					style={[
																						styles.phaseChip,
																						{
																							backgroundColor: isDone ? `${theme.accent}26` : theme.recessed,
																							borderColor: isDone ? theme.accent : theme.border,
																						},
																					]}
																				>
																					<Text style={{ fontSize: 10, fontWeight: '700', color: isDone ? theme.accent : theme.textMuted }}>
																						{isDone ? '✓ ' : ''}
																						{ph.code} · {ph.hours}u
																					</Text>
																				</TouchableOpacity>
																			);
																		})}
																	</View>
																)}
															</View>

															{hasMultiQty && (
																<View style={styles.qtyControls}>
																	<TouchableOpacity
																		onPress={() =>
																			updateLine(est.estimateCode, ch.chapterKey, ln.lineKey, (cur) => {
																				const nextQty = Math.max(0, (cur.checked ? cur.quantity : cur.placedQty) - 1);
																				return { checked: nextQty >= cur.quantity, placedQty: nextQty };
																			})
																		}
																		style={[styles.qtyBtn, { backgroundColor: theme.foreground, borderColor: theme.border }]}
																	>
																		<Minus size={12} color={theme.text} />
																	</TouchableOpacity>

																	<Text style={{ fontSize: 12, fontWeight: '700', color: theme.text, minWidth: 44, textAlign: 'center' }}>
																		{ln.checked ? ln.quantity : ln.placedQty}/{ln.quantity}
																	</Text>

																	<TouchableOpacity
																		onPress={() =>
																			updateLine(est.estimateCode, ch.chapterKey, ln.lineKey, (cur) => {
																				const nextQty = Math.min(cur.quantity, (cur.checked ? cur.quantity : cur.placedQty) + 1);
																				return { checked: nextQty >= cur.quantity, placedQty: nextQty };
																			})
																		}
																		style={[styles.qtyBtn, { backgroundColor: theme.foreground, borderColor: theme.border }]}
																	>
																		<Plus size={12} color={theme.text} />
																	</TouchableOpacity>
																</View>
															)}
														</View>
													);
												})}
											</View>
										</View>
									);
								})}
						</View>
					);
				})}
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	centerBox: {
		borderWidth: 1,
		borderRadius: 12,
		padding: 20,
		alignItems: 'center',
		justifyContent: 'center',
	},
	card: {
		borderWidth: 1,
		borderRadius: 12,
		padding: 12,
		gap: 10,
	},
	summaryHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 10,
	},
	eyebrow: {
		fontSize: 10,
		fontWeight: '700',
		letterSpacing: 0.6,
	},
	iconBtn: {
		width: 34,
		height: 34,
		borderRadius: 8,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	phaseFilterPill: {
		borderWidth: 1,
		borderRadius: 999,
		paddingHorizontal: 10,
		paddingVertical: 5,
	},
	bulkPhaseBtn: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 6,
		borderWidth: 1,
		borderRadius: 8,
		paddingVertical: 7,
		paddingHorizontal: 10,
	},
	phaseChip: {
		borderWidth: 1,
		borderRadius: 6,
		paddingHorizontal: 7,
		paddingVertical: 3,
	},
	progressTrack: {
		height: 8,
		borderRadius: 999,
		overflow: 'hidden',
	},
	progressFill: {
		height: '100%',
		borderRadius: 999,
	},
	saveBtn: {
		height: 38,
		borderRadius: 8,
		borderWidth: 1,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 8,
	},
	listGroup: {
		borderWidth: 1,
		borderRadius: 12,
		overflow: 'hidden',
	},
	estimateHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 10,
		paddingHorizontal: 14,
		paddingVertical: 12,
	},
	estPhaseRow: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 6,
		paddingHorizontal: 14,
		paddingBottom: 10,
	},
	estPhaseBtn: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 4,
		borderWidth: 1,
		borderRadius: 999,
		paddingHorizontal: 9,
		paddingVertical: 4,
	},
	pctPill: {
		borderWidth: 1,
		borderRadius: 8,
		paddingHorizontal: 8,
		paddingVertical: 4,
	},
	chapterBox: {
		borderTopWidth: 1,
	},
	chapterHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		paddingHorizontal: 14,
		paddingVertical: 7,
	},
	lineRow: {
		borderTopWidth: 1,
		paddingVertical: 10,
		paddingHorizontal: 14,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
	},
	checkbox: {
		width: 20,
		height: 20,
		borderRadius: 6,
		borderWidth: 1.5,
		alignItems: 'center',
		justifyContent: 'center',
	},
	qtyControls: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 4,
	},
	qtyBtn: {
		width: 26,
		height: 26,
		borderRadius: 6,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
});
