/** @format */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Modal, RefreshControl, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import {
	bookCafcaOrderDelivery,
	computeFuzzySearchScore,
	deactivateCafcaOrder,
	fetchAllDossiers,
	fetchCafcaOrderDetail,
	fetchCafcaOrders,
	fetchStockArticleByBarcode,
	fetchStockOverview,
	mutateStock,
	printCafcaProjectLabel,
	type CafcaOrderLineDetail,
	type CafcaOrderSummary,
	type CafcaProjectCompletionInfo,
	type StockOverviewItem,
	type StudioDossierSummary,
} from '../api';
import { MobileDevHeaderButton } from '../components/MobileDebugOverlay';
import { MobileWarehouse3DView } from '../components/MobileWarehouse3DView';
import { ArrowDown, ArrowUp, Camera, Check, ChevronDown, ChevronLeft, ChevronUp, ExternalLink, Folder, MapPin, Package, Plus, Search, Slash, Ticket, Trash2, X } from '../icons';
import { type MobileMetadata } from '../metadata';
import { type MobileThemePalette } from '../theme';
import { formatMobileWarehouseLocation, getMobileRackById } from '../warehouseMap';

interface StockScreenProps {
	metadata: MobileMetadata;
	theme: MobileThemePalette;
	active?: boolean;
	onOpenAccount?: () => void;
}

function getInitials(name?: string): string {
	const raw = String(name || 'CA').trim();
	if (!raw) return 'CA';
	const parts = raw.split(/\s+/).filter(Boolean);
	if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
	return raw.slice(0, 2).toUpperCase();
}

interface StockCartLine {
	barcode: string;
	title: string;
	locationName?: string;
	currentStock?: number;
	quantity: number;
}

const STOCK_CACHE_KEY = 'crea_accent_mobile_stock_cache_v1';

