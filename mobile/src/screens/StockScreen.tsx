/** @format */

import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Modal, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import {
	computeFuzzySearchScore,
	fetchAllDossiers,
	fetchCafcaOrderLines,
	fetchCafcaOrders,
	fetchStockArticleByBarcode,
	fetchStockOverview,
	mutateStock,
	type CafcaOrderLineDetail,
	type CafcaOrderSummary,
	type StockOverviewItem,
	type StudioDossierSummary,
} from '../api';
import { MobileWarehouse3DView } from '../components/MobileWarehouse3DView';
import { ArrowDown, ArrowUp, Camera, Check, ChevronDown, ChevronLeft, ChevronUp, ExternalLink, Folder, MapPin, Package, Plus, Search, Trash2, X } from '../icons';
import { type MobileMetadata } from '../metadata';
import { type MobileThemePalette } from '../theme';
import { formatMobileWarehouseLocation, getMobileRackById } from '../warehouseMap';

interface StockScreenProps {
	metadata: MobileMetadata;
	theme: MobileThemePalette;
	active?: boolean;
}

interface StockCartLine {
	barcode: string;
	title: string;
	locationName?: string;
	currentStock?: number;
	quantity: number;
}

export function StockScreen({ metadata, theme, active = true }: StockScreenProps) {
	const [loading, setLoading] = useState(true);
	const [refreshing, setRefreshing] = useState(false);
	const [items, setItems] = useState<StockOverviewItem[]>([]);
	const [dossiers, setDossiers] = useState<StudioDossierSummary[]>([]);

	// Active tile modal: 'order' | 'in' | 'out' | null
	const [activeModal, setActiveModal] = useState<'order' | 'in' | 'out' | null>(null);
	const [scanQuery, setScanQuery] = useState('');
	const [cartLines, setCartLines] = useState<StockCartLine[]>([]);
	const [noteInput, setNoteInput] = useState('');
	const [selectedDossierId, setSelectedDossierId] = useState('');
	const [dossierSearch, setDossierSearch] = useState('');
	const [showDossierPicker, setShowDossierPicker] = useState(false);
	const [confirmModalOpen, setConfirmModalOpen] = useState(false);
	const [projectInput, setProjectInput] = useState('');
	const [submitting, setSubmitting] = useState(false);
	const [lookingUpBarcode, setLookingUpBarcode] = useState(false);
	const [modalError, setModalError] = useState<string | null>(null);
	const [statusMsg, setStatusMsg] = useState<string | null>(null);

	// Cafca bestellingen overzicht
	const [cafcaOrders, setCafcaOrders] = useState<CafcaOrderSummary[]>([]);
	const [cafcaSearch, setCafcaSearch] = useState('');
	const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
	const [orderLinesByOrderId, setOrderLinesByOrderId] = useState<Record<string, CafcaOrderLineDetail[]>>({});
	const [loadingOrderId, setLoadingOrderId] = useState<string | null>(null);

	// QR & Barcode camera scanner
	const [cameraPermission, requestCameraPermission] = useCameraPermissions();
	const [scannerOpen, setScannerOpen] = useState(false);
	const scanLockRef = useRef(false);

	// Stock lookup search & 3D magazijn locatie modal
	const [lookupQuery, setLookupQuery] = useState('');
	const [lookupItem, setLookupItem] = useState<StockOverviewItem | null>(null);

	const loadStock = useCallback(async () => {
		try {
			const [overview, dossierList, ordersList] = await Promise.all([
				fetchStockOverview(metadata.domain),
				fetchAllDossiers(metadata.domain).catch(() => null),
				fetchCafcaOrders(metadata.domain).catch(() => []),
			]);
			setItems(overview.items);
			if (Array.isArray(dossierList) && dossierList.length > 0) {
				setDossiers(dossierList);
			}
			setCafcaOrders(Array.isArray(ordersList) ? ordersList : []);
		} catch {
		} finally {
			setLoading(false);
			setRefreshing(false);
		}
	}, [metadata.domain]);

	useEffect(() => {
		if (!active) return;
		void loadStock();
	}, [active, loadStock]);

	const orderItems = useMemo(() => items.filter((it) => it.needsOrder || it.quantity < 0 || (it.orderedQty || 0) > 0), [items]);
	const toOrderCount = useMemo(() => cafcaOrders.filter((o) => !o.delivered && !o.finished).length || items.filter((it) => it.needsOrder || it.quantity < 0).length, [cafcaOrders, items]);
	const orderedOnlyItems = useMemo(() => items.filter((it) => (it.orderedQty || 0) > 0), [items]);

	const filteredCafcaOrders = useMemo(() => {
		const q = cafcaSearch.trim().toLowerCase();
		if (!q) return cafcaOrders;
		return cafcaOrders.filter((o) => `${o.id} ${o.supplierName} ${o.projectId || ''} ${o.projectName || ''} ${o.ref || ''}`.toLowerCase().includes(q));
	}, [cafcaOrders, cafcaSearch]);

	const lookupResults = useMemo(() => {
		const q = lookupQuery.trim();
		if (!q) return [];
		return items
			.map((it) => {
				const locLabel = formatMobileWarehouseLocation(it);
				const score = computeFuzzySearchScore(q, [it.title, it.barcode, it.brand, it.category, locLabel].filter(Boolean).join(' '));
				return { item: it, locLabel, score };
			})
			.filter((entry) => entry.score > 0)
			.sort((a, b) => b.score - a.score)
			.slice(0, 12);
	}, [items, lookupQuery]);

	const toggleCafcaOrder = async (orderId: string) => {
		if (expandedOrderId === orderId) {
			setExpandedOrderId(null);
			return;
		}
		setExpandedOrderId(orderId);
		if (orderLinesByOrderId[orderId]) return;
		setLoadingOrderId(orderId);
		try {
			const lines = await fetchCafcaOrderLines(orderId, metadata.domain);
			setOrderLinesByOrderId((prev) => ({ ...prev, [orderId]: lines }));
		} catch {
			setOrderLinesByOrderId((prev) => ({ ...prev, [orderId]: [] }));
		} finally {
			setLoadingOrderId(null);
		}
	};

	const handleRequestCamera = async () => {
		setModalError(null);
		const res = await requestCameraPermission();
		if (res.granted) {
			scanLockRef.current = false;
			setScannerOpen(true);
			return;
		}
		if (!res.canAskAgain) {
			setModalError('Camerapermissie is geweigerd. Sta Camera toe in de app-instellingen.');
			void ((Linking as any).openSettings ? (Linking as any).openSettings() : Linking.openURL('app-settings:')).catch(() => {});
		} else {
			setModalError('Cameratoegang is vereist om QR-codes en barcodes te scannen.');
		}
	};

	const openBarcodeScanner = async () => {
		setModalError(null);
		if (scannerOpen) {
			setScannerOpen(false);
			return;
		}
		if (!cameraPermission?.granted) {
			await handleRequestCamera();
			return;
		}
		scanLockRef.current = false;
		setScannerOpen(true);
	};

	const lastScanRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });

	const handleCameraCodeScanned = async (rawData: string) => {
		const clean = String(rawData || '').trim();
		if (!clean || scanLockRef.current) return;
		const now = Date.now();
		if (lastScanRef.current.code === clean && now - lastScanRef.current.at < 1800) {
			return;
		}
		lastScanRef.current = { code: clean, at: now };
		scanLockRef.current = true;
		void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});

		try {
			const exact = items.find((it) => it.barcode.toLowerCase() === clean.toLowerCase());
			if (exact) {
				addArticleToCart({ barcode: exact.barcode, title: exact.title, locationName: exact.locationName, currentStock: exact.quantity });
				setStatusMsg(`Gescand: ${exact.title}`);
				return;
			}

			setLookingUpBarcode(true);
			const found = await fetchStockArticleByBarcode(clean, metadata.domain).catch(() => null);
			if (found) {
				addArticleToCart({ barcode: found.barcode || clean, title: found.title || clean });
				setStatusMsg(`Gescand: ${found.title || clean}`);
			} else {
				addArticleToCart({ barcode: clean, title: clean });
				setStatusMsg(`Gescand: ${clean}`);
			}
		} finally {
			setLookingUpBarcode(false);
			setTimeout(() => {
				scanLockRef.current = false;
			}, 900);
		}
	};

	const searchSuggestions = useMemo(() => {
		const q = scanQuery.trim().toLowerCase();
		if (!q) return [];
		return items
			.map((it, idx) => ({
				it,
				idx,
				score: computeFuzzySearchScore(q, `${it.title} ${it.brand || ''} ${it.barcode} ${it.locationName || ''}`),
			}))
			.filter((entry) => entry.score > 0)
			.sort((a, b) => b.score - a.score || a.idx - b.idx)
			.slice(0, 12)
			.map((entry) => entry.it);
	}, [items, scanQuery]);

	const filteredDossiers = useMemo(() => {
		const q = dossierSearch.trim().toLowerCase();
		if (!q) return dossiers.slice(0, 35);
		return dossiers
			.map((d, idx) => ({
				d,
				idx,
				score: computeFuzzySearchScore(q, `${d.dossierCode} ${d.name} ${d.clientName || ''}`),
			}))
			.filter((entry) => entry.score > 0)
			.sort((a, b) => b.score - a.score || a.idx - b.idx)
			.slice(0, 35)
			.map((entry) => entry.d);
	}, [dossiers, dossierSearch]);

	const selectedDossier = useMemo(() => dossiers.find((d) => d.id === selectedDossierId) || null, [dossiers, selectedDossierId]);

	const openTile = (tile: 'order' | 'in' | 'out', prefillLines: StockCartLine[] = []) => {
		void Haptics.selectionAsync().catch(() => {});
		setStatusMsg(null);
		setModalError(null);
		setScanQuery('');
		setCartLines(prefillLines);
		setNoteInput('');
		setSelectedDossierId('');
		setDossierSearch('');
		setProjectInput('');
		setShowDossierPicker(false);
		setConfirmModalOpen(false);
		setActiveModal(tile);
		scanLockRef.current = false;
		if (tile === 'in' || tile === 'out') {
			setScannerOpen(true);
			if (!cameraPermission?.granted) {
				void requestCameraPermission();
			}
		} else {
			setScannerOpen(false);
		}
	};

	const addArticleToCart = (line: { barcode: string; title: string; locationName?: string; currentStock?: number; addQty?: number }) => {
		void Haptics.selectionAsync().catch(() => {});
		const addAmt = Math.max(1, line.addQty || 1);
		setCartLines((prev) => {
			const idx = prev.findIndex((l) => l.barcode.toLowerCase() === line.barcode.toLowerCase());
			if (idx >= 0) {
				const next = [...prev];
				next[idx] = { ...next[idx], quantity: next[idx].quantity + addAmt, locationName: next[idx].locationName || line.locationName };
				return next;
			}
			return [{ barcode: line.barcode, title: line.title, locationName: line.locationName, currentStock: line.currentStock, quantity: addAmt }, ...prev];
		});
		setScanQuery('');
		setModalError(null);
	};

	const handleScanOrAddSubmit = async () => {
		const clean = scanQuery.trim();
		if (!clean) return;
		const exact = items.find((it) => it.barcode.toLowerCase() === clean.toLowerCase());
		if (exact) {
			addArticleToCart({ barcode: exact.barcode, title: exact.title, locationName: exact.locationName, currentStock: exact.quantity });
			return;
		}
		// If fuzzy search has 1 clear top hit on text (non-numeric), still allow barcode lookup if numeric/code
		setLookingUpBarcode(true);
		setModalError(null);
		try {
			const found = await fetchStockArticleByBarcode(clean, metadata.domain).catch(() => null);
			if (found) {
				addArticleToCart({ barcode: found.barcode || clean, title: found.title || clean });
			} else if (/^[a-zA-Z0-9._-]{4,}$/.test(clean)) {
				addArticleToCart({ barcode: clean, title: clean });
			} else if (searchSuggestions[0]) {
				const top = searchSuggestions[0];
				addArticleToCart({ barcode: top.barcode, title: top.title, locationName: top.locationName, currentStock: top.quantity });
			} else {
				setModalError(`Geen artikel gevonden voor "${clean}".`);
			}
		} finally {
			setLookingUpBarcode(false);
		}
	};

	const updateLineQty = (barcode: string, delta: number) => {
		void Haptics.selectionAsync().catch(() => {});
		setCartLines((prev) => prev.map((l) => (l.barcode === barcode ? { ...l, quantity: l.quantity + delta } : l)).filter((l) => l.quantity > 0));
	};

	const removeLine = (barcode: string) => {
		void Haptics.selectionAsync().catch(() => {});
		setCartLines((prev) => prev.filter((l) => l.barcode !== barcode));
	};

	const handleSubmitMutate = async () => {
		if (activeModal !== 'in' && activeModal !== 'out') return;
		if (cartLines.length === 0) {
			setModalError('Voeg minstens één artikel toe.');
			return;
		}

		setSubmitting(true);
		setModalError(null);
		try {
			const sign = activeModal === 'out' ? -1 : 1;
			const projectValue = projectInput.trim() || (selectedDossier ? `${selectedDossier.dossierCode} · ${selectedDossier.name}` : undefined);
			await mutateStock(
				{
					items: cartLines.map((l) => ({ barcode: l.barcode, quantity: sign * Math.max(1, l.quantity) })),
					dossierId: selectedDossier?.id || undefined,
					project: projectValue,
					userName: metadata.activeUserName || undefined,
					userId: metadata.activeUserId || metadata.activeUserEmail || undefined,
				},
				metadata.domain
			);
			void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
			const totalUnits = cartLines.reduce((sum, l) => sum + l.quantity, 0);
			const actionWord = activeModal === 'in' ? 'Ingeboekt' : 'Uitgeboekt';
			setConfirmModalOpen(false);
			setActiveModal(null);
			setStatusMsg(`${actionWord}: ${cartLines.length} ${cartLines.length === 1 ? 'artikel' : 'artikelen'} (${totalUnits} stuks)`);
			await loadStock();
		} catch (err: any) {
			setModalError(err?.message || 'Boeken mislukt.');
		} finally {
			setSubmitting(false);
		}
	};

	const totalCartUnits = cartLines.reduce((sum, l) => sum + l.quantity, 0);

	return (
		<View style={[styles.container, { backgroundColor: theme.background }]}>
			{!activeModal ? (
				<ScrollView
					contentContainerStyle={styles.content}
					refreshControl={
						<RefreshControl
							refreshing={refreshing}
							onRefresh={() => {
								setRefreshing(true);
								void loadStock();
							}}
							tintColor={theme.accent}
						/>
					}
				>
					<Text style={[styles.pageTitle, { color: theme.text }]}>Stock</Text>

					{/* Stock Lookup Searchbar */}
					<View style={[styles.lookupBar, { backgroundColor: theme.card, borderColor: theme.border }]}>
						<Search size={16} color={theme.textMuted} />
						<TextInput
							value={lookupQuery}
							onChangeText={setLookupQuery}
							placeholder="Zoek artikel, CA-code of locatie (bv. A1a)..."
							placeholderTextColor={theme.textMuted}
							style={[styles.scanInput, { color: theme.text, fontSize: 13 }]}
						/>
						{lookupQuery.length > 0 && (
							<TouchableOpacity activeOpacity={0.7} onPress={() => setLookupQuery('')}>
								<X size={15} color={theme.textMuted} />
							</TouchableOpacity>
						)}
					</View>

					{lookupQuery.trim().length > 0 && (
						<View style={[styles.cartCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
							{lookupResults.length === 0 ? (
								<Text style={{ fontSize: 12, color: theme.textMuted, paddingVertical: 12 }}>Geen artikelen gevonden.</Text>
							) : (
								lookupResults.map(({ item, locLabel }, idx) => (
									<TouchableOpacity
										key={item.barcode}
										activeOpacity={0.8}
										onPress={() => setLookupItem(item)}
										style={[styles.articleOption, { borderBottomColor: theme.border, borderBottomWidth: idx === lookupResults.length - 1 ? 0 : 1 }]}
									>
										<View style={{ flex: 1, minWidth: 0 }}>
											<Text style={{ fontSize: 13, fontWeight: '700', color: theme.text }} numberOfLines={1}>
												{item.title}
											</Text>
											<Text style={{ fontSize: 11, color: theme.textMuted, marginTop: 2 }} numberOfLines={1}>
												{item.barcode}
												{locLabel ? ` · ${locLabel}` : ''}
											</Text>
										</View>
										<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
											{locLabel ? (
												<View style={[styles.orderBadge, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}>
													<Text style={{ fontSize: 11, fontWeight: '800', color: theme.accent }}>
														{getMobileRackById(item.rackId) ? `${getMobileRackById(item.rackId)!.code}${item.shelfLevel || ''}${item.shelfSlot || ''}` : locLabel}
													</Text>
												</View>
											) : null}
											<View style={[styles.orderBadge, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
												<Text style={{ fontSize: 11, fontWeight: '800', color: item.quantity > 0 ? theme.text : theme.accentOrange }}>
													{item.quantity}
													{item.unit ? ` ${item.unit}` : ''}
												</Text>
											</View>
										</View>
									</TouchableOpacity>
								))
							)}
						</View>
					)}

					{statusMsg && (
						<View style={[styles.statusBanner, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}>
							<Text style={{ fontSize: 12, fontWeight: '700', color: theme.accent }}>{statusMsg}</Text>
						</View>
					)}

					{loading ? (
						<View style={styles.loaderBox}>
							<ActivityIndicator size="small" color={theme.accent} />
						</View>
					) : (
						<View style={styles.tilesGrid}>
							{/* Tegel 1: In */}
							<TouchableOpacity activeOpacity={0.82} onPress={() => openTile('in')} style={[styles.tile, { backgroundColor: theme.card, borderColor: theme.border }]}>
								<ArrowDown size={34} color={theme.accent} strokeWidth={2.2} />
								<Text style={[styles.tileTitle, { color: theme.text }]}>In</Text>
							</TouchableOpacity>

							{/* Tegel 2: Uit */}
							<TouchableOpacity activeOpacity={0.82} onPress={() => openTile('out')} style={[styles.tile, { backgroundColor: theme.card, borderColor: theme.border }]}>
								<ArrowUp size={34} color={theme.text} strokeWidth={2.2} />
								<Text style={[styles.tileTitle, { color: theme.text }]}>Uit</Text>
							</TouchableOpacity>

							{/* Tegel 3: Bestelling */}
							<TouchableOpacity
								activeOpacity={0.82}
								onPress={() => openTile('order')}
								style={[styles.tile, { backgroundColor: theme.card, borderColor: toOrderCount > 0 ? theme.accentOrange : theme.border }]}
							>
								{toOrderCount > 0 && (
									<View style={[styles.tileBadge, { backgroundColor: theme.accentOrange }]}>
										<Text style={styles.tileBadgeText}>{toOrderCount}</Text>
									</View>
								)}
								<Package size={34} color={toOrderCount > 0 ? theme.accentOrange : theme.text} strokeWidth={2} />
								<Text style={[styles.tileTitle, { color: theme.text }]}>Bestelling</Text>
							</TouchableOpacity>
						</View>
					)}
				</ScrollView>
			) : (
				<View style={{ flex: 1, backgroundColor: theme.background }}>
					<View style={[styles.subHeader, { borderBottomColor: theme.border }]}>
						<TouchableOpacity activeOpacity={0.8} onPress={() => setActiveModal(null)} style={[styles.closeBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
							<ChevronLeft size={18} color={theme.text} strokeWidth={2.3} />
						</TouchableOpacity>
						<Text style={[styles.sheetTitle, { color: theme.text, flex: 1 }]}>{activeModal === 'order' ? 'Bestellingen (Cafca)' : activeModal === 'in' ? 'Inboeken' : 'Uitboeken'}</Text>
						{activeModal !== 'order' && (
							<TouchableOpacity
								activeOpacity={0.85}
								onPress={() => void openBarcodeScanner()}
								style={[styles.headerScanBtn, { backgroundColor: scannerOpen ? theme.recessed : theme.accent, borderWidth: scannerOpen ? 1 : 0, borderColor: theme.border }]}
							>
								<Camera size={15} color={scannerOpen ? theme.text : theme.accentOnPrimary} strokeWidth={2.2} />
								<Text style={{ fontSize: 12, fontWeight: '700', color: scannerOpen ? theme.text : theme.accentOnPrimary }}>{scannerOpen ? 'Camera uit' : 'Camera aan'}</Text>
							</TouchableOpacity>
						)}
					</View>

					{activeModal === 'order' ? (
						<>
							<View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 }}>
								<View style={[styles.scanInputWrap, { flex: 0, backgroundColor: theme.card, borderColor: theme.border }]}>
									<Search size={14} color={theme.textMuted} strokeWidth={2.2} />
									<TextInput
										value={cafcaSearch}
										onChangeText={setCafcaSearch}
										placeholder="Zoek Cafca bestelling, leverancier of werf..."
										placeholderTextColor={theme.textMuted}
										style={[styles.scanInput, { color: theme.text }]}
									/>
									{Boolean(cafcaSearch) && (
										<TouchableOpacity activeOpacity={0.8} onPress={() => setCafcaSearch('')}>
											<X size={14} color={theme.textMuted} strokeWidth={2.2} />
										</TouchableOpacity>
									)}
								</View>
							</View>
							<ScrollView contentContainerStyle={styles.sheetBody}>
								{filteredCafcaOrders.length === 0 ? (
									<Text style={{ fontSize: 13, color: theme.textMuted, textAlign: 'center', paddingVertical: 24 }}>Geen Cafca bestellingen gevonden.</Text>
								) : (
									filteredCafcaOrders.map((order) => {
										const isExpanded = expandedOrderId === order.id;
										const lines = orderLinesByOrderId[order.id] || [];
										const isLoadingLines = loadingOrderId === order.id;
										const statusLabel = order.delivered ? 'Geleverd' : order.sent ? 'Verzonden' : 'Open';
										const statusColor = order.delivered ? theme.accent : order.sent ? theme.accentOrange : theme.textMuted;
										const remainingLines = lines.filter((l) => Math.max(0, l.quantity - l.quantityDelivered) > 0 && (l.matchedCaCode || l.ean || l.sku));

										return (
											<View key={order.id} style={[styles.cafcaOrderCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
												<TouchableOpacity activeOpacity={0.8} onPress={() => void toggleCafcaOrder(order.id)} style={styles.cafcaOrderHead}>
													<View style={{ flex: 1 }}>
														<Text style={{ fontSize: 13, fontWeight: '700', color: theme.text }} numberOfLines={1}>
															{order.supplierName || 'Onbekende leverancier'}
														</Text>
														<Text style={{ fontSize: 11, color: theme.textMuted }} numberOfLines={1}>
															{order.id} · {order.date ? order.date.slice(0, 10) : '-'}
															{order.projectName || order.projectId ? ` · ${order.projectName || order.projectId}` : ''}
														</Text>
													</View>
													<View style={[styles.orderBadge, { backgroundColor: theme.recessed, borderColor: statusColor }]}>
														<Text style={{ fontSize: 10, fontWeight: '800', color: statusColor }}>{statusLabel}</Text>
													</View>
													{isExpanded ? (
														<ChevronUp size={15} color={theme.textMuted} strokeWidth={2.2} />
													) : (
														<ChevronDown size={15} color={theme.textMuted} strokeWidth={2.2} />
													)}
												</TouchableOpacity>

												{isExpanded && (
													<View style={[styles.cafcaOrderBody, { borderTopColor: theme.border }]}>
														{isLoadingLines ? (
															<ActivityIndicator size="small" color={theme.accent} style={{ paddingVertical: 10 }} />
														) : lines.length === 0 ? (
															<Text style={{ fontSize: 11, color: theme.textMuted, paddingVertical: 6 }}>Geen orderregels gevonden.</Text>
														) : (
															<>
																{lines.map((ln) => (
																	<View key={`${order.id}-${ln.seqNr}`} style={styles.cafcaLineRow}>
																		<View style={{ flex: 1 }}>
																			<Text style={{ fontSize: 12, fontWeight: '600', color: theme.text }} numberOfLines={1}>
																				{ln.description || ln.sku || ln.ean}
																			</Text>
																			<Text style={{ fontSize: 10, color: theme.textMuted }} numberOfLines={1}>
																				{ln.matchedCaCode || ln.ean || ln.sku || '-'}
																			</Text>
																		</View>
																		<Text style={{ fontSize: 11, fontWeight: '700', color: theme.text }}>
																			{ln.quantityDelivered}/{ln.quantity} {ln.unit}
																		</Text>
																	</View>
																))}
																{remainingLines.length > 0 && (
																	<TouchableOpacity
																		activeOpacity={0.85}
																		onPress={() =>
																			openTile(
																				'in',
																				remainingLines.map((ln) => ({
																					barcode: ln.matchedCaCode || ln.ean || ln.sku,
																					title: ln.description || ln.sku || ln.ean,
																					quantity: Math.max(1, Math.round(ln.quantity - ln.quantityDelivered)),
																				}))
																			)
																		}
																		style={[styles.cafcaBookBtn, { backgroundColor: theme.accent }]}
																	>
																		<Text style={{ fontSize: 12, fontWeight: '700', color: theme.accentOnPrimary }}>Binnenboeken ({remainingLines.length})</Text>
																	</TouchableOpacity>
																)}
															</>
														)}
													</View>
												)}
											</View>
										);
									})
								)}
							</ScrollView>
						</>
					) : (
						<>
							{scannerOpen && (
								<View style={[styles.inlineScannerWrap, { borderColor: theme.border }]}>
									{cameraPermission?.granted ? (
										<>
											<View style={styles.inlineScannerBox}>
												<CameraView
													style={{ flex: 1 }}
													facing="back"
													active={scannerOpen}
													barcodeScannerSettings={{
														barcodeTypes: ['qr', 'ean13', 'ean8', 'code128', 'code39', 'upc_a', 'upc_e'],
													}}
													onMountError={(ev) => setModalError(ev?.message || 'Camera kon niet starten. Herbouw de app als expo-camera nieuw is.')}
													onBarcodeScanned={(result) => {
														if (result?.data) {
															void handleCameraCodeScanned(result.data);
														}
													}}
												/>
											</View>
										</>
									) : (
										<View style={styles.inlineScannerPermBox}>
											<Text style={{ fontSize: 12, fontWeight: '700', color: '#ffffff', textAlign: 'center', paddingHorizontal: 16 }}>Cameratoegang nodig om te scannen</Text>
											<TouchableOpacity activeOpacity={0.85} onPress={() => void handleRequestCamera()} style={[styles.headerScanBtn, { backgroundColor: theme.accent }]}>
												<Camera size={14} color={theme.accentOnPrimary} strokeWidth={2.2} />
												<Text style={{ fontSize: 12, fontWeight: '700', color: theme.accentOnPrimary }}>
													{cameraPermission && !cameraPermission.canAskAgain ? 'Open instellingen' : 'Camera aanzetten'}
												</Text>
											</TouchableOpacity>
										</View>
									)}
								</View>
							)}

							<ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
								{statusMsg && (
									<View style={[styles.statusBanner, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}>
										<Text style={{ fontSize: 12, fontWeight: '700', color: theme.accent }}>{statusMsg}</Text>
									</View>
								)}

								{modalError && (
									<View style={[styles.statusBanner, { backgroundColor: 'rgba(239, 68, 68, 0.12)', borderColor: theme.accentRed }]}>
										<Text style={{ fontSize: 12, fontWeight: '700', color: theme.accentRed }}>{modalError}</Text>
									</View>
								)}

								{/* Artikel zoeken / handmatig toevoegen */}
								<View style={styles.scanRow}>
									<View style={[styles.scanInputWrap, { backgroundColor: theme.card, borderColor: theme.border }]}>
										<Search size={14} color={theme.textMuted} strokeWidth={2.2} />
										<TextInput
											value={scanQuery}
											onChangeText={setScanQuery}
											onSubmitEditing={() => void handleScanOrAddSubmit()}
											placeholder="Zoek artikel of typ barcode..."
											placeholderTextColor={theme.textMuted}
											autoCapitalize="none"
											returnKeyType="done"
											style={[styles.scanInput, { color: theme.text }]}
										/>
										{Boolean(scanQuery) && (
											<TouchableOpacity activeOpacity={0.8} onPress={() => setScanQuery('')}>
												<X size={14} color={theme.textMuted} strokeWidth={2.2} />
											</TouchableOpacity>
										)}
									</View>
									<TouchableOpacity
										activeOpacity={0.85}
										disabled={lookingUpBarcode || !scanQuery.trim()}
										onPress={() => void handleScanOrAddSubmit()}
										style={[styles.addScanBtn, { backgroundColor: theme.accent, opacity: lookingUpBarcode || !scanQuery.trim() ? 0.45 : 1 }]}
									>
										{lookingUpBarcode ? <ActivityIndicator size="small" color={theme.accentOnPrimary} /> : <Plus size={17} color={theme.accentOnPrimary} strokeWidth={2.4} />}
									</TouchableOpacity>
								</View>

								{searchSuggestions.length > 0 && (
									<View style={[styles.pickerBox, { backgroundColor: theme.card, borderColor: theme.border }]}>
										<ScrollView style={{ maxHeight: 150 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
											{searchSuggestions.map((it) => (
												<TouchableOpacity
													key={it.barcode}
													activeOpacity={0.8}
													onPress={() => addArticleToCart({ barcode: it.barcode, title: it.title, currentStock: it.quantity })}
													style={[styles.articleOption, { borderBottomColor: theme.border }]}
												>
													<View style={{ flex: 1 }}>
														<Text style={{ fontSize: 12, fontWeight: '600', color: theme.text }} numberOfLines={1}>
															{it.title}
														</Text>
														<Text style={{ fontSize: 10, color: theme.textMuted }} numberOfLines={1}>
															{it.barcode}
															{it.locationName ? ` · ${it.locationName}` : ''}
														</Text>
													</View>
													<Text style={{ fontSize: 11, fontWeight: '700', color: theme.accent }}>{it.quantity}</Text>
												</TouchableOpacity>
											))}
										</ScrollView>
									</View>
								)}

								{/* Stap 3: Bonregels (lijstje van artikelen) */}
								{cartLines.length > 0 ? (
									<View style={[styles.cartCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
										{cartLines.map((line, idx) => (
											<View key={line.barcode} style={[styles.cartRow, idx > 0 && { borderTopWidth: 1, borderTopColor: theme.border }]}>
												<View style={{ flex: 1 }}>
													<Text style={{ fontSize: 13, fontWeight: '700', color: theme.text }} numberOfLines={1}>
														{line.title}
													</Text>
													<Text style={{ fontSize: 11, color: theme.textMuted }} numberOfLines={1}>
														{line.barcode}
														{typeof line.currentStock === 'number' ? ` · Voorraad: ${line.currentStock}` : ''}
													</Text>
												</View>
												<View style={styles.cartQtyControls}>
													<TouchableOpacity
														activeOpacity={0.8}
														onPress={() => updateLineQty(line.barcode, -1)}
														style={[styles.miniStepBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}
													>
														<Text style={{ fontSize: 14, fontWeight: '800', color: theme.text }}>−</Text>
													</TouchableOpacity>
													<Text style={{ minWidth: 24, textAlign: 'center', fontSize: 13, fontWeight: '800', color: theme.text }}>{line.quantity}</Text>
													<TouchableOpacity
														activeOpacity={0.8}
														onPress={() => updateLineQty(line.barcode, 1)}
														style={[styles.miniStepBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}
													>
														<Text style={{ fontSize: 14, fontWeight: '800', color: theme.text }}>+</Text>
													</TouchableOpacity>
													<TouchableOpacity activeOpacity={0.8} onPress={() => removeLine(line.barcode)} style={{ padding: 4 }}>
														<Trash2 size={14} color={theme.textMuted} strokeWidth={2.1} />
													</TouchableOpacity>
												</View>
											</View>
										))}
									</View>
								) : (
									<View style={[styles.emptyCartBox, { borderColor: theme.border }]}>
										<Text style={{ fontSize: 12, color: theme.textMuted, textAlign: 'center' }}>Scan een barcode of zoek een artikel om toe te voegen.</Text>
									</View>
								)}
							</ScrollView>

							<View style={[styles.sheetFooter, { borderTopColor: theme.border }]}>
								<TouchableOpacity
									activeOpacity={0.85}
									disabled={submitting || cartLines.length === 0}
									onPress={() => setConfirmModalOpen(true)}
									style={[styles.footerBtn, { backgroundColor: theme.accent, opacity: submitting || cartLines.length === 0 ? 0.5 : 1 }]}
								>
									<Text style={{ fontSize: 13, fontWeight: '700', color: theme.accentOnPrimary }}>
										{submitting ? 'Bezig...' : `${activeModal === 'in' ? 'Inboeken' : 'Uitboeken'}${totalCartUnits > 0 ? ` (${totalCartUnits})` : ''}`}
									</Text>
								</TouchableOpacity>
							</View>
						</>
					)}
				</View>
			)}

			{/* Optionele Dossier + Project pop-up bij boeken */}
			<Modal visible={confirmModalOpen} transparent animationType="fade" onRequestClose={() => setConfirmModalOpen(false)}>
				<View style={styles.confirmBackdrop}>
					<View style={[styles.confirmCard, { backgroundColor: theme.cardElevated, borderColor: theme.border }]}>
						<View style={[styles.sheetHeader, { borderBottomColor: theme.border }]}>
							<Text style={[styles.sheetTitle, { color: theme.text }]}>{activeModal === 'in' ? 'Inboeken' : 'Uitboeken'}</Text>
							<TouchableOpacity activeOpacity={0.8} onPress={() => setConfirmModalOpen(false)} style={[styles.closeBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
								<X size={15} color={theme.text} strokeWidth={2.2} />
							</TouchableOpacity>
						</View>

						<View style={styles.sheetBody}>
							<Text style={{ fontSize: 12, color: theme.textMuted }}>Koppel optioneel een dossier of project aan deze boeking, of boek direct door.</Text>

							<TouchableOpacity
								activeOpacity={0.8}
								onPress={() => setShowDossierPicker((v) => !v)}
								style={[styles.input, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: theme.card, borderColor: theme.border }]}
							>
								<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
									<Folder size={13} color={selectedDossier ? theme.accent : theme.textMuted} strokeWidth={2.1} />
									<Text style={{ fontSize: 13, color: selectedDossier ? theme.text : theme.textMuted }} numberOfLines={1}>
										{selectedDossier ? `${selectedDossier.dossierCode} · ${selectedDossier.name}` : 'Kies dossier (optioneel)...'}
									</Text>
								</View>
								{selectedDossier && (
									<TouchableOpacity activeOpacity={0.8} onPress={() => setSelectedDossierId('')}>
										<X size={13} color={theme.textMuted} strokeWidth={2.2} />
									</TouchableOpacity>
								)}
							</TouchableOpacity>

							{showDossierPicker && (
								<View style={[styles.pickerBox, { backgroundColor: theme.card, borderColor: theme.border }]}>
									<TextInput
										value={dossierSearch}
										onChangeText={setDossierSearch}
										placeholder="Zoek dossier..."
										placeholderTextColor={theme.textMuted}
										style={[styles.input, { backgroundColor: theme.recessed, color: theme.text, borderColor: theme.border, marginBottom: 6 }]}
									/>
									<ScrollView style={{ maxHeight: 140 }} nestedScrollEnabled>
										{filteredDossiers.map((d) => {
											const isSel = d.id === selectedDossierId;
											return (
												<TouchableOpacity
													key={d.id}
													activeOpacity={0.8}
													onPress={() => {
														setSelectedDossierId(d.id);
														setShowDossierPicker(false);
													}}
													style={{
														flexDirection: 'row',
														alignItems: 'center',
														justifyContent: 'space-between',
														paddingVertical: 7,
														paddingHorizontal: 8,
														borderRadius: 7,
														backgroundColor: isSel ? theme.accentSoft : 'transparent',
													}}
												>
													<Text style={{ fontSize: 12, fontWeight: '600', color: isSel ? theme.accent : theme.text, flex: 1 }} numberOfLines={1}>
														{d.dossierCode} · {d.name}
													</Text>
													{isSel && <Check size={13} color={theme.accent} strokeWidth={2.4} />}
												</TouchableOpacity>
											);
										})}
									</ScrollView>
								</View>
							)}

							<TextInput
								value={projectInput}
								onChangeText={setProjectInput}
								placeholder="Project / referentie (optioneel)..."
								placeholderTextColor={theme.textMuted}
								style={[styles.input, { backgroundColor: theme.card, color: theme.text, borderColor: theme.border }]}
							/>
						</View>

						<View style={[styles.sheetFooter, { borderTopColor: theme.border }]}>
							<TouchableOpacity
								activeOpacity={0.8}
								onPress={() => setConfirmModalOpen(false)}
								style={[styles.footerBtn, { backgroundColor: theme.recessed, borderColor: theme.border, borderWidth: 1 }]}
							>
								<Text style={{ fontSize: 13, fontWeight: '700', color: theme.text }}>Annuleren</Text>
							</TouchableOpacity>
							<TouchableOpacity
								activeOpacity={0.85}
								disabled={submitting}
								onPress={() => void handleSubmitMutate()}
								style={[styles.footerBtn, { backgroundColor: theme.accent, opacity: submitting ? 0.5 : 1 }]}
							>
								<Text style={{ fontSize: 13, fontWeight: '700', color: theme.accentOnPrimary }}>
									{submitting ? 'Bezig...' : selectedDossier || projectInput.trim() ? 'Bevestigen' : 'Direct boeken'}
								</Text>
							</TouchableOpacity>
						</View>
					</View>
				</View>
			</Modal>

			{/* Modal: 3D Magazijn Locatie Lookup */}
			<Modal visible={Boolean(lookupItem)} transparent animationType="slide" onRequestClose={() => setLookupItem(null)}>
				<View style={styles.backdrop}>
					<View style={[styles.sheet, { backgroundColor: theme.background, borderColor: theme.border }]}>
						<View style={[styles.sheetHeader, { borderBottomColor: theme.border }]}>
							<View style={{ flex: 1, paddingRight: 8 }}>
								<Text style={[styles.sheetTitle, { color: theme.text }]} numberOfLines={1}>
									{lookupItem?.title || ''}
								</Text>
								<Text style={{ fontSize: 11, color: theme.textMuted, marginTop: 2 }}>
									{lookupItem?.barcode}
									{lookupItem ? ` · Voorraad: ${lookupItem.quantity}${lookupItem.unit ? ` ${lookupItem.unit}` : ''}` : ''}
								</Text>
							</View>
							<TouchableOpacity activeOpacity={0.75} onPress={() => setLookupItem(null)} style={[styles.closeBtn, { borderColor: theme.border, backgroundColor: theme.card }]}>
								<X size={16} color={theme.text} />
							</TouchableOpacity>
						</View>

						{lookupItem &&
							(() => {
								const rack = getMobileRackById(lookupItem.rackId);
								const locCode = rack ? `${rack.code}${lookupItem.shelfLevel || ''}${lookupItem.shelfSlot || ''}` : '';
								const totalLevels = rack?.levels || 5;

								return (
									<ScrollView contentContainerStyle={styles.sheetBody}>
										<View style={[styles.cartCard, { backgroundColor: theme.card, borderColor: theme.border, paddingVertical: 10, gap: 4 }]}>
											<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
												<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
													<MapPin size={15} color={theme.accent} />
													<Text style={{ fontSize: 13, fontWeight: '800', color: theme.text }}>
														{formatMobileWarehouseLocation(lookupItem) || 'Geen vaste locatie ingesteld'}
													</Text>
												</View>
												{locCode ? (
													<View style={[styles.orderBadge, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}>
														<Text style={{ fontSize: 12, fontWeight: '800', color: theme.accent }}>{locCode}</Text>
													</View>
												) : null}
											</View>
											{rack && (
												<Text style={{ fontSize: 11, color: theme.textMuted }}>
													{rack.name} · {rack.zone}
												</Text>
											)}
										</View>

										{/* Three.js 3D Magazijn */}
										<View style={{ borderRadius: 12, borderWidth: 1, borderColor: theme.border, overflow: 'hidden' }}>
											<MobileWarehouse3DView
												selectedRackId={lookupItem.rackId}
												activeShelfLevel={lookupItem.shelfLevel}
												activeShelfSlot={lookupItem.shelfSlot}
												items={items}
												isDark={theme.mode === 'dark'}
												height={260}
											/>
										</View>

										{/* Schap & Vak indicator */}
										{rack && lookupItem.shelfLevel ? (
											<View style={[styles.cartCard, { backgroundColor: theme.card, borderColor: theme.border, paddingVertical: 10, gap: 6 }]}>
												<Text style={{ fontSize: 11, fontWeight: '700', color: theme.textMuted }}>
													SCHAP {lookupItem.shelfLevel} VAN {totalLevels}
													{lookupItem.shelfSlot ? ` · VAK ${lookupItem.shelfSlot.toUpperCase()}` : ''}
												</Text>
												<View style={{ gap: 3 }}>
													{Array.from({ length: totalLevels }, (_, idx) => {
														const lvl = totalLevels - idx;
														const isActiveLvl = lvl === lookupItem.shelfLevel;
														return (
															<View
																key={lvl}
																style={{
																	height: 16,
																	borderRadius: 4,
																	borderWidth: 1,
																	borderColor: isActiveLvl ? theme.accent : theme.border,
																	backgroundColor: isActiveLvl ? theme.accentSoft : theme.recessed,
																	flexDirection: 'row',
																	alignItems: 'center',
																	justifyContent: 'space-between',
																	paddingHorizontal: 8,
																}}
															>
																<Text style={{ fontSize: 9, fontWeight: '700', color: isActiveLvl ? theme.accent : theme.textMuted }}>
																	{rack.code}
																	{lvl}
																</Text>
																{isActiveLvl && (
																	<Text style={{ fontSize: 9, fontWeight: '800', color: theme.accent }}>
																		{lookupItem.shelfSlot ? `Vak ${lookupItem.shelfSlot}` : 'Hier'}
																	</Text>
																)}
															</View>
														);
													})}
												</View>
											</View>
										) : null}

										<TouchableOpacity
											activeOpacity={0.85}
											onPress={() => void Linking.openURL(`https://stock.${metadata.domain || 'crea-accent.app'}/?tab=warehouse`)}
											style={[styles.footerBtn, { backgroundColor: theme.accent, flexDirection: 'row', gap: 8 }]}
										>
											<ExternalLink size={15} color={theme.accentOnPrimary} />
											<Text style={{ fontSize: 13, fontWeight: '700', color: theme.accentOnPrimary }}>Open in 3D Magazijn</Text>
										</TouchableOpacity>
									</ScrollView>
								);
							})()}
					</View>
				</View>
			</Modal>
		</View>
	);
}

const styles = StyleSheet.create({
	container: { flex: 1 },
	content: { padding: 18, gap: 14, flexGrow: 1 },
	pageTitle: { fontSize: 22, fontWeight: '800', letterSpacing: -0.3 },
	statusBanner: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 9, borderWidth: 1 },
	loaderBox: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 48 },
	tilesGrid: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 14,
	},
	tile: {
		width: '47.8%',
		aspectRatio: 1.05,
		borderRadius: 12,
		borderWidth: 1,
		padding: 16,
		alignItems: 'center',
		justifyContent: 'center',
		gap: 12,
		position: 'relative',
	},
	tileBadge: {
		position: 'absolute',
		top: 10,
		right: 10,
		minWidth: 22,
		height: 22,
		paddingHorizontal: 6,
		borderRadius: 11,
		alignItems: 'center',
		justifyContent: 'center',
	},
	tileBadgeText: { fontSize: 11, fontWeight: '800', color: '#ffffff' },
	tileTitle: { fontSize: 15, fontWeight: '700', textAlign: 'center' },
	backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
	sheet: { maxHeight: '88%', borderTopLeftRadius: 20, borderTopRightRadius: 20, borderWidth: 1, overflow: 'hidden' },
	sheetHeader: {
		paddingHorizontal: 16,
		paddingVertical: 14,
		borderBottomWidth: 1,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	subHeader: {
		paddingHorizontal: 16,
		paddingVertical: 12,
		borderBottomWidth: 1,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
	},
	headerScanBtn: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		paddingHorizontal: 12,
		height: 34,
		borderRadius: 9,
	},
	sheetTitle: { fontSize: 17, fontWeight: '800' },
	closeBtn: { width: 32, height: 32, borderRadius: 8, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
	sheetBody: { padding: 16, gap: 12 },
	orderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingVertical: 10 },
	orderBadge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 7, borderWidth: 1 },
	scanRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
	lookupBar: {
		width: '100%',
		height: 42,
		flexGrow: 0,
		flexShrink: 0,
		borderRadius: 10,
		borderWidth: 1,
		paddingHorizontal: 12,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	scanInputWrap: {
		flex: 1,
		height: 38,
		borderRadius: 9,
		borderWidth: 1,
		paddingHorizontal: 10,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	scanInput: { flex: 1, fontSize: 13, paddingVertical: 0 },
	addScanBtn: { width: 38, height: 38, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
	articleOption: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingVertical: 9, borderBottomWidth: 1 },
	cartCard: { borderRadius: 10, borderWidth: 1, paddingHorizontal: 10 },
	cartRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingVertical: 10 },
	cartQtyControls: { flexDirection: 'row', alignItems: 'center', gap: 6 },
	miniStepBtn: { width: 28, height: 28, borderRadius: 7, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
	emptyCartBox: { borderRadius: 10, borderWidth: 1, borderStyle: 'dashed', padding: 16 },
	fieldRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
	fieldLabel: { width: 72, fontSize: 10, fontWeight: '700', letterSpacing: 0.7 },
	input: { height: 36, borderRadius: 8, borderWidth: 1, paddingHorizontal: 10, fontSize: 13 },
	pickerBox: { borderRadius: 10, borderWidth: 1, padding: 8 },
	sheetFooter: { paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, flexDirection: 'row', gap: 10 },
	footerBtn: { flex: 1, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
	cafcaOrderCard: { borderRadius: 11, borderWidth: 1, overflow: 'hidden' },
	cafcaOrderHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 11 },
	cafcaOrderBody: { borderTopWidth: 1, paddingHorizontal: 12, paddingVertical: 8, gap: 6 },
	cafcaLineRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingVertical: 4 },
	cafcaBookBtn: { marginTop: 6, height: 34, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
	inlineScannerWrap: {
		borderBottomWidth: 1,
		backgroundColor: '#000000',
	},
	inlineScannerBox: {
		height: 200,
		width: '100%',
		backgroundColor: '#000000',
	},
	inlineScannerPermBox: {
		height: 180,
		alignItems: 'center',
		justifyContent: 'center',
		gap: 10,
	},
	confirmBackdrop: {
		flex: 1,
		backgroundColor: 'rgba(0,0,0,0.6)',
		justifyContent: 'center',
		padding: 18,
	},
	confirmCard: {
		borderRadius: 16,
		borderWidth: 1,
		overflow: 'hidden',
	},
});
