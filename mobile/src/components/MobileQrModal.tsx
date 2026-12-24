/** @format */

import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Linking, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Path, Svg } from 'react-native-svg';
import {
	approveMobileQrChallenge,
	consumeOrPollMobileQrChallenge,
	createMobileQrChallenge,
	fetchUserAppearance,
	listPendingMobileQrDevices,
	lookupMobileQrChallenge,
	type MobileQrChallengeInfo,
	type MobileQrCreatedChallenge,
	parseQrScanPayload,
	type StudioUser,
} from '../api';
import { Camera, Check, ChevronLeft, Copy, KeyRound, Laptop, QrCode, RefreshCw, ShieldCheck, Smartphone } from '../icons';
import { isLocalHostOrIp, type MobileMetadata, resolveMobileTargetUrl, saveMobileMetadata, syncSavedAccountProfile } from '../metadata';
import { generateQrMatrix } from '../qrMatrix';
import { type MobileThemePalette } from '../theme';

export interface MobileQrModalProps {
	visible: boolean;
	isLoggedIn: boolean;
	metadata: MobileMetadata;
	theme: MobileThemePalette;
	initialTab?: 'scan' | 'show';
	initialPayload?: string | null;
	onClose: () => void;
	onSignedIn: (nextMetadata: MobileMetadata) => void;
}

function formatPairCode(code = ''): string {
	const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
	if (clean.length === 6) {
		return `${clean.slice(0, 3)}-${clean.slice(3)}`;
	}
	return clean || '------';
}

function QrMatrixSvg({ value, size = 184 }: { value: string; size?: number }) {
	const { matrixSize, pathData } = useMemo(() => {
		const matrix = generateQrMatrix(value);
		const n = matrix.length;
		const cmds: string[] = [];
		for (let r = 0; r < n; r++) {
			for (let c = 0; c < n; c++) {
				if (matrix[r][c]) {
					cmds.push(`M${c} ${r}h1v1H${c}z`);
				}
			}
		}
		return { matrixSize: n, pathData: cmds.join('') };
	}, [value]);

	return (
		<View style={styles.qrWhiteFrame}>
			<Svg width={size} height={size} viewBox={`0 0 ${matrixSize} ${matrixSize}`}>
				<Path d={pathData} fill="#090b09" />
			</Svg>
		</View>
	);
}

