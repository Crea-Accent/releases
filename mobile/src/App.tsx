/** @format */

import * as Haptics from 'expo-haptics';
import * as Linking from 'expo-linking';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Keyboard, Platform, StyleSheet, Text, TouchableOpacity, useColorScheme, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { fetchUserAppearance, parseQrScanPayload } from './api';
import { getBiometricSupportInfo, verifyMobileBiometrics } from './biometrics';
import { BiometricShieldModal } from './components/BiometricShieldModal';
import { MobileAgentAvatar } from './components/MobileAgentAvatar';
import { MobileDebugOverlay } from './components/MobileDebugOverlay';
import { MobileQrModal } from './components/MobileQrModal';
import { NavigationAppPickerModal } from './components/NavigationAppPickerModal';
import { Briefcase, BookOpen, Calendar, Package } from './icons';
import { DEFAULT_MOBILE_METADATA, loadMobileMetadata, type MobileMetadata, saveMobileMetadata } from './metadata';
import { configureMobileNotifications, scheduleDailyWerkbonReminder } from './notifications';
import { AgendaScreen } from './screens/AgendaScreen';
import { AiScreen } from './screens/AiScreen';
import { DossiersScreen } from './screens/DossiersScreen';
import { GuidelinesScreen } from './screens/GuidelinesScreen';
import { StockScreen } from './screens/StockScreen';
import { getMobileTheme } from './theme';

type DockTabId = 'planning' | 'dossiers' | 'guidelines' | 'stock' | 'ai';