export function StockScreen({ metadata, theme, active = true, onOpenAccount }: StockScreenProps) {
	const [loading, setLoading] = useState(true);
	const [refreshing, setRefreshing] = useState(false);
	const [items, setItems] = useState<StockOverviewItem[]>([]);
	const [dossiers, setDossiers] = useState<StudioDossierSummary[]>([]);

	// Active tile modal: 'order' | 'in' | 'out' | null
	const [activeModal, setActiveModal] = useState<'order' | 'in' | 'out' | null>(null);
	const [orderScope, setOrderScope] = useState<'internal' | 'stock' | 'external'>('external');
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
	const [selectedCafcaOrder, setSelectedCafcaOrder] = useState<CafcaOrderSummary | null>(null);
	const [orderLinesByOrderId, setOrderLinesByOrderId] = useState<Record<string, CafcaOrderLineDetail[]>>({});
	const [orderLinesErrorById, setOrderLinesErrorById] = useState<Record<string, string>>({});
	const [projectOrdersByOrderId, setProjectOrdersByOrderId] = useState<Record<string, CafcaOrderSummary[]>>({});
	const [loadingOrderId, setLoadingOrderId] = useState<string | null>(null);
	const [cafcaOrderDeliveries, setCafcaOrderDeliveries] = useState<Record<string, Record<number, number>>>({});
	const [cafcaOrderTargets, setCafcaOrderTargets] = useState<Record<string, 'project' | 'stock'>>({});
	const [cafcaOrderCallCustomer, setCafcaOrderCallCustomer] = useState<Record<string, boolean>>({});
	const [bookingCafcaOrderId, setBookingCafcaOrderId] = useState<string | null>(null);
	const [showProjectOrdersDropdown, setShowProjectOrdersDropdown] = useState(false);
	const recentlyBookedOrderIdsRef = useRef<Map<string, number>>(new Map());
	const loadStockSeqRef = useRef(0);
	const cafcaSearchRef = useRef(cafcaSearch);
	cafcaSearchRef.current = cafcaSearch;
	const [projectCompletionByOrderId, setProjectCompletionByOrderId] = useState<Record<string, CafcaProjectCompletionInfo | null>>({});
	const [projectStatusPrompt, setProjectStatusPrompt] = useState<{
		order: CafcaOrderSummary;
		info: CafcaProjectCompletionInfo;
	} | null>(null);
	const [projectLabelPrompt, setProjectLabelPrompt] = useState<{
		projectId: string;
		projectName?: string;
		copies: number;
		closeOrderOnFinish?: boolean;
	} | null>(null);
	const [printingProjectLabel, setPrintingProjectLabel] = useState(false);
	const [cafcaOrderOverride, setCafcaOrderOverride] = useState<Record<string, { dossierCode: string; dossierName?: string; projectId: string; projectName?: string } | null>>({});
	const [overridePickerOrderId, setOverridePickerOrderId] = useState<string | null>(null);
	const [overrideSearch, setOverrideSearch] = useState('');
	const [overrideSelectedDossierId, setOverrideSelectedDossierId] = useState('');
	const [deactivateOrderPrompt, setDeactivateOrderPrompt] = useState<CafcaOrderSummary | null>(null);
	const [deactivateReason, setDeactivateReason] = useState('');
	const [deactivatingOrder, setDeactivatingOrder] = useState(false);

	// QR & Barcode camera scanner
	const [cameraPermission, requestCameraPermission] = useCameraPermissions();
	const [scannerOpen, setScannerOpen] = useState(false);
	const scanLockRef = useRef(false);

	// Stock lookup search & 3D magazijn locatie modal
	const [lookupQuery, setLookupQuery] = useState('');
	const [lookupItem, setLookupItem] = useState<StockOverviewItem | null>(null);

	const persistStockCache = useCallback(
		(patch: {
			items?: StockOverviewItem[];
			dossiers?: StudioDossierSummary[];
			cafcaOrders?: CafcaOrderSummary[];
			orderLinesByOrderId?: Record<string, CafcaOrderLineDetail[]>;
			projectOrdersByOrderId?: Record<string, CafcaOrderSummary[]>;
		}) => {
			void AsyncStorage.getItem(STOCK_CACHE_KEY)
				.then((raw) => {
					const prev = raw ? (JSON.parse(raw) as Record<string, any>) : {};
					const next = { ...prev, ...patch, updatedAt: Date.now() };
					return AsyncStorage.setItem(STOCK_CACHE_KEY, JSON.stringify(next));
				})
				.catch(() => {});
		},
		[]
	);

	useEffect(() => {
		let cancelled = false;
		void AsyncStorage.getItem(STOCK_CACHE_KEY)
			.then((raw) => {
				if (cancelled || !raw) return;
				const parsed = JSON.parse(raw) as {
					items?: StockOverviewItem[];
					dossiers?: StudioDossierSummary[];
					cafcaOrders?: CafcaOrderSummary[];
					orderLinesByOrderId?: Record<string, CafcaOrderLineDetail[]>;
					projectOrdersByOrderId?: Record<string, CafcaOrderSummary[]>;
				};
				if (Array.isArray(parsed.items) && parsed.items.length > 0) {
					setItems(parsed.items);
					setLoading(false);
				}
				if (Array.isArray(parsed.dossiers) && parsed.dossiers.length > 0) {
					setDossiers(parsed.dossiers);
				}
				if (Array.isArray(parsed.cafcaOrders) && parsed.cafcaOrders.length > 0) {
					setCafcaOrders(parsed.cafcaOrders);
					setLoading(false);
				}
				if (parsed.orderLinesByOrderId && typeof parsed.orderLinesByOrderId === 'object') {
					setOrderLinesByOrderId(parsed.orderLinesByOrderId);
				}
				if (parsed.projectOrdersByOrderId && typeof parsed.projectOrdersByOrderId === 'object') {
					setProjectOrdersByOrderId(parsed.projectOrdersByOrderId);
				}
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	}, []);

	const loadStock = useCallback(async () => {
		const seq = ++loadStockSeqRef.current;
		try {
			const activeSearch = cafcaSearchRef.current.trim();
			const [overview, dossierList, ordersList, searchOrdersList] = await Promise.all([
				fetchStockOverview(metadata.domain).catch(() => null),
				fetchAllDossiers(metadata.domain).catch(() => null),
				fetchCafcaOrders(metadata.domain).catch(() => null),
				activeSearch.length >= 2 ? fetchCafcaOrders(metadata.domain, { limit: 100, search: activeSearch }).catch(() => null) : Promise.resolve(null),
			]);
			if (seq !== loadStockSeqRef.current) return;
			const now = Date.now();
			for (const [id, ts] of recentlyBookedOrderIdsRef.current.entries()) {
				if (now - ts > 120_000) recentlyBookedOrderIdsRef.current.delete(id);
			}
			const isRecentlyBooked = (id: string) => {
				const ts = recentlyBookedOrderIdsRef.current.get(id);
				return Boolean(ts && now - ts <= 120_000);
			};
			const cachePatch: Record<string, any> = {};
			if (overview && Array.isArray(overview.items)) {
				setItems(overview.items);
				cachePatch.items = overview.items;
			}
			if (Array.isArray(dossierList) && dossierList.length > 0) {
				setDossiers(dossierList);
				cachePatch.dossiers = dossierList;
			}
			if (Array.isArray(ordersList)) {
				const normalizedOrders = ordersList.map((o) => (isRecentlyBooked(o.id) ? { ...o, delivered: true } : o));
				cafcaSearchCacheRef.current.clear();
				setCafcaOrders(normalizedOrders);
				if (Array.isArray(searchOrdersList)) {
					const normalizedSearch = searchOrdersList.map((o) => (isRecentlyBooked(o.id) ? { ...o, delivered: true } : o));
					cafcaSearchCacheRef.current.set(activeSearch.toLowerCase(), { items: normalizedSearch, at: now });
					setCafcaSearchOrders(normalizedSearch);
				} else {
					const freshById = new Map(normalizedOrders.map((o) => [o.id, o]));
					setCafcaSearchOrders((prev) =>
						prev
							.filter((o) => !isRecentlyBooked(o.id))
							.map((o) => freshById.get(o.id) || o)
							.filter((o) => !o.delivered && !o.finished)
					);
				}
				cachePatch.cafcaOrders = normalizedOrders;
			}
			if (Object.keys(cachePatch).length > 0) {
				persistStockCache(cachePatch);
			}
		} catch {
		} finally {
			if (seq === loadStockSeqRef.current) {
				setLoading(false);
				setRefreshing(false);
			}
		}
	}, [metadata.domain, persistStockCache]);

	useEffect(() => {
		void loadStock();
	}, [loadStock]);

	useEffect(() => {
		const timer = setInterval(() => {
			void loadStock();
		}, 60_000);
		const sub = AppState.addEventListener('change', (nextState) => {
			if (nextState === 'active') {
				void loadStock();
			}
		});
		return () => {
			clearInterval(timer);
			sub.remove();
		};
	}, [loadStock]);

	useEffect(() => {
		if (active) {
			void loadStock();
		}
	}, [active, loadStock]);

	const [cafcaSearchOrders, setCafcaSearchOrders] = useState<CafcaOrderSummary[]>([]);
	const cafcaSearchCacheRef = useRef<Map<string, { items: CafcaOrderSummary[]; at: number }>>(new Map());
	const cafcaSearchSeqRef = useRef(0);

	useEffect(() => {
		const q = cafcaSearch.trim();
		if (q.length < 2) {
			setCafcaSearchOrders([]);
			return;
		}
		const key = q.toLowerCase();
		const cached = cafcaSearchCacheRef.current.get(key);
		if (cached && Date.now() - cached.at < 5 * 60 * 1000) {
			setCafcaSearchOrders(cached.items);
			return;
		}
		const timer = setTimeout(() => {
			const seq = ++cafcaSearchSeqRef.current;
			void fetchCafcaOrders(metadata.domain, { limit: 100, search: q })
				.then((found) => {
					if (seq !== cafcaSearchSeqRef.current) return;
					cafcaSearchCacheRef.current.set(key, { items: found, at: Date.now() });
					setCafcaSearchOrders(found);
				})
				.catch(() => {});
		}, 280);
		return () => clearTimeout(timer);
	}, [cafcaSearch, metadata.domain]);

	const isInternalCafcaOrder = (order: CafcaOrderSummary) => {
		const sup = String(order.supplierName || '')
			.trim()
			.toLowerCase();
		return sup.includes('crea-accent') || sup.includes('crea accent');
	};
	const isStockCafcaOrder = (order: CafcaOrderSummary) => {
		if (isInternalCafcaOrder(order)) return false;
		return (
			String(order.projectId || '')
				.trim()
				.toUpperCase() === 'P202210500'
		);
	};

	const orderItems = useMemo(() => items.filter((it) => it.needsOrder || it.quantity < 0 || (it.orderedQty || 0) > 0), [items]);
	const internalOrderCount = useMemo(() => cafcaOrders.filter((o) => !o.delivered && !o.finished && isInternalCafcaOrder(o)).length, [cafcaOrders]);
	const stockOrderCount = useMemo(() => cafcaOrders.filter((o) => !o.delivered && !o.finished && isStockCafcaOrder(o)).length, [cafcaOrders]);
	const externalOrderCount = useMemo(() => cafcaOrders.filter((o) => !o.delivered && !o.finished && !isInternalCafcaOrder(o) && !isStockCafcaOrder(o)).length, [cafcaOrders]);
	const orderedOnlyItems = useMemo(() => items.filter((it) => (it.orderedQty || 0) > 0), [items]);

	const filteredCafcaOrders = useMemo(() => {
		const now = Date.now();
		const merged = new Map<string, CafcaOrderSummary>();
		for (const o of cafcaSearchOrders) merged.set(o.id, o);
		for (const o of cafcaOrders) merged.set(o.id, o);
		const openOrders = Array.from(merged.values()).filter((o) => {
			if (o.delivered || o.finished) return false;
			if (orderScope === 'internal' && !isInternalCafcaOrder(o)) return false;
			if (orderScope === 'stock' && !isStockCafcaOrder(o)) return false;
			if (orderScope === 'external' && (isInternalCafcaOrder(o) || isStockCafcaOrder(o))) return false;
			const bookedAt = recentlyBookedOrderIdsRef.current.get(o.id);
			if (bookedAt && now - bookedAt <= 120_000) return false;
			return true;
		});
		const q = cafcaSearch.trim().toLowerCase();
		if (!q) return openOrders;
		return openOrders.filter((o) => `${o.id} ${o.supplierName} ${o.projectId || ''} ${o.projectName || ''} ${o.ref || ''}`.toLowerCase().includes(q));
	}, [cafcaOrders, cafcaSearchOrders, cafcaSearch, orderScope]);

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

	const openCafcaOrder = async (order: CafcaOrderSummary) => {
		setModalError(null);
		setStatusMsg(null);
		setShowProjectOrdersDropdown(false);
		setSelectedCafcaOrder(order);
		const orderId = order.id;
		const isStk =
			String(order.projectId || '')
				.trim()
				.toUpperCase() === 'P202210500';
		setCafcaOrderTargets((prev) => (prev[orderId] ? prev : { ...prev, [orderId]: isStk ? 'stock' : 'project' }));
		setCafcaOrderCallCustomer((prev) => (orderId in prev ? prev : { ...prev, [orderId]: false }));
		const hasCached = Array.isArray(orderLinesByOrderId[orderId]) && orderLinesByOrderId[orderId].length > 0;
		setOrderLinesErrorById((prev) => {
			if (!prev[orderId]) return prev;
			const next = { ...prev };
			delete next[orderId];
			return next;
		});
		if (!hasCached) setLoadingOrderId(orderId);
		try {
			const detail = await fetchCafcaOrderDetail(orderId, order.projectId, metadata.domain);
			const lines = detail.lines;
			if (lines.length > 0 || !hasCached) {
				setOrderLinesByOrderId((prev) => {
					const next = { ...prev, [orderId]: lines };
					persistStockCache({ orderLinesByOrderId: next });
					return next;
				});
			}
			setProjectOrdersByOrderId((prev) => {
				const next = { ...prev, [orderId]: detail.projectOrders };
				persistStockCache({ projectOrdersByOrderId: next });
				return next;
			});
			setProjectCompletionByOrderId((prev) => ({
				...prev,
				[orderId]: detail.projectCompletionInfo ?? null,
			}));
			setCafcaOrderDeliveries((prev) => {
				if (prev[orderId] && Object.keys(prev[orderId]).length > 0) return prev;
				const initMap: Record<number, number> = {};
				for (const l of lines) {
					initMap[l.seqNr] = 0;
				}
				return { ...prev, [orderId]: initMap };
			});
		} catch (err: any) {
			if (!hasCached) {
				setOrderLinesErrorById((prev) => ({ ...prev, [orderId]: err?.message || 'Kon orderregels niet laden.' }));
			}
		} finally {
			setLoadingOrderId(null);
		}
	};

	const handleBookCafcaOrder = async (order: CafcaOrderSummary, updateProjectStatusChoice?: boolean) => {
		if (bookingCafcaOrderId) return;
		const lines = orderLinesByOrderId[order.id] || [];
		const qtyMap = cafcaOrderDeliveries[order.id] || {};
		const target =
			cafcaOrderTargets[order.id] ||
			(String(order.projectId || '')
				.trim()
				.toUpperCase() === 'P202210500'
				? 'stock'
				: 'project');
		const payloadLines = lines.map((l) => ({ seqNr: l.seqNr, deliverQty: Number(qtyMap[l.seqNr] ?? 0) || 0 })).filter((l) => l.deliverQty > 0);
		if (payloadLines.length === 0) {
			setModalError('Geen aantallen om door te boeken.');
			return;
		}
		const markToCall = target === 'project' && Boolean(cafcaOrderCallCustomer[order.id]);
		if (updateProjectStatusChoice === undefined) {
			const allLinesComplete =
				lines.length > 0 && lines.every((l) => Math.round((Number(l.quantityDelivered || 0) + (Number(qtyMap[l.seqNr] ?? 0) || 0)) * 10000) >= Math.round(Number(l.quantity || 0) * 10000));
			const compInfo = projectCompletionByOrderId[order.id];
			if (
				target === 'project' &&
				!markToCall &&
				allLinesComplete &&
				compInfo &&
				compInfo.otherOpenOrdersCount === 0 &&
				compInfo.suggestedState > 0 &&
				compInfo.currentState !== compInfo.suggestedState
			) {
				setProjectStatusPrompt({ order, info: compInfo });
				return;
			}
		}
		setModalError(null);
		setStatusMsg(null);
		setBookingCafcaOrderId(order.id);
		const activeOverride = target === 'project' ? cafcaOrderOverride[order.id] || null : null;
		const effectiveProjectId = activeOverride?.projectId || String(order.projectId || '').trim();
		const effectiveProjectName = activeOverride?.projectName || order.projectName;
		try {
			const res = await bookCafcaOrderDelivery(
				{
					orderId: order.id,
					target,
					lines: payloadLines,
					userName: metadata.activeUserName || undefined,
					userId: metadata.activeUserId || metadata.activeUserEmail || undefined,
					markCustomerToCall: markToCall,
					updateProjectStatus: updateProjectStatusChoice === true,
					overrideProjectId: activeOverride?.projectId || undefined,
					overrideDossierId: activeOverride?.dossierCode || undefined,
				},
				metadata.domain
			);
			if (res?.success) {
				void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
				const compInfo = projectCompletionByOrderId[order.id];
				const statusSuffix =
					updateProjectStatusChoice === true && res?.result?.projectUpdatedState && compInfo?.suggestedStateLabel ? ` · Projectstatus → ${compInfo.suggestedStateLabel}` : '';
				setStatusMsg(`${order.id} doorgeboekt in Cafca (${target === 'stock' ? 'Voorraad' : 'Project'})${statusSuffix}.`);
				setOrderLinesByOrderId((prev) => {
					const copy = { ...prev };
					delete copy[order.id];
					return copy;
				});
				cafcaSearchCacheRef.current.clear();
				if (!res.result?.partialDelivery) {
					recentlyBookedOrderIdsRef.current.set(order.id, Date.now());
					setCafcaOrders((prev) => prev.map((o) => (o.id === order.id ? { ...o, delivered: true } : o)));
					setCafcaSearchOrders((prev) => prev.filter((o) => o.id !== order.id));
				}
				await loadStock();
				if (target === 'project' && effectiveProjectId && effectiveProjectId.toUpperCase() !== 'P202210500') {
					setProjectLabelPrompt({
						projectId: effectiveProjectId,
						projectName: effectiveProjectName,
						copies: 1,
						closeOrderOnFinish: true,
					});
				} else {
					setSelectedCafcaOrder(null);
				}
			} else {
				setModalError(res?.error || 'Doorboeken in Cafca mislukt.');
			}
		} catch (err: any) {
			setModalError(err?.message || 'Doorboeken in Cafca mislukt.');
		} finally {
			setBookingCafcaOrderId(null);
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

	const openTile = (tile: 'order' | 'in' | 'out', prefillLines: StockCartLine[] = [], scope: 'internal' | 'stock' | 'external' = 'external') => {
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
		if (tile === 'order') {
			setOrderScope(scope);
			setSelectedCafcaOrder(null);
			setCafcaSearch('');
		}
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
			<View style={[styles.topHeader, { backgroundColor: theme.foreground, borderBottomColor: theme.border }]}>
				<View style={styles.headerTopRow}>
					{!activeModal ? (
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
					) : (
						<View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
							<TouchableOpacity
								activeOpacity={0.8}
								onPress={() => {
									if (activeModal === 'order' && selectedCafcaOrder) {
										setSelectedCafcaOrder(null);
									} else {
										setActiveModal(null);
									}
								}}
								style={[styles.closeBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}
							>
								<ChevronLeft size={18} color={theme.text} strokeWidth={2.3} />
							</TouchableOpacity>
							{activeModal === 'order' && !selectedCafcaOrder ? (
								<View style={[styles.lookupBar, { backgroundColor: theme.card, borderColor: theme.border }]}>
									<Search size={16} color={theme.textMuted} />
									<TextInput
										value={cafcaSearch}
										onChangeText={setCafcaSearch}
										placeholder={
											orderScope === 'internal'
												? 'Zoek interne bestelling of werf...'
												: orderScope === 'stock'
													? 'Zoek voorraadbestelling of leverancier...'
													: 'Zoek externe bestelling, leverancier of werf...'
										}
										placeholderTextColor={theme.textMuted}
										style={[styles.scanInput, { color: theme.text, fontSize: 13 }]}
									/>
									{Boolean(cafcaSearch) && (
										<TouchableOpacity activeOpacity={0.7} onPress={() => setCafcaSearch('')}>
											<X size={15} color={theme.textMuted} />
										</TouchableOpacity>
									)}
								</View>
							) : (
								<Text style={[styles.sheetTitle, { color: theme.text, flex: 1 }]} numberOfLines={1}>
									{activeModal === 'order' ? `${selectedCafcaOrder?.id || ''} · ${selectedCafcaOrder?.supplierName || 'Cafca'}` : activeModal === 'in' ? 'Inboeken' : 'Uitboeken'}
								</Text>
							)}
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
					)}
					{activeModal === 'order' && selectedCafcaOrder && (
						<TouchableOpacity
							activeOpacity={0.8}
							onPress={() => {
								setDeactivateReason('');
								setDeactivateOrderPrompt(selectedCafcaOrder);
							}}
							style={[styles.userAvatarBtn, { backgroundColor: theme.recessed, borderColor: theme.accentRed }]}
						>
							<Slash size={15} color={theme.accentRed} strokeWidth={2.2} />
						</TouchableOpacity>
					)}
					{activeModal === 'order' &&
						selectedCafcaOrder &&
						(() => {
							const hdrOverride = cafcaOrderOverride[selectedCafcaOrder.id] || null;
							const hdrProjId = String(hdrOverride?.projectId || selectedCafcaOrder.projectId || '').trim();
							const hdrProjName = hdrOverride?.projectName || selectedCafcaOrder.projectName;
							if (!hdrProjId || hdrProjId.toUpperCase() === 'P202210500') return null;
							return (
								<TouchableOpacity
									activeOpacity={0.8}
									onPress={() =>
										setProjectLabelPrompt({
											projectId: hdrProjId,
											projectName: hdrProjName,
											copies: 1,
										})
									}
									style={[styles.userAvatarBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}
								>
									<Ticket size={16} color={theme.text} strokeWidth={2.2} />
								</TouchableOpacity>
							);
						})()}
					<MobileDevHeaderButton metadata={metadata} theme={theme} />
					{onOpenAccount && (
						<TouchableOpacity activeOpacity={0.8} onPress={onOpenAccount} style={[styles.userAvatarBtn, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}>
							<Text style={[styles.userAvatarText, { color: theme.accent }]}>{getInitials(metadata.activeUserName)}</Text>
						</TouchableOpacity>
					)}
				</View>

				{activeModal === 'order' &&
					selectedCafcaOrder &&
					(() => {
						const order = selectedCafcaOrder;
						const target =
							cafcaOrderTargets[order.id] ||
							(String(order.projectId || '')
								.trim()
								.toUpperCase() === 'P202210500'
								? 'stock'
								: 'project');
						const callCustomer = Boolean(cafcaOrderCallCustomer[order.id]);
						const remoteProjOrders = projectOrdersByOrderId[order.id];
						const dupOrders =
							order.projectId && order.projectId.trim().toUpperCase() !== 'P202210500'
								? remoteProjOrders && remoteProjOrders.length > 0
									? remoteProjOrders
									: cafcaOrders.filter(
											(o) =>
												o.id !== order.id &&
												String(o.projectId || '')
													.trim()
													.toUpperCase() ===
													String(order.projectId || '')
														.trim()
														.toUpperCase()
										)
								: [];
						const matchedDossier = order.dossierId
							? dossiers.find((d) => String(d.dossierCode || '').toUpperCase() === String(order.dossierId || '').toUpperCase() || d.id === order.dossierId)
							: undefined;

						return (
							<View style={{ marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: theme.border, gap: 8 }}>
								<View style={{ gap: 4 }}>
									<View style={styles.fieldRow}>
										<Text style={[styles.fieldLabel, { color: theme.textMuted }]}>DOSSIER</Text>
										<Text style={{ flex: 1, fontSize: 12, fontWeight: '600', color: theme.text }} numberOfLines={1}>
											{[order.dossierId, matchedDossier?.name].filter(Boolean).join(' · ') || '—'}
										</Text>
									</View>
									<View style={styles.fieldRow}>
										<Text style={[styles.fieldLabel, { color: theme.textMuted }]}>PROJECT</Text>
										<Text style={{ flex: 1, fontSize: 12, fontWeight: '600', color: theme.text }} numberOfLines={1}>
											{[order.projectId, order.projectName].filter(Boolean).join(' · ') || '—'}
										</Text>
									</View>
									{(order.date || order.ref) && (
										<View style={styles.fieldRow}>
											<Text style={[styles.fieldLabel, { color: theme.textMuted }]}>DATUM</Text>
											<Text style={{ flex: 1, fontSize: 12, fontWeight: '600', color: theme.textMuted }} numberOfLines={1}>
												{[order.date ? order.date.slice(0, 10) : '', order.ref ? `Ref: ${order.ref}` : ''].filter(Boolean).join(' · ')}
											</Text>
										</View>
									)}
								</View>

								{dupOrders.length > 0 && (
									<View style={{ borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 8 }}>
										<TouchableOpacity activeOpacity={0.8} onPress={() => setShowProjectOrdersDropdown((v) => !v)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
											<Folder size={13} color={theme.accent} strokeWidth={2.2} />
											<Text style={{ flex: 1, fontSize: 12, fontWeight: '700', color: theme.text }}>Bestellingen in dit project ({dupOrders.length})</Text>
											{showProjectOrdersDropdown ? (
												<ChevronUp size={15} color={theme.textMuted} strokeWidth={2.2} />
											) : (
												<ChevronDown size={15} color={theme.textMuted} strokeWidth={2.2} />
											)}
										</TouchableOpacity>
										{showProjectOrdersDropdown && (
											<View style={{ marginTop: 6, gap: 4 }}>
												{dupOrders.map((d) => {
													const isDone = Boolean(d.delivered || d.finished);
													return (
														<TouchableOpacity
															key={d.id}
															activeOpacity={0.8}
															onPress={() => void openCafcaOrder(d)}
															style={{
																flexDirection: 'row',
																alignItems: 'center',
																justifyContent: 'space-between',
																paddingVertical: 6,
																paddingHorizontal: 8,
																borderRadius: 7,
																backgroundColor: theme.recessed,
															}}
														>
															<Text style={{ flex: 1, fontSize: 11, fontWeight: '700', color: theme.text }} numberOfLines={1}>
																{d.id} · {d.supplierName || 'Onbekend'} ({d.date ? d.date.slice(0, 10) : '-'})
															</Text>
															{isDone ? (
																<View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
																	<Check size={13} color={theme.accent} strokeWidth={2.5} />
																	<Text style={{ fontSize: 10, fontWeight: '700', color: theme.accent }}>Klaar</Text>
																</View>
															) : d.partialDelivery || d.backorder ? (
																<Text style={{ fontSize: 10, fontWeight: '700', color: theme.accentOrange }}>{d.backorder ? 'Backorder' : 'Deels'}</Text>
															) : (
																<Text style={{ fontSize: 10, fontWeight: '700', color: d.sent ? theme.accentOrange : theme.textMuted }}>
																	{d.sent ? 'Verzonden' : 'Open'}
																</Text>
															)}
														</TouchableOpacity>
													);
												})}
											</View>
										)}
									</View>
								)}

								<View style={{ flexDirection: 'row', backgroundColor: theme.recessed, borderRadius: 9, padding: 3, borderWidth: 1, borderColor: theme.border }}>
									{(['project', 'stock'] as const).map((opt) => {
										const activeOpt = target === opt;
										return (
											<TouchableOpacity
												key={opt}
												activeOpacity={0.85}
												onPress={() => setCafcaOrderTargets((prev) => ({ ...prev, [order.id]: opt }))}
												style={{
													flex: 1,
													height: 30,
													borderRadius: 7,
													alignItems: 'center',
													justifyContent: 'center',
													backgroundColor: activeOpt ? theme.accent : 'transparent',
												}}
											>
												<Text style={{ fontSize: 12, fontWeight: '700', color: activeOpt ? theme.accentOnPrimary : theme.textMuted }}>
													{opt === 'project' ? 'Project' : 'Voorraad'}
												</Text>
											</TouchableOpacity>
										);
									})}
								</View>

								{target === 'project' && Boolean(order.projectId) && (
									<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
										<Text style={{ fontSize: 12, fontWeight: '600', color: theme.text }}>Klant te bellen (GPL)</Text>
										<Switch
											value={callCustomer}
											onValueChange={(val) => setCafcaOrderCallCustomer((prev) => ({ ...prev, [order.id]: val }))}
											trackColor={{ false: theme.border, true: theme.accent }}
											thumbColor="#ffffff"
										/>
									</View>
								)}

								{target === 'project' &&
									(() => {
										const activeOverride = cafcaOrderOverride[order.id] || null;
										return (
											<View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
												<TouchableOpacity
													activeOpacity={0.8}
													onPress={() => {
														setOverrideSearch('');
														setOverrideSelectedDossierId('');
														setOverridePickerOrderId(order.id);
													}}
													style={{
														flex: 1,
														flexDirection: 'row',
														alignItems: 'center',
														gap: 6,
														paddingHorizontal: 10,
														paddingVertical: 7,
														borderRadius: 8,
														borderWidth: 1,
														borderColor: activeOverride ? theme.accentBorder : theme.border,
														backgroundColor: activeOverride ? theme.accentSoft : theme.recessed,
													}}
												>
													<Folder size={13} color={activeOverride ? theme.accent : theme.textMuted} strokeWidth={2.1} />
													<Text style={{ flex: 1, fontSize: 12, fontWeight: '600', color: activeOverride ? theme.accent : theme.textMuted }} numberOfLines={1}>
														{activeOverride
															? `Overrule: ${activeOverride.dossierCode} · ${activeOverride.projectId} ${activeOverride.projectName || ''}`
															: 'Overrule dossier / project (optioneel)'}
													</Text>
												</TouchableOpacity>
												{activeOverride && (
													<TouchableOpacity
														activeOpacity={0.8}
														onPress={() => {
															setCafcaOrderOverride((prev) => ({ ...prev, [order.id]: null }));
															void fetchCafcaOrderDetail(order.id, order.projectId, metadata.domain)
																.then((detail) => {
																	setProjectCompletionByOrderId((prev) => ({ ...prev, [order.id]: detail.projectCompletionInfo ?? null }));
																})
																.catch(() => {});
														}}
														style={{
															width: 30,
															height: 30,
															borderRadius: 8,
															borderWidth: 1,
															borderColor: theme.border,
															backgroundColor: theme.recessed,
															alignItems: 'center',
															justifyContent: 'center',
														}}
													>
														<X size={14} color={theme.textMuted} />
													</TouchableOpacity>
												)}
											</View>
										);
									})()}
							</View>
						);
					})()}
			</View>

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
								<ArrowUp size={34} color={theme.accentOrange} strokeWidth={2.2} />
								<Text style={[styles.tileTitle, { color: theme.text }]}>Uit</Text>
							</TouchableOpacity>

							{/* Tegel 3: Bestelling intern */}
							<TouchableOpacity
								activeOpacity={0.82}
								onPress={() => openTile('order', [], 'internal')}
								style={[styles.tile, { backgroundColor: theme.card, borderColor: internalOrderCount > 0 ? theme.accent : theme.border }]}
							>
								{internalOrderCount > 0 && (
									<View style={[styles.tileBadge, { backgroundColor: theme.accent }]}>
										<Text style={styles.tileBadgeText}>{internalOrderCount}</Text>
									</View>
								)}
								<Package size={34} color={theme.accent} strokeWidth={2} />
								<Text style={[styles.tileTitle, { color: theme.text }]}>Bestelling intern</Text>
							</TouchableOpacity>

							{/* Tegel 4: Bestelling extern */}
							<TouchableOpacity
								activeOpacity={0.82}
								onPress={() => openTile('order', [], 'external')}
								style={[styles.tile, { backgroundColor: theme.card, borderColor: externalOrderCount > 0 ? theme.accentOrange : theme.border }]}
							>
								{externalOrderCount > 0 && (
									<View style={[styles.tileBadge, { backgroundColor: theme.accentOrange }]}>
										<Text style={styles.tileBadgeText}>{externalOrderCount}</Text>
									</View>
								)}
								<Package size={34} color={theme.accentOrange} strokeWidth={2} />
								<Text style={[styles.tileTitle, { color: theme.text }]}>Bestelling extern</Text>
							</TouchableOpacity>

							{/* Tegel 5: Bestelling voorraad */}
							<TouchableOpacity
								activeOpacity={0.82}
								onPress={() => openTile('order', [], 'stock')}
								style={[styles.tile, { backgroundColor: theme.card, borderColor: stockOrderCount > 0 ? theme.accent : theme.border }]}
							>
								{stockOrderCount > 0 && (
									<View style={[styles.tileBadge, { backgroundColor: theme.accent }]}>
										<Text style={styles.tileBadgeText}>{stockOrderCount}</Text>
									</View>
								)}
								<Package size={34} color={theme.accent} strokeWidth={2} />
								<Text style={[styles.tileTitle, { color: theme.text }]}>Bestelling voorraad</Text>
							</TouchableOpacity>
						</View>
					)}
				</ScrollView>
			) : (
				<View style={{ flex: 1, backgroundColor: theme.background }}>
					{activeModal === 'order' ? (
						selectedCafcaOrder ? (
							(() => {
								const order = selectedCafcaOrder;
								const lines = orderLinesByOrderId[order.id] || [];
								const isLoadingLines = loadingOrderId === order.id;
								const target =
									cafcaOrderTargets[order.id] ||
									(String(order.projectId || '')
										.trim()
										.toUpperCase() === 'P202210500'
										? 'stock'
										: 'project');
								const callCustomer = Boolean(cafcaOrderCallCustomer[order.id]);
								const qtyMap = cafcaOrderDeliveries[order.id] || {};
								const dupOrders =
									order.projectId && order.projectId.trim().toUpperCase() !== 'P202210500'
										? cafcaOrders.filter(
												(o) =>
													o.id !== order.id &&
													String(o.projectId || '')
														.trim()
														.toUpperCase() ===
														String(order.projectId || '')
															.trim()
															.toUpperCase()
											)
										: [];
								const hasDeliverable = lines.some((l) => (Number(qtyMap[l.seqNr] ?? 0) || 0) > 0);
								const isBooking = bookingCafcaOrderId === order.id;

								return (
									<>
										<ScrollView contentContainerStyle={{ paddingBottom: 16 }}>
											{(statusMsg || modalError) && (
												<View style={{ paddingHorizontal: 16, paddingTop: 12, gap: 8 }}>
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
												</View>
											)}

											{isLoadingLines ? (
												<ActivityIndicator size="small" color={theme.accent} style={{ paddingVertical: 24 }} />
											) : lines.length === 0 ? (
												<View style={{ alignItems: 'center', paddingVertical: 24, gap: 10 }}>
													<Text style={{ fontSize: 13, color: orderLinesErrorById[order.id] ? '#ef4444' : theme.textMuted, textAlign: 'center' }}>
														{orderLinesErrorById[order.id] || 'Geen orderregels gevonden.'}
													</Text>
													<TouchableOpacity
														onPress={() => openCafcaOrder(order)}
														style={{
															paddingHorizontal: 14,
															paddingVertical: 8,
															borderRadius: 8,
															borderWidth: 1,
															borderColor: theme.border,
															backgroundColor: theme.foreground,
														}}
													>
														<Text style={{ fontSize: 12, fontWeight: '600', color: theme.text }}>Opnieuw laden</Text>
													</TouchableOpacity>
												</View>
											) : (
												<View>
													{lines.map((ln) => {
														const curQty = Number(qtyMap[ln.seqNr] ?? 0) || 0;
														const maxQty = Math.max(0, Number(ln.quantity || 0) - Number(ln.quantityDelivered || 0));
														const isComplete = Number(ln.quantity || 0) > 0 && Number(ln.quantityDelivered || 0) + curQty >= Number(ln.quantity || 0);
														const setLineQty = (nextQty: number) =>
															setCafcaOrderDeliveries((prev) => ({
																...prev,
																[order.id]: {
																	...(prev[order.id] || {}),
																	[ln.seqNr]: Math.max(0, nextQty),
																},
															}));

														return (
															<View
																key={`${order.id}-${ln.seqNr}`}
																style={[
																	styles.cartRow,
																	{
																		paddingHorizontal: 16,
																		borderBottomWidth: 1,
																		borderBottomColor: theme.border,
																		backgroundColor: isComplete ? 'rgba(34, 197, 94, 0.14)' : 'transparent',
																	},
																]}
															>
																<View style={{ flex: 1 }}>
																	<Text style={{ fontSize: 13, fontWeight: '700', color: theme.text }} numberOfLines={2}>
																		{ln.description || ln.sku || ln.ean}
																	</Text>
																	<Text style={{ fontSize: 11, color: theme.textMuted }} numberOfLines={1}>
																		{ln.matchedCaCode || ln.ean || ln.sku || '-'} · Geboekt: {ln.quantityDelivered}/{ln.quantity} {ln.unit}
																		{Number(ln.backorder || 0) > 0 ? ` · Backorder: ${ln.backorder}` : ''}
																	</Text>
																</View>
																<View style={styles.cartQtyControls}>
																	<TouchableOpacity
																		activeOpacity={0.8}
																		onPress={() => setLineQty(Math.max(0, curQty - 1))}
																		onLongPress={() => {
																			void Haptics.selectionAsync().catch(() => {});
																			setLineQty(0);
																		}}
																		style={[styles.miniStepBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}
																	>
																		<Text style={{ fontSize: 14, fontWeight: '800', color: theme.text }}>-</Text>
																	</TouchableOpacity>
																	<TextInput
																		value={String(curQty)}
																		onChangeText={(txt) => {
																			const clean = txt.replace(/[^0-9.,]/g, '').replace(',', '.');
																			const parsed = clean === '' ? 0 : Number(clean);
																			if (!Number.isNaN(parsed)) setLineQty(parsed);
																		}}
																		keyboardType="numeric"
																		style={{
																			minWidth: 38,
																			height: 28,
																			paddingHorizontal: 4,
																			paddingVertical: 0,
																			borderRadius: 7,
																			borderWidth: 1,
																			borderColor: curQty > 0 ? theme.accent : theme.border,
																			backgroundColor: curQty > 0 ? theme.accentSoft : theme.card,
																			textAlign: 'center',
																			fontSize: 13,
																			fontWeight: '800',
																			color: curQty > 0 ? theme.accent : theme.text,
																		}}
																	/>
																	<TouchableOpacity
																		activeOpacity={0.8}
																		onPress={() => setLineQty(curQty + 1)}
																		onLongPress={() => {
																			void Haptics.selectionAsync().catch(() => {});
																			setLineQty(maxQty > 0 ? maxQty : Number(ln.quantity || 0));
																		}}
																		style={[styles.miniStepBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}
																	>
																		<Text style={{ fontSize: 14, fontWeight: '800', color: theme.text }}>+</Text>
																	</TouchableOpacity>
																</View>
															</View>
														);
													})}
												</View>
											)}
										</ScrollView>

										<View style={[styles.sheetFooter, { borderTopColor: theme.border }]}>
											<TouchableOpacity
												activeOpacity={0.85}
												disabled={isBooking || !hasDeliverable || isLoadingLines}
												onPress={() => void handleBookCafcaOrder(order)}
												style={[styles.footerBtn, { backgroundColor: theme.accent, opacity: isBooking || !hasDeliverable || isLoadingLines ? 0.5 : 1 }]}
											>
												{isBooking ? (
													<ActivityIndicator size="small" color={theme.accentOnPrimary} />
												) : (
													<Text style={{ fontSize: 13, fontWeight: '700', color: theme.accentOnPrimary }}>
														Doorboeken in Cafca ({target === 'stock' ? 'Voorraad' : 'Project'})
													</Text>
												)}
											</TouchableOpacity>
										</View>
									</>
								);
							})()
						) : (
							<>
								<ScrollView contentContainerStyle={{ paddingBottom: 16 }}>
									{(statusMsg || modalError) && (
										<View style={{ paddingHorizontal: 16, paddingTop: 12, gap: 8 }}>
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
										</View>
									)}
									{filteredCafcaOrders.length === 0 ? (
										<Text style={{ fontSize: 13, color: theme.textMuted, textAlign: 'center', paddingVertical: 24 }}>
											Geen openstaande {orderScope === 'internal' ? 'interne' : orderScope === 'stock' ? 'voorraad' : 'externe'} Cafca bestellingen gevonden.
										</Text>
									) : (
										<View>
											{(() => {
												const todayIso = new Date().toISOString().slice(0, 10);
												return filteredCafcaOrders.map((order) => {
													const delivDate = order.deliveryDate ? order.deliveryDate.slice(0, 10) : '';
													const isOverdue = !order.delivered && !order.finished && Boolean(delivDate) && delivDate < todayIso;
													const statusLabel = order.backorder ? 'Backorder' : order.partialDelivery ? 'Deels' : order.sent ? 'Verzonden' : 'Open';
													const statusColor = order.backorder || order.partialDelivery || order.sent ? theme.accentOrange : theme.textMuted;

													return (
														<TouchableOpacity
															key={order.id}
															activeOpacity={0.75}
															onPress={() => void openCafcaOrder(order)}
															style={[styles.cafcaOrderHead, { paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: theme.border }]}
														>
															<View style={{ flex: 1 }}>
																<Text style={{ fontSize: 13, fontWeight: '700', color: theme.text }} numberOfLines={1}>
																	{order.supplierName || 'Onbekende leverancier'}
																</Text>
																<Text style={{ fontSize: 11, color: theme.textMuted, marginTop: 2 }} numberOfLines={1}>
																	{order.id} · {order.date ? order.date.slice(0, 10) : '-'}
																	{delivDate ? ` · Lev: ${delivDate}` : ''}
																	{order.projectName || order.projectId ? ` · ${order.projectName || order.projectId}` : ''}
																</Text>
															</View>
															<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
																{isOverdue && (
																	<View style={[styles.orderBadge, { backgroundColor: theme.recessed, borderColor: theme.accentRed }]}>
																		<Text style={{ fontSize: 10, fontWeight: '800', color: theme.accentRed }}>Te laat</Text>
																	</View>
																)}
																<View style={[styles.orderBadge, { backgroundColor: theme.recessed, borderColor: statusColor }]}>
																	<Text style={{ fontSize: 10, fontWeight: '800', color: statusColor }}>{statusLabel}</Text>
																</View>
															</View>
														</TouchableOpacity>
													);
												});
											})()}
										</View>
									)}
								</ScrollView>
							</>
						)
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

			<Modal visible={Boolean(projectStatusPrompt)} transparent animationType="fade" onRequestClose={() => setProjectStatusPrompt(null)}>
				<View style={[styles.backdrop, { justifyContent: 'center', padding: 20 }]}>
					<View style={[styles.sheet, { backgroundColor: theme.card, borderColor: theme.border, borderRadius: 16, padding: 18, gap: 12 }]}>
						<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
							<Text style={{ fontSize: 16, fontWeight: '800', color: theme.text, flex: 1 }}>Alle bestellingen zijn binnen</Text>
							<TouchableOpacity onPress={() => setProjectStatusPrompt(null)} style={{ padding: 4 }}>
								<X size={18} color={theme.textMuted} />
							</TouchableOpacity>
						</View>
						<Text style={{ fontSize: 13, lineHeight: 19, color: theme.textMuted }}>Alle bestellingen zijn binnen, project status updaten?</Text>
						{projectStatusPrompt && (
							<View style={{ borderRadius: 10, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.recessed, padding: 12, gap: 4 }}>
								<Text style={{ fontSize: 12, fontWeight: '700', color: theme.textMuted }}>
									{projectStatusPrompt.info.projectId} · {projectStatusPrompt.info.projectDescr}
								</Text>
								<Text style={{ fontSize: 14, fontWeight: '800', color: theme.accent }}>{projectStatusPrompt.info.suggestedStateLabel}</Text>
							</View>
						)}
						<View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
							<TouchableOpacity
								activeOpacity={0.85}
								onPress={() => {
									const targetOrder = projectStatusPrompt?.order;
									setProjectStatusPrompt(null);
									if (targetOrder) void handleBookCafcaOrder(targetOrder, false);
								}}
								style={[styles.footerBtn, { flex: 1, backgroundColor: theme.recessed, borderWidth: 1, borderColor: theme.border }]}
							>
								<Text style={{ fontSize: 13, fontWeight: '700', color: theme.text }}>Alleen doorboeken</Text>
							</TouchableOpacity>
							<TouchableOpacity
								activeOpacity={0.85}
								onPress={() => {
									const targetOrder = projectStatusPrompt?.order;
									setProjectStatusPrompt(null);
									if (targetOrder) void handleBookCafcaOrder(targetOrder, true);
								}}
								style={[styles.footerBtn, { flex: 1, backgroundColor: theme.accent }]}
							>
								<Text style={{ fontSize: 13, fontWeight: '800', color: theme.accentOnPrimary }}>Ja, status updaten</Text>
							</TouchableOpacity>
						</View>
					</View>
				</View>
			</Modal>

			<Modal
				visible={Boolean(projectLabelPrompt)}
				transparent
				animationType="fade"
				onRequestClose={() => {
					if (printingProjectLabel) return;
					const shouldClose = projectLabelPrompt?.closeOrderOnFinish;
					setProjectLabelPrompt(null);
					if (shouldClose) setSelectedCafcaOrder(null);
				}}
			>
				<View style={[styles.backdrop, { justifyContent: 'center', padding: 20 }]}>
					<View style={[styles.sheet, { backgroundColor: theme.card, borderColor: theme.border, borderRadius: 16, padding: 18, gap: 12 }]}>
						<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
							<Text style={{ fontSize: 16, fontWeight: '800', color: theme.text, flex: 1 }}>Projectlabel afdrukken?</Text>
							<TouchableOpacity
								onPress={() => {
									if (printingProjectLabel) return;
									const shouldClose = projectLabelPrompt?.closeOrderOnFinish;
									setProjectLabelPrompt(null);
									if (shouldClose) setSelectedCafcaOrder(null);
								}}
								style={{ padding: 4 }}
							>
								<X size={18} color={theme.textMuted} />
							</TouchableOpacity>
						</View>
						<Text style={{ fontSize: 13, lineHeight: 19, color: theme.textMuted }}>Wil je een label van dit project afdrukken op de IP-labelprinter?</Text>
						{projectLabelPrompt && (
							<View style={{ borderRadius: 10, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.recessed, padding: 12, gap: 8 }}>
								<View style={{ gap: 2 }}>
									<Text style={{ fontSize: 14, fontWeight: '800', color: theme.text }}>{projectLabelPrompt.projectId}</Text>
									{projectLabelPrompt.projectName ? <Text style={{ fontSize: 12, color: theme.textMuted }}>{projectLabelPrompt.projectName}</Text> : null}
								</View>
								<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
									<Text style={{ fontSize: 12, fontWeight: '700', color: theme.textMuted }}>Aantal labels</Text>
									<View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
										<TouchableOpacity
											activeOpacity={0.8}
											disabled={printingProjectLabel}
											onPress={() => setProjectLabelPrompt((prev) => (prev ? { ...prev, copies: Math.max(1, prev.copies - 1) } : prev))}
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
										<Text style={{ minWidth: 24, textAlign: 'center', fontSize: 14, fontWeight: '800', color: theme.text }}>{projectLabelPrompt.copies}</Text>
										<TouchableOpacity
											activeOpacity={0.8}
											disabled={printingProjectLabel}
											onPress={() => setProjectLabelPrompt((prev) => (prev ? { ...prev, copies: Math.min(20, prev.copies + 1) } : prev))}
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
							</View>
						)}
						<View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
							<TouchableOpacity
								activeOpacity={0.85}
								disabled={printingProjectLabel}
								onPress={() => {
									const shouldClose = projectLabelPrompt?.closeOrderOnFinish;
									setProjectLabelPrompt(null);
									if (shouldClose) setSelectedCafcaOrder(null);
								}}
								style={[styles.footerBtn, { flex: 1, backgroundColor: theme.recessed, borderWidth: 1, borderColor: theme.border }]}
							>
								<Text style={{ fontSize: 13, fontWeight: '700', color: theme.text }}>Overslaan</Text>
							</TouchableOpacity>
							<TouchableOpacity
								activeOpacity={0.85}
								disabled={printingProjectLabel}
								onPress={async () => {
									if (!projectLabelPrompt || printingProjectLabel) return;
									setPrintingProjectLabel(true);
									try {
										const pRes = await printCafcaProjectLabel({ projectId: projectLabelPrompt.projectId, copies: projectLabelPrompt.copies }, metadata.domain);
										if (pRes?.success) {
											void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
											setStatusMsg(`Projectlabel ${projectLabelPrompt.projectId} (${projectLabelPrompt.copies}x) verzonden naar ${pRes.printerIp || 'labelprinter'}.`);
											const shouldClose = projectLabelPrompt.closeOrderOnFinish;
											setProjectLabelPrompt(null);
											if (shouldClose) setSelectedCafcaOrder(null);
										} else {
											setModalError(pRes?.error || 'Projectlabel afdrukken mislukt.');
										}
									} catch (err: any) {
										setModalError(err?.message || 'Projectlabel afdrukken mislukt.');
									} finally {
										setPrintingProjectLabel(false);
									}
								}}
								style={[styles.footerBtn, { flex: 1, backgroundColor: theme.accent, opacity: printingProjectLabel ? 0.6 : 1 }]}
							>
								<Text style={{ fontSize: 13, fontWeight: '800', color: theme.accentOnPrimary }}>{printingProjectLabel ? 'Afdrukken...' : 'Label afdrukken'}</Text>
							</TouchableOpacity>
						</View>
					</View>
				</View>
			</Modal>

			<Modal visible={Boolean(overridePickerOrderId)} transparent animationType="slide" onRequestClose={() => setOverridePickerOrderId(null)}>
				<View style={styles.backdrop}>
					<View style={[styles.sheet, { backgroundColor: theme.card, borderColor: theme.border, maxHeight: '82%' }]}>
						<View style={[styles.sheetHeader, { borderBottomColor: theme.border }]}>
							<Text style={[styles.sheetTitle, { color: theme.text }]}>Overrule dossier / project</Text>
							<TouchableOpacity
								activeOpacity={0.8}
								onPress={() => setOverridePickerOrderId(null)}
								style={[styles.closeBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}
							>
								<X size={16} color={theme.text} strokeWidth={2.2} />
							</TouchableOpacity>
						</View>
						<View style={{ padding: 14, gap: 10, flex: 1 }}>
							<View style={[styles.lookupBar, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
								<Search size={15} color={theme.textMuted} />
								<TextInput
									value={overrideSearch}
									onChangeText={setOverrideSearch}
									placeholder="Zoek dossier of project..."
									placeholderTextColor={theme.textMuted}
									style={[styles.scanInput, { color: theme.text, fontSize: 13 }]}
								/>
								{Boolean(overrideSearch) && (
									<TouchableOpacity activeOpacity={0.7} onPress={() => setOverrideSearch('')}>
										<X size={14} color={theme.textMuted} />
									</TouchableOpacity>
								)}
							</View>
							<ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 6, paddingBottom: 16 }}>
								{(() => {
									const q = overrideSearch.trim().toLowerCase();
									const list = q
										? dossiers
												.map((d, idx) => ({
													d,
													idx,
													score: computeFuzzySearchScore(q, `${d.dossierCode} ${d.name} ${d.clientName || ''}`),
												}))
												.filter((e) => e.score > 0)
												.sort((a, b) => b.score - a.score || a.idx - b.idx)
												.slice(0, 30)
												.map((e) => e.d)
										: dossiers.slice(0, 30);
									return list.map((d) => {
										const isExpanded = overrideSelectedDossierId === d.id;
										const projects = (d.projects || []).filter((p) => String(p.projectCode || p.id || '').trim());
										return (
											<View
												key={d.id}
												style={{
													borderRadius: 10,
													borderWidth: 1,
													borderColor: isExpanded ? theme.accentBorder : theme.border,
													backgroundColor: theme.recessed,
													overflow: 'hidden',
												}}
											>
												<TouchableOpacity
													activeOpacity={0.8}
													onPress={() => setOverrideSelectedDossierId(isExpanded ? '' : d.id)}
													style={{ padding: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
												>
													<View style={{ flex: 1, gap: 2 }}>
														<Text style={{ fontSize: 12, fontWeight: '800', color: theme.text }} numberOfLines={1}>
															{d.dossierCode} · {d.name}
														</Text>
														{d.clientName ? (
															<Text style={{ fontSize: 11, color: theme.textMuted }} numberOfLines={1}>
																{d.clientName}
															</Text>
														) : null}
													</View>
													{isExpanded ? <ChevronUp size={15} color={theme.textMuted} /> : <ChevronDown size={15} color={theme.textMuted} />}
												</TouchableOpacity>
												{isExpanded && (
													<View style={{ borderTopWidth: 1, borderTopColor: theme.border, padding: 6, gap: 4, backgroundColor: theme.card }}>
														{projects.length === 0 ? (
															<Text style={{ fontSize: 11, color: theme.textMuted, padding: 6 }}>Geen projecten gevonden in dit dossier.</Text>
														) : (
															projects.map((p) => {
																const pCode = String(p.projectCode || p.id || '').trim();
																return (
																	<TouchableOpacity
																		key={p.id || pCode}
																		activeOpacity={0.8}
																		onPress={() => {
																			const targetOrderId = overridePickerOrderId;
																			if (!targetOrderId) return;
																			setCafcaOrderOverride((prev) => ({
																				...prev,
																				[targetOrderId]: {
																					dossierCode: d.dossierCode,
																					dossierName: d.name,
																					projectId: pCode,
																					projectName: p.name,
																				},
																			}));
																			setOverridePickerOrderId(null);
																			void fetchCafcaOrderDetail(targetOrderId, pCode, metadata.domain)
																				.then((detail) => {
																					setProjectCompletionByOrderId((prev) => ({ ...prev, [targetOrderId]: detail.projectCompletionInfo ?? null }));
																				})
																				.catch(() => {});
																		}}
																		style={{ paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, backgroundColor: theme.recessed }}
																	>
																		<Text style={{ fontSize: 12, fontWeight: '700', color: theme.text }} numberOfLines={1}>
																			{pCode} · {p.name || p.subdossierLabel}
																		</Text>
																	</TouchableOpacity>
																);
															})
														)}
													</View>
												)}
											</View>
										);
									});
								})()}
							</ScrollView>
						</View>
					</View>
				</View>
			</Modal>

			<Modal visible={Boolean(deactivateOrderPrompt)} transparent animationType="fade" onRequestClose={() => !deactivatingOrder && setDeactivateOrderPrompt(null)}>
				<View style={[styles.backdrop, { justifyContent: 'center', padding: 20 }]}>
					<View style={[styles.sheet, { backgroundColor: theme.card, borderColor: theme.border, borderRadius: 16, padding: 18, gap: 12 }]}>
						<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
							<Text style={{ fontSize: 16, fontWeight: '800', color: theme.text, flex: 1 }}>Bestelbon onactief maken?</Text>
							<TouchableOpacity onPress={() => !deactivatingOrder && setDeactivateOrderPrompt(null)} style={{ padding: 4 }}>
								<X size={18} color={theme.textMuted} />
							</TouchableOpacity>
						</View>
						<Text style={{ fontSize: 13, lineHeight: 19, color: theme.textMuted }}>
							{deactivateOrderPrompt ? `Bestelbon ${deactivateOrderPrompt.id} wordt op onactief gezet in Cafca. Geef een reden op voor in de memo:` : ''}
						</Text>
						<TextInput
							value={deactivateReason}
							onChangeText={setDeactivateReason}
							placeholder="Reden (bv. dubbel besteld, geannuleerd...)"
							placeholderTextColor={theme.textMuted}
							multiline
							style={[
								styles.input,
								{
									backgroundColor: theme.recessed,
									borderColor: theme.border,
									color: theme.text,
									minHeight: 72,
									textAlignVertical: 'top',
									paddingTop: 10,
								},
							]}
						/>
						<View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
							<TouchableOpacity
								activeOpacity={0.85}
								disabled={deactivatingOrder}
								onPress={() => setDeactivateOrderPrompt(null)}
								style={[styles.footerBtn, { flex: 1, backgroundColor: theme.recessed, borderWidth: 1, borderColor: theme.border }]}
							>
								<Text style={{ fontSize: 13, fontWeight: '700', color: theme.text }}>Annuleren</Text>
							</TouchableOpacity>
							<TouchableOpacity
								activeOpacity={0.85}
								disabled={deactivatingOrder || !deactivateReason.trim()}
								onPress={async () => {
									if (!deactivateOrderPrompt || deactivatingOrder || !deactivateReason.trim()) return;
									setDeactivatingOrder(true);
									try {
										const targetId = deactivateOrderPrompt.id;
										const dRes = await deactivateCafcaOrder(
											{
												orderId: targetId,
												userName: metadata.activeUserName || undefined,
												reason: deactivateReason.trim(),
											},
											metadata.domain
										);
										if (dRes?.success) {
											void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
											recentlyBookedOrderIdsRef.current.set(targetId, Date.now());
											cafcaSearchCacheRef.current.clear();
											setCafcaOrders((prev) => prev.filter((o) => o.id !== targetId));
											setCafcaSearchOrders((prev) => prev.filter((o) => o.id !== targetId));
											setDeactivateOrderPrompt(null);
											setSelectedCafcaOrder(null);
											setStatusMsg(`${targetId} op onactief gezet in Cafca.`);
											await loadStock();
										} else {
											setModalError(dRes?.error || 'Kon bestelbon niet op onactief zetten.');
										}
									} catch (err: any) {
										setModalError(err?.message || 'Kon bestelbon niet op onactief zetten.');
									} finally {
										setDeactivatingOrder(false);
									}
								}}
								style={[styles.footerBtn, { flex: 1, backgroundColor: theme.accentRed, opacity: deactivatingOrder || !deactivateReason.trim() ? 0.5 : 1 }]}
							>
								<Text style={{ fontSize: 13, fontWeight: '800', color: '#ffffff' }}>{deactivatingOrder ? 'Bezig...' : 'Op onactief zetten'}</Text>
							</TouchableOpacity>
						</View>
					</View>
				</View>
			</Modal>
		</View>
	);
}

const styles = StyleSheet.create({
	container: { flex: 1 },
	topHeader: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10, borderBottomWidth: 1 },
	headerTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
	userAvatarBtn: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
	userAvatarText: { fontSize: 12, fontWeight: '800', letterSpacing: 0.4 },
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
		height: 38,
		flex: 1,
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
