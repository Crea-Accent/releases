/** @format */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { fetchGuidelinePdfBase64, fetchGuidelines, type MobileGuidelineItem } from '../api';
import { MobileDevHeaderButton } from '../components/MobileDebugOverlay';
import { Check, ChevronDown, ChevronLeft, ChevronRight, Search, X } from '../icons';
import { type MobileMetadata } from '../metadata';
import { type MobileThemePalette } from '../theme';

interface GuidelinesScreenProps {
	metadata: MobileMetadata;
	theme: MobileThemePalette;
	active?: boolean;
	onOpenAccount?: () => void;
}

const GUIDELINES_CACHE_KEY = 'CREA_MOBILE_GUIDELINES_CACHE_V1';

function getInitials(name?: string): string {
	const clean = String(name || '').trim();
	if (!clean) return 'CA';
	const parts = clean.split(/\s+/).filter(Boolean);
	if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
	return clean.slice(0, 2).toUpperCase();
}

function formatFileSize(bytes: number): string {
	if (!bytes || bytes <= 0) return '';
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function GuidelinesScreen({ metadata, theme, active = false, onOpenAccount }: GuidelinesScreenProps) {
	const [guidelines, setGuidelines] = useState<MobileGuidelineItem[]>([]);
	const [versions, setVersions] = useState<string[]>([]);
	const [selectedVersion, setSelectedVersion] = useState<string>('2026');
	const [searchQuery, setSearchQuery] = useState<string>('');
	const [selectedItem, setSelectedItem] = useState<MobileGuidelineItem | null>(null);
	const [pdfBase64, setPdfBase64] = useState<string>('');
	const [pdfLoading, setPdfLoading] = useState<boolean>(false);
	const [pdfError, setPdfError] = useState<string | null>(null);
	const [versionMenuOpen, setVersionMenuOpen] = useState<boolean>(false);
	const [loading, setLoading] = useState<boolean>(true);
	const [refreshing, setRefreshing] = useState<boolean>(false);
	const [errorMsg, setErrorMsg] = useState<string | null>(null);

	useEffect(() => {
		let cancelled = false;
		void AsyncStorage.getItem(GUIDELINES_CACHE_KEY)
			.then((raw) => {
				if (cancelled || !raw) return;
				const parsed = JSON.parse(raw) as {
					guidelines?: MobileGuidelineItem[];
					versions?: string[];
					categories?: string[];
					activeVersion?: string;
				};
				if (Array.isArray(parsed.guidelines) && parsed.guidelines.length > 0) {
					setGuidelines(parsed.guidelines);
					if (Array.isArray(parsed.versions)) setVersions(parsed.versions);
					if (parsed.activeVersion) setSelectedVersion(parsed.activeVersion);
					setLoading(false);
				}
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	}, []);

	const loadData = useCallback(
		async (isRefresh = false) => {
			if (isRefresh) setRefreshing(true);
			setErrorMsg(null);
			try {
				const data = await fetchGuidelines(metadata.domain);
				setGuidelines(data.guidelines);
				setVersions(data.versions);
				setSelectedVersion((prev) => (prev === 'all' || data.versions.includes(prev) ? prev : data.activeVersion));
				void AsyncStorage.setItem(GUIDELINES_CACHE_KEY, JSON.stringify(data)).catch(() => {});
			} catch (err: any) {
				setErrorMsg(err?.message || 'Kon richtlijnen niet ophalen uit de Kennisbank.');
			} finally {
				setLoading(false);
				setRefreshing(false);
			}
		},
		[metadata.domain]
	);

	useEffect(() => {
		void loadData(false);
	}, [loadData]);

	useEffect(() => {
		if (active && guidelines.length === 0 && !loading) {
			void loadData(false);
		}
	}, [active, guidelines.length, loadData, loading]);

	const filteredGuidelines = useMemo(() => {
		const q = searchQuery.trim().toLowerCase();
		return guidelines.filter((g) => {
			if (selectedVersion !== 'all' && g.version !== selectedVersion) return false;
			if (!q) return true;
			const haystack = `${g.title} ${g.category} ${g.subcategory || ''} ${g.version} ${g.fileName}`.toLowerCase();
			return haystack.includes(q);
		});
	}, [guidelines, selectedVersion, searchQuery]);

	const groupedByCategory = useMemo(() => {
		const map = new Map<string, MobileGuidelineItem[]>();
		for (const item of filteredGuidelines) {
			const bucket = map.get(item.category);
			if (bucket) bucket.push(item);
			else map.set(item.category, [item]);
		}
		return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
	}, [filteredGuidelines]);

	const handleOpenGuideline = (item: MobileGuidelineItem) => {
		void Haptics.selectionAsync().catch(() => {});
		setSelectedItem(item);
		setPdfBase64('');
		setPdfError(null);
		setPdfLoading(true);
		void fetchGuidelinePdfBase64(item, metadata.domain)
			.then((b64) => {
				setPdfBase64(b64);
			})
			.catch((err: any) => {
				setPdfError(err?.message || 'Kon PDF niet laden.');
			})
			.finally(() => {
				setPdfLoading(false);
			});
	};

	const pdfViewerHtml = useMemo(() => {
		if (!pdfBase64) return '';
		const bg = theme.mode === 'dark' ? '#09090b' : '#f4f4f5';
		const card = theme.mode === 'dark' ? '#18181b' : '#ffffff';
		const text = theme.mode === 'dark' ? '#f4f4f5' : '#111827';
		return `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=4.0, user-scalable=yes" />
<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 10px; background: ${bg}; color: ${text}; font-family: -apple-system, BlinkMacSystemFont, sans-serif; }
  #pages { display: flex; flex-direction: column; gap: 10px; align-items: center; }
  canvas { width: 100%; height: auto; background: #ffffff; border-radius: 6px; box-shadow: 0 1px 4px rgba(0,0,0,0.18); }
  #status { text-align: center; padding: 14px; font-size: 13px; color: ${text}; background: ${card}; border-radius: 8px; margin-bottom: 10px; }
</style>
</head>
<body>
  <div id="status">PDF renderen...</div>
  <div id="pages"></div>
  <script>
    (async function() {
      try {
        pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
        const raw = atob('${pdfBase64}');
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
        const status = document.getElementById('status');
        const container = document.getElementById('pages');
        status.textContent = pdf.numPages + ' pagina(s)';
        const scale = Math.min(2.2, Math.max(1.2, (window.innerWidth - 20) / 595 * 1.5));
        for (let p = 1; p <= pdf.numPages; p++) {
          const page = await pdf.getPage(p);
          const viewport = page.getViewport({ scale });
          const canvas = document.createElement('canvas');
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          const ctx = canvas.getContext('2d');
          await page.render({ canvasContext: ctx, viewport }).promise;
          container.appendChild(canvas);
        }
        status.style.display = 'none';
      } catch (e) {
        document.getElementById('status').textContent = 'Fout bij renderen: ' + (e && e.message ? e.message : e);
      }
    })();
  </script>
</body>
</html>`;
	}, [pdfBase64, theme.mode]);

	const versionTabs = useMemo(() => [...versions, 'all'], [versions]);
	const selectedVersionLabel = selectedVersion === 'all' ? 'Alles' : selectedVersion === 'algemeen' ? 'Algemeen' : selectedVersion;

	return (
		<View style={[styles.container, { backgroundColor: theme.background }]}>
			{/* Header (exact zoals Dossiers) */}
			<View style={[styles.topHeader, { backgroundColor: theme.foreground, borderBottomColor: theme.border }]}>
				<View style={styles.headerTopRow}>
					<View style={[styles.lookupBar, { backgroundColor: theme.card, borderColor: theme.border }]}>
						<Search size={16} color={theme.textMuted} />
						<TextInput
							value={searchQuery}
							onChangeText={setSearchQuery}
							placeholder="Zoek richtlijnen..."
							placeholderTextColor={theme.textMuted}
							autoCapitalize="none"
							returnKeyType="search"
							style={[styles.searchInput, { color: theme.text, fontSize: 13 }]}
						/>
						{searchQuery.length > 0 && (
							<TouchableOpacity activeOpacity={0.7} onPress={() => setSearchQuery('')}>
								<X size={15} color={theme.textMuted} />
							</TouchableOpacity>
						)}
					</View>

					{versionTabs.length > 0 && (
						<TouchableOpacity activeOpacity={0.8} onPress={() => setVersionMenuOpen(true)} style={[styles.versionSelectorBtn, { backgroundColor: theme.card, borderColor: theme.border }]}>
							<Text style={{ fontSize: 12, fontWeight: '700', color: theme.text }} numberOfLines={1}>
								{selectedVersionLabel}
							</Text>
							<ChevronDown size={14} color={theme.textMuted} />
						</TouchableOpacity>
					)}

					<MobileDevHeaderButton metadata={metadata} theme={theme} />
					{onOpenAccount && (
						<TouchableOpacity activeOpacity={0.8} onPress={onOpenAccount} style={[styles.userAvatarBtn, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}>
							<Text style={[styles.userAvatarText, { color: theme.accent }]}>{getInitials(metadata.activeUserName)}</Text>
						</TouchableOpacity>
					)}
				</View>
			</View>

			{errorMsg && (
				<View style={[styles.errorBanner, { backgroundColor: theme.card, borderColor: theme.accentRed }]}>
					<Text style={{ fontSize: 12, color: theme.accentRed, fontWeight: '600' }}>{errorMsg}</Text>
				</View>
			)}

			{loading && guidelines.length === 0 ? (
				<View style={styles.loaderBox}>
					<ActivityIndicator size="small" color={theme.accent} />
				</View>
			) : groupedByCategory.length === 0 ? (
				<ScrollView contentContainerStyle={styles.listContent} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadData(true)} tintColor={theme.accent} />}>
					<View style={[styles.emptyBox, { borderColor: theme.border, margin: 16 }]}>
						<Text style={{ fontSize: 13, fontWeight: '700', color: theme.text }}>Geen richtlijnen gevonden</Text>
						<Text style={{ fontSize: 12, color: theme.textMuted, textAlign: 'center' }}>
							{searchQuery.trim() ? 'Pas je zoekopdracht of jaarfilter aan om andere richtlijnen te vinden.' : 'Er zijn momenteel geen richtlijnen beschikbaar.'}
						</Text>
					</View>
				</ScrollView>
			) : (
				<ScrollView contentContainerStyle={styles.listContent} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadData(true)} tintColor={theme.accent} />}>
					<View style={{ flex: 1 }}>
						{groupedByCategory.map(([category, catItems]) => (
							<View key={category}>
								<View style={[styles.sectionHeaderRow, { backgroundColor: theme.foreground, borderBottomColor: theme.border }]}>
									<Text style={[styles.sectionTitle, { color: theme.textMuted }]}>
										{category.toUpperCase()} ({catItems.length})
									</Text>
								</View>
								{catItems.map((item) => {
									const sizeLabel = formatFileSize(item.sizeBytes);
									const verLabel = item.version === 'algemeen' ? 'Algemeen' : item.version;
									return (
										<TouchableOpacity
											key={item.id}
											activeOpacity={0.75}
											onPress={() => handleOpenGuideline(item)}
											style={[styles.guidelineRow, { borderBottomWidth: 1, borderBottomColor: theme.border }]}
										>
											<View style={{ flex: 1, minWidth: 0, gap: 2 }}>
												<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
													<View style={[styles.stageDot, { backgroundColor: theme.accent }]} />
													<Text style={{ fontSize: 11, fontWeight: '700', color: theme.textMuted }}>{verLabel}</Text>
													{sizeLabel ? <Text style={{ fontSize: 10, fontWeight: '700', color: theme.textMuted }}>· {sizeLabel}</Text> : null}
												</View>
												<Text style={{ fontSize: 14, fontWeight: '700', color: theme.text }} numberOfLines={1}>
													{item.title}
												</Text>
												{item.subcategory ? (
													<Text style={{ fontSize: 12, color: theme.textMuted }} numberOfLines={1}>
														{item.subcategory}
													</Text>
												) : null}
											</View>
											<ChevronRight size={16} color={theme.textMuted} strokeWidth={2} />
										</TouchableOpacity>
									);
								})}
							</View>
						))}
					</View>
				</ScrollView>
			)}

			{/* Year Selector Modal */}
			<Modal visible={versionMenuOpen} transparent animationType="fade" onRequestClose={() => setVersionMenuOpen(false)}>
				<TouchableOpacity activeOpacity={1} onPress={() => setVersionMenuOpen(false)} style={styles.selectorBackdrop}>
					<View style={[styles.selectorCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
						<Text style={{ fontSize: 13, fontWeight: '800', color: theme.text, marginBottom: 6 }}>Jaar / Versie</Text>
						{versionTabs.map((ver) => {
							const isSel = selectedVersion === ver;
							const label = ver === 'all' ? 'Alle jaren' : ver === 'algemeen' ? 'Algemeen' : ver;
							return (
								<TouchableOpacity
									key={ver}
									activeOpacity={0.8}
									onPress={() => {
										setSelectedVersion(ver);
										setVersionMenuOpen(false);
									}}
									style={[
										styles.selectorRow,
										{
											backgroundColor: isSel ? theme.accentSoft : theme.recessed,
											borderColor: isSel ? theme.accentBorder : theme.border,
										},
									]}
								>
									<Text style={{ fontSize: 13, fontWeight: isSel ? '800' : '600', color: isSel ? theme.accent : theme.text }}>{label}</Text>
									{isSel && <Check size={15} color={theme.accent} strokeWidth={2.4} />}
								</TouchableOpacity>
							);
						})}
					</View>
				</TouchableOpacity>
			</Modal>

			{/* In-app PDF Viewer Modal */}
			<Modal visible={Boolean(selectedItem)} animationType="slide" onRequestClose={() => setSelectedItem(null)}>
				<View style={[styles.container, { backgroundColor: theme.background }]}>
					<View style={[styles.viewerHeader, { backgroundColor: theme.foreground, borderBottomColor: theme.border }]}>
						<TouchableOpacity activeOpacity={0.8} onPress={() => setSelectedItem(null)} style={[styles.iconBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
							<ChevronLeft size={18} color={theme.text} />
						</TouchableOpacity>
						<View style={{ flex: 1 }}>
							<Text style={{ fontSize: 14, fontWeight: '700', color: theme.text }} numberOfLines={1}>
								{selectedItem?.title || selectedItem?.fileName}
							</Text>
							{selectedItem && (
								<Text style={{ fontSize: 11, color: theme.textMuted }} numberOfLines={1}>
									{selectedItem.category} · {selectedItem.version === 'algemeen' ? 'Algemeen' : selectedItem.version}
								</Text>
							)}
						</View>
					</View>
					{pdfLoading ? (
						<View style={styles.centerBox}>
							<ActivityIndicator size="large" color={theme.accent} />
							<Text style={{ fontSize: 12, color: theme.textMuted, marginTop: 10 }}>PDF laden...</Text>
						</View>
					) : pdfError ? (
						<View style={styles.centerBox}>
							<Text style={{ fontSize: 13, color: theme.accentRed, textAlign: 'center', fontWeight: '600' }}>{pdfError}</Text>
						</View>
					) : pdfViewerHtml ? (
						<WebView source={{ html: pdfViewerHtml }} javaScriptEnabled domStorageEnabled style={{ flex: 1, backgroundColor: theme.background }} />
					) : null}
				</View>
			</Modal>
		</View>
	);
}

const styles = StyleSheet.create({
	container: { flex: 1 },
	topHeader: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10, borderBottomWidth: 1, gap: 10 },
	headerTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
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
	iconBtn: { width: 34, height: 34, borderRadius: 9, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
	versionSelectorBtn: {
		height: 38,
		paddingHorizontal: 10,
		borderRadius: 9,
		borderWidth: 1,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 5,
	},
	userAvatarBtn: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
	userAvatarText: { fontSize: 12, fontWeight: '800', letterSpacing: 0.4 },
	searchInput: { flex: 1, paddingVertical: 0 },
	errorBanner: { margin: 16, padding: 10, borderRadius: 10, borderWidth: 1 },
	loaderBox: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 48 },
	centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
	emptyBox: { padding: 24, borderRadius: 12, borderWidth: 1, alignItems: 'center', gap: 6 },
	listContent: { flexGrow: 1, paddingBottom: 24 },
	sectionHeaderRow: { paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: 1 },
	sectionTitle: { fontSize: 11, fontWeight: '800', letterSpacing: 0.5 },
	guidelineRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 12,
		paddingHorizontal: 16,
		paddingVertical: 12,
	},
	stageDot: { width: 7, height: 7, borderRadius: 4 },
	selectorBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 24 },
	selectorCard: { borderRadius: 14, borderWidth: 1, padding: 14, gap: 6 },
	selectorRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 12,
		paddingVertical: 10,
		borderRadius: 9,
		borderWidth: 1,
	},
	viewerHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingTop: 14, paddingBottom: 12, borderBottomWidth: 1 },
});