export default function App() {
	const systemColorScheme = useColorScheme();
	const [metadata, setMetadata] = useState<MobileMetadata>(DEFAULT_MOBILE_METADATA);
	const [activeDockTab, setActiveDockTab] = useState<DockTabId>('planning');
	const [mountedTabs, setMountedTabs] = useState<Set<DockTabId>>(() => new Set(['planning']));
	const selectDockTab = useCallback((tab: DockTabId) => {
		setMountedTabs((prev) => {
			if (prev.has(tab)) return prev;
			const next = new Set(prev);
			next.add(tab);
			return next;
		});
		setActiveDockTab(tab);
	}, []);
	const [openAccountSignal, setOpenAccountSignal] = useState(0);
	const [openDossierTarget, setOpenDossierTarget] = useState<{ id?: string; code?: string; nonce: number } | null>(null);
	const [refreshAgendaSignal, setRefreshAgendaSignal] = useState(0);
	const returnTabAfterAccountRef = useRef<DockTabId | null>(null);
	const [shieldLocked, setShieldLocked] = useState<boolean>(false);
	const [biometricLabel, setBiometricLabel] = useState<string>('Face ID / Biometrie');
	const [keyboardVisible, setKeyboardVisible] = useState(false);
	const [qrModalOpen, setQrModalOpen] = useState(false);
	const [qrInitialTab, setQrInitialTab] = useState<'scan' | 'show'>('scan');
	const [qrInitialPayload, setQrInitialPayload] = useState<string | null>(null);

	const handleOpenQrModal = useCallback((opts?: { tab?: 'scan' | 'show'; payload?: string | null }) => {
		setQrInitialTab(opts?.tab || 'scan');
		setQrInitialPayload(opts?.payload || null);
		setQrModalOpen(true);
	}, []);

	useEffect(() => {
		const handleIncomingUrl = (url?: string | null) => {
			if (!url) return;
			const parsedQr = parseQrScanPayload(url);
			if (parsedQr && (parsedQr.code || parsedQr.token)) {
				handleOpenQrModal({ tab: 'scan', payload: url });
			}
		};

		void Linking.getInitialURL()
			.then((initial) => handleIncomingUrl(initial))
			.catch(() => {});

		const sub = Linking.addEventListener('url', (event) => {
			handleIncomingUrl(event?.url);
		});
		return () => {
			sub.remove();
		};
	}, [handleOpenQrModal]);

	useEffect(() => {
		const showEv = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
		const hideEv = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
		const s1 = Keyboard.addListener(showEv, () => setKeyboardVisible(true));
		const s2 = Keyboard.addListener(hideEv, () => setKeyboardVisible(false));
		return () => {
			s1.remove();
			s2.remove();
		};
	}, []);

	const resolvedMode: 'dark' | 'light' = useMemo(() => {
		if (metadata.themeMode === 'dark' || metadata.themeMode === 'light') {
			return metadata.themeMode;
		}
		return systemColorScheme === 'light' ? 'light' : 'dark';
	}, [metadata.themeMode, systemColorScheme]);

	const theme = useMemo(() => getMobileTheme(resolvedMode, metadata.accentColor, metadata.colorStyle), [resolvedMode, metadata.accentColor, metadata.colorStyle]);

	const handleUnlockShield = useCallback(async () => {
		const ok = await verifyMobileBiometrics('Ontgrendel Crea-Accent Studio');
		if (ok) {
			setShieldLocked(false);
		}
	}, []);

	useEffect(() => {
		let mounted = true;

		(async () => {
			const loaded = await loadMobileMetadata();
			if (!mounted) return;
			setMetadata(loaded);

			const userKey = loaded.activeUserEmail || loaded.activeUserId;
			if (userKey) {
				const remoteAppearance = await fetchUserAppearance(userKey, loaded.domain);
				if (mounted && remoteAppearance?.accent && /^#[0-9a-f]{6}$/i.test(remoteAppearance.accent)) {
					const synced = await saveMobileMetadata({ accentColor: remoteAppearance.accent });
					if (mounted) setMetadata(synced);
				}
			}

			const bioInfo = await getBiometricSupportInfo();
			if (mounted) {
				setBiometricLabel(bioInfo.label);
				if (loaded.biometricLock) {
					setShieldLocked(true);
					const unlocked = await verifyMobileBiometrics('Ontgrendel Crea-Accent Studio');
					if (mounted && unlocked) setShieldLocked(false);
				}
			}

			if (loaded.pushNotifications) {
				await configureMobileNotifications();
			}
			await scheduleDailyWerkbonReminder(Boolean(loaded.dailyWorkOrderReminder && loaded.pushNotifications));
		})();

		return () => {
			mounted = false;
		};
	}, []);

	useEffect(() => {
		const appStateSub = AppState.addEventListener('change', (nextState) => {
			if (nextState === 'background' && metadata.biometricLock) {
				setShieldLocked(true);
			}
		});
		return () => {
			appStateSub.remove();
		};
	}, [metadata.biometricLock]);

	const isLoggedIn = Boolean(metadata.activeUserEmail || metadata.activeUserId);

	return (
		<SafeAreaProvider>
			<SafeAreaView style={[styles.safeArea, { backgroundColor: theme.background }]} edges={['top', 'left', 'right', 'bottom']}>
				<StatusBar style={theme.mode === 'dark' ? 'light' : 'dark'} backgroundColor={theme.background} />

				<View style={styles.mainContent}>
					{qrModalOpen && (
						<MobileQrModal
							visible={qrModalOpen}
							isLoggedIn={isLoggedIn}
							metadata={metadata}
							theme={theme}
							initialTab={qrInitialTab}
							initialPayload={qrInitialPayload}
							onClose={() => {
								setQrModalOpen(false);
								setQrInitialPayload(null);
							}}
							onSignedIn={(saved) => {
								setMetadata(saved);
								setRefreshAgendaSignal((n) => n + 1);
							}}
						/>
					)}
					<View style={{ flex: 1, display: !qrModalOpen && (!isLoggedIn || activeDockTab === 'planning') ? 'flex' : 'none' }}>
						<AgendaScreen
							metadata={metadata}
							onMetadataChange={setMetadata}
							theme={theme}
							openAccountSignal={openAccountSignal}
							refreshAgendaSignal={refreshAgendaSignal}
							onOpenQrModal={handleOpenQrModal}
							onAccountModalClose={() => {
								const ret = returnTabAfterAccountRef.current;
								returnTabAfterAccountRef.current = null;
								if (ret && ret !== 'planning') {
									selectDockTab(ret);
								}
							}}
						/>
					</View>
					{isLoggedIn && mountedTabs.has('dossiers') && (
						<View style={{ flex: 1, display: !qrModalOpen && activeDockTab === 'dossiers' ? 'flex' : 'none' }}>
							<DossiersScreen
								metadata={metadata}
								theme={theme}
								active={activeDockTab === 'dossiers'}
								openDossierTarget={openDossierTarget}
								onOpenAccount={() => {
									returnTabAfterAccountRef.current = 'dossiers';
									selectDockTab('planning');
									setOpenAccountSignal((n) => n + 1);
								}}
							/>
						</View>
					)}
					{isLoggedIn && mountedTabs.has('guidelines') && (
						<View style={{ flex: 1, display: !qrModalOpen && activeDockTab === 'guidelines' ? 'flex' : 'none' }}>
							<GuidelinesScreen
								metadata={metadata}
								theme={theme}
								active={activeDockTab === 'guidelines'}
								onOpenAccount={() => {
									returnTabAfterAccountRef.current = 'guidelines';
									selectDockTab('planning');
									setOpenAccountSignal((n) => n + 1);
								}}
							/>
						</View>
					)}
					{isLoggedIn && mountedTabs.has('stock') && (
						<View style={{ flex: 1, display: !qrModalOpen && activeDockTab === 'stock' ? 'flex' : 'none' }}>
							<StockScreen
								metadata={metadata}
								theme={theme}
								active={activeDockTab === 'stock'}
								onOpenAccount={() => {
									returnTabAfterAccountRef.current = 'stock';
									selectDockTab('planning');
									setOpenAccountSignal((n) => n + 1);
								}}
							/>
						</View>
					)}
					{isLoggedIn && mountedTabs.has('ai') && (
						<View style={{ flex: 1, display: !qrModalOpen && activeDockTab === 'ai' ? 'flex' : 'none' }}>
							<AiScreen
								metadata={metadata}
								theme={theme}
								active={activeDockTab === 'ai'}
								onNavigateTab={(tab) => selectDockTab(tab)}
								onOpenDossier={(target) => {
									setOpenDossierTarget({ ...target, nonce: Date.now() });
									selectDockTab('dossiers');
								}}
								onTaskQueued={() => setRefreshAgendaSignal((n) => n + 1)}
								onOpenAccount={() => {
									returnTabAfterAccountRef.current = 'ai';
									selectDockTab('planning');
									setOpenAccountSignal((n) => n + 1);
								}}
							/>
						</View>
					)}
				</View>

				{isLoggedIn && !keyboardVisible && !qrModalOpen && (
					<View style={[styles.dockBar, { backgroundColor: theme.foreground, borderTopColor: theme.border }]}>
						{[
							{ id: 'planning' as const, label: 'Planning', Icon: Calendar },
							{ id: 'dossiers' as const, label: 'Dossiers', Icon: Briefcase },
							{ id: 'guidelines' as const, label: 'Richtlijnen', Icon: BookOpen },
							{ id: 'stock' as const, label: 'Stock', Icon: Package },
							{ id: 'ai' as const, label: 'AI', Icon: null },
						].map((tab) => {
							const active = activeDockTab === tab.id;
							const IconComp = tab.Icon;
							return (
								<TouchableOpacity
									key={tab.id}
									activeOpacity={0.8}
									onPress={() => {
										void Haptics.selectionAsync().catch(() => {});
										selectDockTab(tab.id);
									}}
									style={[styles.dockItem, active && { backgroundColor: theme.accentSoft }]}
								>
									{tab.id === 'ai' ? (
										<MobileAgentAvatar state="idle" size={20} accentColor={active ? theme.accent : theme.textMuted} borderColor={theme.border} errorColor={theme.accentRed} />
									) : IconComp ? (
										<IconComp size={18} color={active ? theme.accent : theme.textMuted} strokeWidth={active ? 2.4 : 2} />
									) : null}
									<Text style={[styles.dockLabel, { color: active ? theme.accent : theme.textMuted }]} numberOfLines={1}>
										{tab.label}
									</Text>
								</TouchableOpacity>
							);
						})}
					</View>
				)}

				{isLoggedIn && <MobileDebugOverlay metadata={metadata} theme={theme} />}

				<BiometricShieldModal visible={shieldLocked} biometricLabel={biometricLabel} onUnlock={() => void handleUnlockShield()} theme={theme} />
				<NavigationAppPickerModal theme={theme} />
			</SafeAreaView>
		</SafeAreaProvider>
	);
}

const styles = StyleSheet.create({
	safeArea: {
		flex: 1,
	},
	mainContent: {
		flex: 1,
	},
	dockBar: {
		height: 60,
		borderTopWidth: 1,
		paddingHorizontal: 8,
		paddingVertical: 6,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 4,
	},
	dockItem: {
		flex: 1,
		height: '100%',
		borderRadius: 10,
		flexDirection: 'column',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 3,
	},
	dockLabel: {
		fontSize: 11,
		fontWeight: '700',
	},
});