export function MobileQrModal({ visible, isLoggedIn, metadata, theme, initialTab = 'scan', initialPayload, onClose, onSignedIn }: MobileQrModalProps) {
	const [cameraPermission, requestCameraPermission] = useCameraPermissions();
	const [activeTab, setActiveTab] = useState<'scan' | 'show'>(initialTab);
	const [codeInput, setCodeInput] = useState('');
	const [busy, setBusy] = useState(false);
	const [errorMsg, setErrorMsg] = useState<string | null>(null);
	const [successMsg, setSuccessMsg] = useState<string | null>(null);

	// Approval confirmation state (when logged-in mobile scans a web/desktop login QR or 6-char request code)
	const [pendingApproval, setPendingApproval] = useState<MobileQrChallengeInfo | null>(null);
	// Share-switch confirmation state (when logged-in mobile scans a share QR from another account)
	const [pendingShareSwitch, setPendingShareSwitch] = useState<MobileQrChallengeInfo | null>(null);

	// Live detected waiting devices on the network / cloud (for 1-tap approval without camera)
	const [waitingDevices, setWaitingDevices] = useState<Array<{ token: string; pairCode: string; deviceInfo: string; expiresAt: number; resolvedApiBase: string }>>([]);

	// Outgoing QR challenge state ("Toon QR-code" when logged out, or "Deel sessie" when logged in)
	const [shownChallenge, setShownChallenge] = useState<MobileQrCreatedChallenge | null>(null);
	const [shownStatus, setShownStatus] = useState<'idle' | 'loading' | 'ready' | 'expired' | 'approved'>('idle');
	const [copiedCode, setCopiedCode] = useState(false);

	const scanLockRef = useRef(false);
	const handledInitialRef = useRef<string | null>(null);

	const completeNativeSignIn = useCallback(
		async (user: StudioUser, domainHint?: string) => {
			const nextId = String(user.id || user.userId || user.email || '').trim();
			const nextEmail = String(user.email || '')
				.trim()
				.toLowerCase();
			const nextName = String(user.name || nextEmail.split('@')[0] || 'Crea-Accent').trim();
			const isAdmin = user.roleId === 'admin' || (Array.isArray(user.roles) && user.roles.includes('admin'));
			const nextRole = isAdmin ? 'Administrator' : 'Team Member';

			const effectiveDomain = domainHint && isLocalHostOrIp(domainHint) ? domainHint : metadata.domain;
			const remoteApp = await fetchUserAppearance(nextEmail || nextId, effectiveDomain).catch(() => null);

			const patch: Partial<MobileMetadata> = {
				activeUserId: nextId,
				activeUserName: nextName,
				activeUserEmail: nextEmail,
				activeUserRole: nextRole,
				...(domainHint && isLocalHostOrIp(domainHint) ? { domain: domainHint, lanHost: domainHint, connectionMode: 'lan' } : {}),
				...(remoteApp?.accent && /^#[0-9a-f]{6}$/i.test(remoteApp.accent) ? { accentColor: remoteApp.accent } : {}),
			};

			const saved = await saveMobileMetadata(patch);
			await syncSavedAccountProfile({
				id: nextId,
				name: nextName,
				email: nextEmail,
				avatar: user.icon,
				role: nextRole,
			}).catch(() => {});

			void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
			onSignedIn(saved);
			onClose();
		},
		[metadata.domain, onClose, onSignedIn]
	);

	const redeemShareChallenge = useCallback(
		async (params: { token?: string; code?: string; apiBase?: string; domainHint?: string }) => {
			setBusy(true);
			setErrorMsg(null);
			try {
				const consumed = await consumeOrPollMobileQrChallenge({
					token: params.token,
					code: params.code,
					consume: true,
					apiBase: params.apiBase,
					domain: params.domainHint || metadata.domain,
				});
				if (consumed.status === 'approved' && consumed.user) {
					await completeNativeSignIn(consumed.user, params.domainHint);
					return;
				}
				setErrorMsg('Deze QR-code is nog niet goedgekeurd of bevat geen sessie.');
				scanLockRef.current = false;
			} catch (err: any) {
				setErrorMsg(err?.message || 'Inloggen met QR-code mislukt.');
				scanLockRef.current = false;
			} finally {
				setBusy(false);
			}
		},
		[completeNativeSignIn, metadata.domain]
	);

	const handleProcessPayload = useCallback(
		async (rawPayload: string) => {
			const parsed = parseQrScanPayload(rawPayload);
			if (!parsed || (!parsed.code && !parsed.token)) {
				setErrorMsg('Ongeldige QR-code. Scan een Crea-Accent Studio QR-code of gebruik de 6-teken koppelcode.');
				scanLockRef.current = false;
				return;
			}

			void Haptics.selectionAsync().catch(() => {});
			setBusy(true);
			setErrorMsg(null);
			setSuccessMsg(null);

			try {
				const info = await lookupMobileQrChallenge({
					code: parsed.code,
					token: parsed.token,
					apiBaseHint: parsed.apiBaseHint,
					domain: parsed.domainHint || metadata.domain,
				});

				if (isLoggedIn) {
					if (info.mode === 'share' && info.status === 'approved') {
						setPendingShareSwitch(info);
						return;
					}
					if (info.status === 'approved') {
						setErrorMsg('Dit aanmeldscherm is al goedgekeurd.');
						scanLockRef.current = false;
						return;
					}
					setPendingApproval(info);
					return;
				}

				// Not logged in on mobile:
				if (info.mode === 'share' && info.status === 'approved') {
					await redeemShareChallenge({
						token: info.token,
						code: info.pairCode,
						apiBase: info.resolvedApiBase,
						domainHint: parsed.domainHint,
					});
					return;
				}

				setErrorMsg(
					`Dit is het wachtende aanmeldscherm van "${info.deviceInfo}". Meld eerst aan op je telefoon om dat scherm goed te keuren, of open "Toon QR-code" om deze telefoon te koppelen.`
				);
				scanLockRef.current = false;
			} catch (err: any) {
				setErrorMsg(err?.message || 'QR-code niet gevonden of verlopen.');
				scanLockRef.current = false;
			} finally {
				setBusy(false);
			}
		},
		[isLoggedIn, metadata.domain, redeemShareChallenge]
	);

	// Reset modal state on open/close
	useEffect(() => {
		if (!visible) {
			scanLockRef.current = false;
			handledInitialRef.current = null;
			return;
		}
		setActiveTab(initialTab);
		setCodeInput('');
		setErrorMsg(null);
		setSuccessMsg(null);
		setPendingApproval(null);
		setPendingShareSwitch(null);
		setCopiedCode(false);
		scanLockRef.current = false;

		if (initialTab === 'scan' && !cameraPermission?.granted) {
			void requestCameraPermission();
		}
	}, [visible, initialTab]);

	// Process incoming deep-link or preloaded QR payload immediately when opened
	useEffect(() => {
		if (!visible || !initialPayload) return;
		if (handledInitialRef.current === initialPayload) return;
		handledInitialRef.current = initialPayload;
		scanLockRef.current = true;
		setActiveTab('scan');
		void handleProcessPayload(initialPayload);
	}, [visible, initialPayload, handleProcessPayload]);

	// Poll waiting devices on LAN/Cloud while logged-in user is on Scan tab
	useEffect(() => {
		if (!visible || !isLoggedIn || activeTab !== 'scan') {
			setWaitingDevices([]);
			return;
		}
		let cancelled = false;
		const loadWaiting = async () => {
			const list = await listPendingMobileQrDevices(metadata.domain);
			if (!cancelled) setWaitingDevices(list);
		};
		void loadWaiting();
		const interval = setInterval(() => {
			void loadWaiting();
		}, 4000);
		return () => {
			cancelled = true;
			clearInterval(interval);
		};
	}, [visible, isLoggedIn, activeTab, metadata.domain]);

	const generateOutgoingQr = useCallback(async () => {
		setShownStatus('loading');
		setErrorMsg(null);
		try {
			const osName = Platform.OS === 'ios' ? 'iOS' : 'Android';
			const created = await createMobileQrChallenge({
				mode: isLoggedIn ? 'share' : 'request',
				deviceInfo: `Crea-Accent Mobile (${osName})`,
				domain: metadata.domain,
			});
			setShownChallenge(created);
			setShownStatus('ready');
		} catch (err: any) {
			setShownStatus('expired');
			setErrorMsg(err?.message || 'Kon geen QR-code aanmaken.');
		}
	}, [isLoggedIn, metadata.domain]);

	useEffect(() => {
		if (!visible || activeTab !== 'show') return;
		void generateOutgoingQr();
	}, [visible, activeTab, generateOutgoingQr]);

	// Poll when showing a login request QR on mobile (!isLoggedIn && activeTab === 'show')
	useEffect(() => {
		if (!visible || activeTab !== 'show' || shownStatus !== 'ready' || !shownChallenge) return;

		if (shownChallenge.mode === 'share') {
			const expTimer = setTimeout(
				() => {
					setShownStatus('expired');
				},
				Math.max(1000, shownChallenge.expiresAt - Date.now())
			);
			return () => clearTimeout(expTimer);
		}

		let cancelled = false;
		const interval = setInterval(async () => {
			if (Date.now() > shownChallenge.expiresAt) {
				if (!cancelled) setShownStatus('expired');
				clearInterval(interval);
				return;
			}
			const polled = await consumeOrPollMobileQrChallenge({
				token: shownChallenge.token,
				poll: true,
				apiBase: shownChallenge.resolvedApiBase,
				domain: metadata.domain,
			});
			if (cancelled) return;
			if (polled.status === 'expired') {
				setShownStatus('expired');
				clearInterval(interval);
				return;
			}
			if (polled.status === 'approved' && polled.user) {
				setShownStatus('approved');
				clearInterval(interval);
				await completeNativeSignIn(polled.user);
			}
		}, 2000);

		return () => {
			cancelled = true;
			clearInterval(interval);
		};
	}, [visible, activeTab, shownStatus, shownChallenge, metadata.domain, completeNativeSignIn]);

	const handleConfirmApprove = async () => {
		if (!pendingApproval) return;
		setBusy(true);
		setErrorMsg(null);
		try {
			const res = await approveMobileQrChallenge({
				token: pendingApproval.token,
				code: pendingApproval.pairCode,
				username: metadata.activeUserName || metadata.activeUserEmail,
				apiBase: pendingApproval.resolvedApiBase,
				domain: metadata.domain,
			});
			const approvedLabel = res.deviceInfo || pendingApproval.deviceInfo;
			setPendingApproval(null);
			setCodeInput('');
			setSuccessMsg(`Aangemeld op ${approvedLabel}!`);
			void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
			setTimeout(() => {
				onClose();
			}, 1100);
		} catch (err: any) {
			setErrorMsg(err?.message || 'Goedkeuren mislukt.');
		} finally {
			setBusy(false);
		}
	};

	const handleManualCodeSubmit = () => {
		const clean = codeInput
			.trim()
			.toUpperCase()
			.replace(/[^A-Z0-9]/g, '');
		if (clean.length !== 6) {
			setErrorMsg('Voer een geldige 6-teken koppelcode in (bv. PQQ-9G2).');
			return;
		}
		scanLockRef.current = true;
		void handleProcessPayload(clean);
	};

	const outgoingQrUrl = useMemo(() => {
		if (!shownChallenge?.pairCode) return '';
		const path = shownChallenge.mode === 'share' ? `/login/qr?code=${shownChallenge.pairCode}` : `/login/approve?code=${shownChallenge.pairCode}`;
		return resolveMobileTargetUrl(`https://account.crea-accent.app${path}`, metadata.domain);
	}, [shownChallenge, metadata.domain]);

	const handleCopyShownCode = async () => {
		if (!shownChallenge?.pairCode) return;
		await Clipboard.setStringAsync(formatPairCode(shownChallenge.pairCode)).catch(() => {});
		setCopiedCode(true);
		void Haptics.selectionAsync().catch(() => {});
		setTimeout(() => setCopiedCode(false), 1800);
	};

	const scannerActive = visible && activeTab === 'scan' && !pendingApproval && !pendingShareSwitch && !successMsg && Boolean(cameraPermission?.granted);
	const showCameraHeaderViewport = visible && activeTab === 'scan' && !pendingApproval && !pendingShareSwitch && !successMsg;

	useEffect(() => {
		if (!visible) return;
		const sub = BackHandler.addEventListener('hardwareBackPress', () => {
			onClose();
			return true;
		});
		return () => sub.remove();
	}, [visible, onClose]);

	if (!visible) return null;

	return (
		<View style={[styles.container, { backgroundColor: theme.background }]}>
			{/* Top Header (identical flex hierarchy to StockScreen) */}
			<View style={[styles.headerRow, { backgroundColor: theme.foreground, borderBottomColor: theme.border }]}>
				<View style={styles.headerTitleWrap}>
					<TouchableOpacity activeOpacity={0.8} onPress={onClose} style={[styles.closeBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
						<ChevronLeft size={18} color={theme.text} strokeWidth={2.3} />
					</TouchableOpacity>
					<QrCode size={17} color={theme.accent} strokeWidth={2.3} />
					<Text style={[styles.headerTitle, { color: theme.text }]} numberOfLines={1}>
						{isLoggedIn ? 'QR & Toestelkoppeling' : 'Inloggen met QR'}
					</Text>
				</View>
			</View>

			{/* Segmented Tabs */}
			<View style={[styles.tabBarWrap, { backgroundColor: theme.foreground, borderBottomColor: theme.border }]}>
				<View style={[styles.segmentedBar, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
					<TouchableOpacity
						activeOpacity={0.85}
						onPress={() => {
							void Haptics.selectionAsync().catch(() => {});
							setErrorMsg(null);
							setSuccessMsg(null);
							setPendingApproval(null);
							setPendingShareSwitch(null);
							scanLockRef.current = false;
							setActiveTab('scan');
							if (!cameraPermission?.granted) {
								void requestCameraPermission();
							}
						}}
						style={[styles.segTab, activeTab === 'scan' && { backgroundColor: theme.accent }]}
					>
						<Camera size={13} color={activeTab === 'scan' ? theme.accentOnPrimary : theme.textMuted} strokeWidth={2.3} />
						<Text style={[styles.segTabText, { color: activeTab === 'scan' ? theme.accentOnPrimary : theme.text }]}>{isLoggedIn ? 'Scan / Goedkeuren' : 'Scan / Koppelcode'}</Text>
					</TouchableOpacity>

					<TouchableOpacity
						activeOpacity={0.85}
						onPress={() => {
							void Haptics.selectionAsync().catch(() => {});
							setErrorMsg(null);
							setSuccessMsg(null);
							setActiveTab('show');
						}}
						style={[styles.segTab, activeTab === 'show' && { backgroundColor: theme.accent }]}
					>
						<QrCode size={13} color={activeTab === 'show' ? theme.accentOnPrimary : theme.textMuted} strokeWidth={2.3} />
						<Text style={[styles.segTabText, { color: activeTab === 'show' ? theme.accentOnPrimary : theme.text }]}>{isLoggedIn ? 'Deel sessie' : 'Toon QR-code'}</Text>
					</TouchableOpacity>
				</View>
			</View>

			{/* Pinned In-Flow CameraView (exact same structure as StockScreen inlineScannerWrap/inlineScannerBox) */}
			{showCameraHeaderViewport && (
				<View style={[styles.inlineScannerWrap, { borderBottomColor: theme.border }]}>
					{cameraPermission?.granted ? (
						<View style={styles.inlineScannerBox}>
							<CameraView
								style={{ flex: 1 }}
								facing="back"
								active={scannerActive}
								barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
								onBarcodeScanned={(res) => {
									if (scanLockRef.current || !res?.data) return;
									scanLockRef.current = true;
									void handleProcessPayload(res.data);
								}}
							/>
							<View pointerEvents="none" style={styles.aimOverlay}>
								<View style={styles.aimBox}>
									<View style={[styles.cornerTL, { borderColor: theme.accent }]} />
									<View style={[styles.cornerTR, { borderColor: theme.accent }]} />
									<View style={[styles.cornerBL, { borderColor: theme.accent }]} />
									<View style={[styles.cornerBR, { borderColor: theme.accent }]} />
								</View>
							</View>
							{busy && (
								<View style={styles.cameraBusyOverlay}>
									<ActivityIndicator size="small" color={theme.accent} />
								</View>
							)}
						</View>
					) : (
						<View style={styles.permissionBox}>
							<Camera size={24} color={theme.accent} strokeWidth={2.1} />
							<Text style={styles.permissionTitle}>Cameratoegang vereist voor QR-scanner</Text>
							<TouchableOpacity
								activeOpacity={0.85}
								onPress={() => {
									if (cameraPermission && !cameraPermission.canAskAgain) {
										void (Linking as any).openSettings?.();
									} else {
										void requestCameraPermission();
									}
								}}
								style={[styles.primaryBtn, { backgroundColor: theme.accent, paddingHorizontal: 16 }]}
							>
								<Text style={[styles.primaryBtnText, { color: theme.accentOnPrimary }]}>
									{cameraPermission && !cameraPermission.canAskAgain ? 'Open instellingen' : 'Camera toestaan'}
								</Text>
							</TouchableOpacity>
						</View>
					)}
				</View>
			)}

			<ScrollView style={{ flex: 1 }} contentContainerStyle={styles.bodyContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
				{errorMsg && (
					<View style={[styles.banner, { backgroundColor: 'rgba(239, 68, 68, 0.12)', borderColor: theme.accentRed }]}>
						<Text style={[styles.bannerText, { color: theme.accentRed }]}>{errorMsg}</Text>
					</View>
				)}

				{successMsg && (
					<View style={[styles.confirmCard, { backgroundColor: theme.card, borderColor: theme.accentGreen }]}>
						<View style={[styles.deviceIconCircle, { backgroundColor: 'rgba(74, 222, 128, 0.14)', borderColor: theme.accentGreen }]}>
							<Check size={24} color={theme.accentGreen} strokeWidth={2.6} />
						</View>
						<Text style={[styles.confirmTitle, { color: theme.text }]}>Aanmelding goedgekeurd</Text>
						<Text style={[styles.confirmSub, { color: theme.accentGreen }]}>{successMsg}</Text>
					</View>
				)}

				{activeTab === 'scan' && !successMsg && (
					<>
						{pendingApproval ? (
							/* Discord-style Device Approval Confirmation Screen */
							<View style={[styles.confirmCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
								<View style={[styles.deviceIconCircle, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}>
									{pendingApproval.deviceInfo.toLowerCase().includes('mobile') ? (
										<Smartphone size={24} color={theme.accent} strokeWidth={2.2} />
									) : (
										<Laptop size={24} color={theme.accent} strokeWidth={2.2} />
									)}
								</View>

								<Text style={[styles.confirmTitle, { color: theme.text }]}>Aanmelden op nieuw toestel?</Text>
								<Text style={[styles.confirmSub, { color: theme.textMuted }]}>Je staat op het punt om met je account in te loggen op onderstaand toestel.</Text>

								<View style={[styles.metaBox, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
									<View style={styles.metaRow}>
										<Text style={[styles.metaLabel, { color: theme.textMuted }]}>TOESTEL</Text>
										<Text style={[styles.metaValue, { color: theme.text }]} numberOfLines={1}>
											{pendingApproval.deviceInfo}
										</Text>
									</View>
									<View style={[styles.metaDivider, { backgroundColor: theme.border }]} />
									<View style={styles.metaRow}>
										<Text style={[styles.metaLabel, { color: theme.textMuted }]}>CODE</Text>
										<Text style={[styles.metaCodeValue, { color: theme.accent }]}>{formatPairCode(pendingApproval.pairCode)}</Text>
									</View>
									<View style={[styles.metaDivider, { backgroundColor: theme.border }]} />
									<View style={styles.metaRow}>
										<Text style={[styles.metaLabel, { color: theme.textMuted }]}>ACCOUNT</Text>
										<Text style={[styles.metaValue, { color: theme.text }]} numberOfLines={1}>
											{metadata.activeUserName || metadata.activeUserEmail}
										</Text>
									</View>
								</View>

								<View style={styles.securityHintRow}>
									<ShieldCheck size={14} color={theme.textMuted} strokeWidth={2.1} />
									<Text style={[styles.securityHintText, { color: theme.textMuted }]}>Keur dit alleen goed als jij deze QR-code zelf hebt geopend.</Text>
								</View>

								<View style={styles.confirmBtnRow}>
									<TouchableOpacity
										activeOpacity={0.8}
										disabled={busy}
										onPress={() => {
											setPendingApproval(null);
											setErrorMsg(null);
											scanLockRef.current = false;
										}}
										style={[styles.secondaryBtn, { backgroundColor: theme.recessed, borderColor: theme.border, flex: 1 }]}
									>
										<Text style={[styles.secondaryBtnText, { color: theme.text }]}>Annuleren</Text>
									</TouchableOpacity>
									<TouchableOpacity
										activeOpacity={0.85}
										disabled={busy}
										onPress={() => void handleConfirmApprove()}
										style={[styles.primaryBtn, { backgroundColor: theme.accent, flex: 1.35 }]}
									>
										{busy ? (
											<ActivityIndicator size="small" color={theme.accentOnPrimary} />
										) : (
											<Text style={[styles.primaryBtnText, { color: theme.accentOnPrimary }]}>Aanmelding goedkeuren</Text>
										)}
									</TouchableOpacity>
								</View>
							</View>
						) : pendingShareSwitch ? (
							/* Account switch confirmation when already signed in & scanning a Share QR */
							<View style={[styles.confirmCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
								<View style={[styles.deviceIconCircle, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}>
									<KeyRound size={24} color={theme.accent} strokeWidth={2.2} />
								</View>
								<Text style={[styles.confirmTitle, { color: theme.text }]}>Sessie overnemen op dit toestel?</Text>
								<Text style={[styles.confirmSub, { color: theme.textMuted }]}>
									Deze deel-QR{pendingShareSwitch.approvedBy ? ` van ${pendingShareSwitch.approvedBy}` : ''} meldt deze telefoon aan met dat account.
								</Text>
								<View style={styles.confirmBtnRow}>
									<TouchableOpacity
										activeOpacity={0.8}
										disabled={busy}
										onPress={() => {
											setPendingShareSwitch(null);
											scanLockRef.current = false;
										}}
										style={[styles.secondaryBtn, { backgroundColor: theme.recessed, borderColor: theme.border, flex: 1 }]}
									>
										<Text style={[styles.secondaryBtnText, { color: theme.text }]}>Annuleren</Text>
									</TouchableOpacity>
									<TouchableOpacity
										activeOpacity={0.85}
										disabled={busy}
										onPress={() =>
											void redeemShareChallenge({
												token: pendingShareSwitch.token,
												code: pendingShareSwitch.pairCode,
												apiBase: pendingShareSwitch.resolvedApiBase,
											})
										}
										style={[styles.primaryBtn, { backgroundColor: theme.accent, flex: 1.35 }]}
									>
										{busy ? (
											<ActivityIndicator size="small" color={theme.accentOnPrimary} />
										) : (
											<Text style={[styles.primaryBtnText, { color: theme.accentOnPrimary }]}>Wissel account</Text>
										)}
									</TouchableOpacity>
								</View>
							</View>
						) : (
							/* Manual 6-char Code + Waiting Devices (CameraView is pinned above ScrollView) */
							<>
								<Text style={[styles.scanCaption, { color: theme.textMuted }]}>
									{isLoggedIn
										? 'Richt je camera op de QR-code op het aanmeldscherm van je browser of desktop.'
										: 'Scan een deel-QR vanuit Account → Toestellen op een aangemeld toestel.'}
								</Text>

								{/* Manual 6-character code input */}
								<View style={[styles.manualCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
									<Text style={[styles.sectionOverline, { color: theme.textMuted }]}>OF GEBRUIK 6-TEKEN KOPPELCODE</Text>
									<View style={styles.codeRow}>
										<TextInput
											value={codeInput}
											onChangeText={(txt) => setCodeInput(txt.toUpperCase().slice(0, 7))}
											onSubmitEditing={handleManualCodeSubmit}
											placeholder="PQQ-9G2"
											placeholderTextColor={theme.textMuted}
											autoCapitalize="characters"
											autoCorrect={false}
											returnKeyType="done"
											style={[styles.codeInput, { backgroundColor: theme.recessed, color: theme.text, borderColor: theme.border }]}
										/>
										<TouchableOpacity
											activeOpacity={0.85}
											disabled={busy}
											onPress={handleManualCodeSubmit}
											style={[styles.primaryBtn, { backgroundColor: theme.accent, paddingHorizontal: 16 }]}
										>
											{busy ? (
												<ActivityIndicator size="small" color={theme.accentOnPrimary} />
											) : (
												<Text style={[styles.primaryBtnText, { color: theme.accentOnPrimary }]}>{isLoggedIn ? 'Controleer' : 'Inloggen'}</Text>
											)}
										</TouchableOpacity>
									</View>
								</View>

								{/* Detected waiting devices on LAN / Cloud for 1-tap approval */}
								{isLoggedIn && waitingDevices.length > 0 && (
									<View style={[styles.manualCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
										<Text style={[styles.sectionOverline, { color: theme.textMuted }]}>WACHTENDE SCHERMEN ({waitingDevices.length})</Text>
										<View style={{ gap: 8 }}>
											{waitingDevices.map((dev) => (
												<TouchableOpacity
													key={dev.token}
													activeOpacity={0.82}
													onPress={() => {
														void Haptics.selectionAsync().catch(() => {});
														setPendingApproval({
															status: 'pending',
															mode: 'request',
															token: dev.token,
															pairCode: dev.pairCode,
															deviceInfo: dev.deviceInfo,
															expiresAt: dev.expiresAt,
															resolvedApiBase: dev.resolvedApiBase,
														});
													}}
													style={[styles.waitingDeviceRow, { backgroundColor: theme.recessed, borderColor: theme.border }]}
												>
													<Laptop size={16} color={theme.accent} strokeWidth={2.2} />
													<View style={{ flex: 1 }}>
														<Text style={[styles.waitingDeviceName, { color: theme.text }]} numberOfLines={1}>
															{dev.deviceInfo}
														</Text>
														<Text style={[styles.waitingDeviceCode, { color: theme.accent }]}>{formatPairCode(dev.pairCode)}</Text>
													</View>
													<View style={[styles.waitingApproveBadge, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}>
														<Text style={{ fontSize: 11, fontWeight: '700', color: theme.accent }}>Kies</Text>
													</View>
												</TouchableOpacity>
											))}
										</View>
									</View>
								)}
							</>
						)}
					</>
				)}

				{activeTab === 'show' && (
					<View style={[styles.confirmCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
						<Text style={[styles.confirmTitle, { color: theme.text }]}>{isLoggedIn ? 'Meld een ander toestel aan' : 'Koppel deze telefoon'}</Text>
						<Text style={[styles.confirmSub, { color: theme.textMuted }]}>
							{isLoggedIn
								? 'Scan deze QR-code of gebruik de koppelcode op een ander toestel om direct in te loggen.'
								: 'Keur deze code goed vanuit Account → Toestellen op je computer of scan met een aangemelde telefoon.'}
						</Text>

						{shownStatus === 'loading' || shownStatus === 'idle' ? (
							<View style={styles.qrPlaceholderBox}>
								<ActivityIndicator size="small" color={theme.accent} />
							</View>
						) : shownStatus === 'expired' ? (
							<View style={[styles.qrPlaceholderBox, { borderColor: theme.border, borderWidth: 1, borderRadius: 14 }]}>
								<Text style={{ fontSize: 12, color: theme.textMuted }}>QR-code verlopen</Text>
								<TouchableOpacity
									activeOpacity={0.85}
									onPress={() => void generateOutgoingQr()}
									style={[styles.primaryBtn, { backgroundColor: theme.accent, paddingHorizontal: 14, flexDirection: 'row', gap: 6 }]}
								>
									<RefreshCw size={13} color={theme.accentOnPrimary} strokeWidth={2.3} />
									<Text style={[styles.primaryBtnText, { color: theme.accentOnPrimary }]}>Vernieuwen</Text>
								</TouchableOpacity>
							</View>
						) : shownChallenge ? (
							<>
								<QrMatrixSvg value={outgoingQrUrl} size={184} />
								<TouchableOpacity
									activeOpacity={0.8}
									onPress={() => void handleCopyShownCode()}
									style={[styles.copyCodePill, { backgroundColor: theme.recessed, borderColor: theme.border }]}
								>
									<Text style={[styles.copyCodeText, { color: theme.text }]}>{formatPairCode(shownChallenge.pairCode)}</Text>
									{copiedCode ? <Check size={14} color={theme.accentGreen} strokeWidth={2.5} /> : <Copy size={14} color={theme.textMuted} strokeWidth={2.1} />}
								</TouchableOpacity>
							</>
						) : null}
					</View>
				)}
			</ScrollView>
		</View>
	);
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
	},
	headerRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 16,
		paddingVertical: 12,
		borderBottomWidth: 1,
	},
	headerTitleWrap: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 9,
		flex: 1,
	},
	headerTitle: {
		fontSize: 16,
		fontWeight: '800',
	},
	closeBtn: {
		width: 32,
		height: 32,
		borderRadius: 8,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	tabBarWrap: {
		paddingHorizontal: 16,
		paddingVertical: 10,
		borderBottomWidth: 1,
	},
	segmentedBar: {
		flexDirection: 'row',
		borderRadius: 10,
		borderWidth: 1,
		padding: 3,
		gap: 4,
	},
	segTab: {
		flex: 1,
		height: 34,
		borderRadius: 7,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 6,
	},
	segTabText: {
		fontSize: 12,
		fontWeight: '700',
	},
	bodyContent: {
		paddingHorizontal: 18,
		paddingTop: 14,
		paddingBottom: 32,
		gap: 12,
	},
	banner: {
		borderRadius: 10,
		borderWidth: 1,
		paddingHorizontal: 12,
		paddingVertical: 9,
	},
	bannerText: {
		fontSize: 12,
		fontWeight: '600',
		lineHeight: 17,
	},
	inlineScannerWrap: {
		borderBottomWidth: 1,
		backgroundColor: '#000000',
	},
	inlineScannerBox: {
		height: 236,
		width: '100%',
		backgroundColor: '#000000',
		position: 'relative',
	},
	aimOverlay: {
		position: 'absolute',
		top: 0,
		right: 0,
		bottom: 0,
		left: 0,
		alignItems: 'center',
		justifyContent: 'center',
	},
	aimBox: {
		width: 164,
		height: 164,
		position: 'relative',
	},
	cornerTL: {
		position: 'absolute',
		top: 0,
		left: 0,
		width: 26,
		height: 26,
		borderTopWidth: 3,
		borderLeftWidth: 3,
		borderTopLeftRadius: 10,
	},
	cornerTR: {
		position: 'absolute',
		top: 0,
		right: 0,
		width: 26,
		height: 26,
		borderTopWidth: 3,
		borderRightWidth: 3,
		borderTopRightRadius: 10,
	},
	cornerBL: {
		position: 'absolute',
		bottom: 0,
		left: 0,
		width: 26,
		height: 26,
		borderBottomWidth: 3,
		borderLeftWidth: 3,
		borderBottomLeftRadius: 10,
	},
	cornerBR: {
		position: 'absolute',
		bottom: 0,
		right: 0,
		width: 26,
		height: 26,
		borderBottomWidth: 3,
		borderRightWidth: 3,
		borderBottomRightRadius: 10,
	},
	cameraBusyOverlay: {
		position: 'absolute',
		top: 0,
		right: 0,
		bottom: 0,
		left: 0,
		backgroundColor: 'rgba(0, 0, 0, 0.45)',
		alignItems: 'center',
		justifyContent: 'center',
	},
	permissionBox: {
		height: 190,
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 24,
		gap: 10,
	},
	permissionTitle: {
		color: '#ffffff',
		fontSize: 13,
		fontWeight: '700',
		textAlign: 'center',
	},
	scanCaption: {
		fontSize: 12,
		textAlign: 'center',
		lineHeight: 17,
	},
	manualCard: {
		borderRadius: 12,
		borderWidth: 1,
		padding: 12,
		gap: 8,
	},
	sectionOverline: {
		fontSize: 10,
		fontWeight: '800',
		letterSpacing: 0.8,
	},
	codeRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	codeInput: {
		flex: 1,
		height: 38,
		borderRadius: 9,
		borderWidth: 1,
		paddingHorizontal: 12,
		fontSize: 15,
		fontWeight: '800',
		letterSpacing: 3,
		textAlign: 'center',
	},
	primaryBtn: {
		height: 38,
		borderRadius: 9,
		alignItems: 'center',
		justifyContent: 'center',
	},
	primaryBtnText: {
		fontSize: 13,
		fontWeight: '700',
	},
	secondaryBtn: {
		height: 38,
		borderRadius: 9,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	secondaryBtnText: {
		fontSize: 13,
		fontWeight: '700',
	},
	waitingDeviceRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		paddingHorizontal: 10,
		paddingVertical: 9,
		borderRadius: 9,
		borderWidth: 1,
	},
	waitingDeviceName: {
		fontSize: 13,
		fontWeight: '700',
	},
	waitingDeviceCode: {
		fontSize: 11,
		fontWeight: '800',
		letterSpacing: 1.5,
		marginTop: 1,
	},
	waitingApproveBadge: {
		paddingHorizontal: 10,
		paddingVertical: 4,
		borderRadius: 7,
		borderWidth: 1,
	},
	confirmCard: {
		borderRadius: 14,
		borderWidth: 1,
		padding: 18,
		alignItems: 'center',
		gap: 12,
	},
	deviceIconCircle: {
		width: 52,
		height: 52,
		borderRadius: 26,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	confirmTitle: {
		fontSize: 17,
		fontWeight: '800',
		textAlign: 'center',
	},
	confirmSub: {
		fontSize: 12,
		lineHeight: 17,
		textAlign: 'center',
	},
	metaBox: {
		width: '100%',
		borderRadius: 10,
		borderWidth: 1,
		paddingHorizontal: 12,
		paddingVertical: 8,
		gap: 7,
	},
	metaRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 10,
	},
	metaDivider: {
		height: 1,
		width: '100%',
	},
	metaLabel: {
		fontSize: 10,
		fontWeight: '800',
		letterSpacing: 0.7,
	},
	metaValue: {
		flex: 1,
		fontSize: 13,
		fontWeight: '700',
		textAlign: 'right',
	},
	metaCodeValue: {
		fontSize: 14,
		fontWeight: '800',
		letterSpacing: 2,
	},
	securityHintRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		paddingHorizontal: 4,
	},
	securityHintText: {
		fontSize: 11,
		flex: 1,
	},
	confirmBtnRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
		width: '100%',
		marginTop: 4,
	},
	qrWhiteFrame: {
		backgroundColor: '#ffffff',
		padding: 12,
		borderRadius: 14,
	},
	qrPlaceholderBox: {
		width: 208,
		height: 208,
		alignItems: 'center',
		justifyContent: 'center',
		gap: 10,
	},
	copyCodePill: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
		paddingHorizontal: 14,
		paddingVertical: 8,
		borderRadius: 9,
		borderWidth: 1,
	},
	copyCodeText: {
		fontSize: 15,
		fontWeight: '800',
		letterSpacing: 3,
	},
});
