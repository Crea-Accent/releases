/** @format */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Check, ChevronDown, ChevronRight, Minus, Plus, RefreshCw, Save, Search, X } from '../icons';
import { fetchDossierSiteProgress, saveDossierSiteProgress, type SiteProgressEstimate } from '../api';
import { type MobileThemePalette } from '../theme';

interface MobileSiteProgressViewProps {
	dossierId: string;
	projectCode?: string;
	userId?: string;
	domain?: string;
	theme: MobileThemePalette;
}

const formatEur = (v: number) => new Intl.NumberFormat('nl-BE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(Number.isFinite(v) ? v : 0);

export function MobileSiteProgressView({ dossierId, projectCode, userId, domain, theme }: MobileSiteProgressViewProps) {
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [estimates, setEstimates] = useState<SiteProgressEstimate[]>([]);
	const [cafcaProgress, setCafcaProgress] = useState<Record<string, number>>({});
	const [search, setSearch] = useState('');
	const [expandedChapters, setExpandedChapters] = useState<Set<string>>(new Set());
	const [dirty, setDirty] = useState(false);

	const loadData = useCallback(async () => {
		setLoading(true);
		try {
			const res = await fetchDossierSiteProgress(dossierId, { projectCode, userId, domain });
			const list = Array.isArray(res?.estimates) ? res.estimates : [];
			setEstimates(list);
			setCafcaProgress(res?.cafcaProjectProgress || {});
			const firstChapters = new Set<string>();
			if (list[0]?.chapters?.[0]?.chapterKey) {
				firstChapters.add(list[0].chapters[0].chapterKey);
			}
			setExpandedChapters(firstChapters);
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

	const updateLine = (
		estimateCode: string,
		chapterKey: string,
		lineKey: string,
		updater: (cur: { checked: boolean; placedQty: number; quantity: number }) => { checked: boolean; placedQty: number }
	) => {
		setDirty(true);
		setEstimates((prev) =>
			prev.map((est) => {
				if (est.estimateCode !== estimateCode) return est;
				const nextChapters = est.chapters.map((ch) => {
					if (ch.chapterKey !== chapterKey) return ch;
					const nextLines = ch.lines.map((ln) => {
						if (ln.lineKey !== lineKey) return ln;
						const nextState = updater({ checked: ln.checked, placedQty: ln.placedQty, quantity: ln.quantity });
						return { ...ln, checked: nextState.checked, placedQty: nextState.placedQty };
					});
					const chPlaced = nextLines.reduce((s, ln) => {
						const ratio = ln.checked ? 1 : ln.quantity > 0 ? Math.min(1, Math.max(0, ln.placedQty / ln.quantity)) : 0;
						return s + ln.totalPrice * ratio;
					}, 0);
					return {
						...ch,
						lines: nextLines,
						placedPrice: Math.round(chPlaced * 100) / 100,
						pct: ch.totalPrice > 0 ? Math.min(100, Math.round((chPlaced / ch.totalPrice) * 100)) : 0,
					};
				});
				const estPlaced = nextChapters.reduce((s, ch) => s + ch.placedPrice, 0);
				return {
					...est,
					chapters: nextChapters,
					placedPrice: Math.round(estPlaced * 100) / 100,
					pct: est.totalPrice > 0 ? Math.min(100, Math.round((estPlaced / est.totalPrice) * 100)) : 0,
				};
			})
		);
	};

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
						checked: ln.checked,
						placedQty: ln.placedQty,
						totalQty: ln.quantity,
						totalPrice: ln.totalPrice,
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

	const q = search.trim().toLowerCase();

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

			{/* Search */}
			<View style={[styles.searchBox, { backgroundColor: theme.foreground, borderColor: theme.border }]}>
				<Search size={14} color={theme.textMuted} />
				<TextInput
					value={search}
					onChangeText={setSearch}
					placeholder="Zoek zone of lijn (bv. stopcontact, keuken)..."
					placeholderTextColor={theme.textMuted}
					style={{ flex: 1, fontSize: 13, color: theme.text, paddingVertical: 6 }}
				/>
				{Boolean(search) && (
					<TouchableOpacity onPress={() => setSearch('')}>
						<X size={14} color={theme.textMuted} />
					</TouchableOpacity>
				)}
			</View>

			{/* Full Offerte Tree */}
			{estimates.map((est) => (
				<View key={est.estimateCode} style={[styles.card, { backgroundColor: theme.foreground, borderColor: theme.border }]}>
					<View style={styles.estimateHeader}>
						<View style={{ flex: 1, minWidth: 0 }}>
							<Text style={{ fontSize: 13, fontWeight: '800', color: theme.text }} numberOfLines={1}>
								{est.title}
							</Text>
							<Text style={{ fontSize: 11, color: theme.textMuted, marginTop: 2 }}>
								{est.projectCode ? `${est.projectCode} · ` : ''}
								{formatEur(est.placedPrice)} / {formatEur(est.totalPrice)}
								{typeof cafcaProgress[est.projectCode] === 'number' ? ` · Cafca: ${cafcaProgress[est.projectCode]}%` : ''}
							</Text>
						</View>
						<View style={[styles.pctPill, { backgroundColor: `${theme.accent}22`, borderColor: `${theme.accent}55` }]}>
							<Text style={{ fontSize: 12, fontWeight: '800', color: theme.accent }}>{est.pct}%</Text>
						</View>
					</View>

					{est.chapters.map((ch) => {
						const visibleLines = q ? ch.lines.filter((l) => l.description.toLowerCase().includes(q) || ch.name.toLowerCase().includes(q)) : ch.lines;
						if (q && visibleLines.length === 0) return null;
						const isOpen = Boolean(q) || expandedChapters.has(ch.chapterKey);

						return (
							<View key={ch.chapterKey} style={[styles.chapterBox, { borderTopColor: theme.border }]}>
								<TouchableOpacity
									activeOpacity={0.75}
									onPress={() => {
										setExpandedChapters((prev) => {
											const next = new Set(prev);
											if (next.has(ch.chapterKey)) next.delete(ch.chapterKey);
											else next.add(ch.chapterKey);
											return next;
										});
									}}
									style={styles.chapterHeader}
								>
									{isOpen ? <ChevronDown size={15} color={theme.textMuted} /> : <ChevronRight size={15} color={theme.textMuted} />}
									<Text style={{ flex: 1, fontSize: 13, fontWeight: '700', color: theme.text }} numberOfLines={1}>
										{ch.name}
									</Text>
									<Text style={{ fontSize: 11, color: theme.textMuted }}>{formatEur(ch.totalPrice)}</Text>
									<Text style={{ fontSize: 12, fontWeight: '800', color: ch.pct === 100 ? theme.accent : theme.text, minWidth: 36, textAlign: 'right' }}>{ch.pct}%</Text>
								</TouchableOpacity>

								{isOpen && (
									<View style={{ paddingTop: 4, gap: 6 }}>
										{visibleLines.map((ln) => {
											const hasMultiQty = ln.quantity > 1;
											const isPartial = !ln.checked && ln.placedQty > 0 && ln.placedQty < ln.quantity;
											return (
												<View key={ln.lineKey} style={[styles.lineRow, { backgroundColor: theme.recessed, borderColor: ln.checked ? `${theme.accent}66` : theme.border }]}>
													<TouchableOpacity
														activeOpacity={0.75}
														onPress={() =>
															updateLine(est.estimateCode, ch.chapterKey, ln.lineKey, (cur) => {
																const nextChecked = !cur.checked;
																return { checked: nextChecked, placedQty: nextChecked ? cur.quantity : 0 };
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
														</Text>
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
								)}
							</View>
						);
					})}
				</View>
			))}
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
	searchBox: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
		borderWidth: 1,
		borderRadius: 10,
		paddingHorizontal: 10,
		height: 38,
	},
	estimateHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 10,
	},
	pctPill: {
		borderWidth: 1,
		borderRadius: 8,
		paddingHorizontal: 8,
		paddingVertical: 4,
	},
	chapterBox: {
		borderTopWidth: 1,
		paddingTop: 8,
	},
	chapterHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		paddingVertical: 4,
	},
	lineRow: {
		borderWidth: 1,
		borderRadius: 8,
		padding: 8,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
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
