/** @format */

import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, StyleSheet, useColorScheme, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { fetchUserAppearance } from './api';
import { getBiometricSupportInfo, verifyMobileBiometrics } from './biometrics';
import { BiometricShieldModal } from './components/BiometricShieldModal';
import { NavigationAppPickerModal } from './components/NavigationAppPickerModal';
import { DEFAULT_MOBILE_METADATA, loadMobileMetadata, type MobileMetadata, saveMobileMetadata } from './metadata';
import { configureMobileNotifications, scheduleDailyWerkbonReminder } from './notifications';
import { AgendaScreen } from './screens/AgendaScreen';
import { getMobileTheme } from './theme';

export default function App() {
	const systemColorScheme = useColorScheme();
	const [metadata, setMetadata] = useState<MobileMetadata>(DEFAULT_MOBILE_METADATA);
	const [shieldLocked, setShieldLocked] = useState<boolean>(false);
	const [biometricLabel, setBiometricLabel] = useState<string>('Face ID / Biometrie');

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
			if (loaded.dailyWorkOrderReminder) {
				await scheduleDailyWerkbonReminder(true);
			}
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

	return (
		<SafeAreaProvider>
			<SafeAreaView style={[styles.safeArea, { backgroundColor: theme.background }]} edges={['top', 'left', 'right', 'bottom']}>
				<StatusBar style={theme.mode === 'dark' ? 'light' : 'dark'} backgroundColor={theme.background} />

				<View style={styles.mainContent}>
					<AgendaScreen metadata={metadata} onMetadataChange={setMetadata} theme={theme} />
				</View>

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
});
