/** @format */

import * as Haptics from 'expo-haptics';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { loginWithEmailPassword } from '../api';
import { MobileUpdateNotesModal } from '../components/MobileUpdateNotesModal';
import { detectExpoPackagerLanIp, type MobileMetadata, resolveMobileApiBaseUrl, saveMobileMetadata } from '../metadata';
import { dispatchMobileNotification, scheduleDailyWerkbonReminder } from '../notifications';
import { type MobileThemePalette } from '../theme';
import { checkMobileRelease, MOBILE_CLIENT_VERSION, type MobileUpdateCheckResult, openMobileUpdateInstaller } from '../updater';

interface SettingsScreenProps {
	metadata: MobileMetadata;
	onMetadataChange: (next: MobileMetadata) => void;
	updateInfo: MobileUpdateCheckResult | null;
	onUpdateInfoChange: (info: MobileUpdateCheckResult) => void;
	initialPairCode?: string;
	theme: MobileThemePalette;
}

export function SettingsScreen({ metadata, onMetadataChange, updateInfo, onUpdateInfoChange, initialPairCode, theme }: SettingsScreenProps) {
	// Native login form state
	const [showLoginForm, setShowLoginForm] = useState(false);
	const [loginEmail, setLoginEmail] = useState(metadata.activeUserEmail);
	const [loginPassword, setLoginPassword] = useState('');
	const [showUpdateNotes, setShowUpdateNotes] = useState(false);
	const [loginBusy, setLoginBusy] = useState(false);
	const [loginStatus, setLoginStatus] = useState<string | null>(null);
	const [loginError, setLoginError] = useState<string | null>(null);

	// Native 6-digit QR / Code pairing state
	const [pairCode, setPairCode] = useState(initialPairCode || '');
	const [pairBusy, setPairBusy] = useState(false);
	const [pairStatus, setPairStatus] = useState<string | null>(null);
	const [pairError, setPairError] = useState<string | null>(null);
	const [pendingLookup, setPendingLookup] = useState<{ token: string; pairCode: string; deviceInfo: string } | null>(null);

	// Server & updater state
	const [domainInput, setDomainInput] = useState(metadata.domain);
	const [checkingUpdate, setCheckingUpdate] = useState(false);
	const [installingUpdate, setInstallingUpdate] = useState(false);

	useEffect(() => {
		if (initialPairCode && initialPairCode.length === 6) {
			setPairCode(initialPairCode);
		}
	}, [initialPairCode]);

	const updateFlag = async (patch: Partial<MobileMetadata>) => {
		const saved = await saveMobileMetadata(patch);
		onMetadataChange(saved);
		if (typeof patch.dailyWorkOrderReminder === 'boolean') {
			await scheduleDailyWerkbonReminder(patch.dailyWorkOrderReminder);
		}
	};

	const handleSignInNative = async () => {
		if (!loginEmail.trim() || !loginPassword.trim()) {
			setLoginError('Voer je e-mailadres en wachtwoord in.');
			return;
		}
		setLoginBusy(true);
		setLoginError(null);
		setLoginStatus(null);
		try {
			const user = await loginWithEmailPassword(loginEmail.trim(), loginPassword, metadata.domain);
			const saved = await saveMobileMetadata({
				activeUserId: user.id || user.userId || loginEmail.trim(),
				activeUserName: user.name || loginEmail.split('@')[0],
				activeUserEmail: user.email || loginEmail.trim().toLowerCase(),
				activeUserRole: user.roleId === 'admin' ? 'Administrator' : 'Team Member',
			});
			onMetadataChange(saved);
			setLoginPassword('');
			setShowLoginForm(false);
			setLoginStatus(`Aangemeld als ${saved.activeUserName}`);
			void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
		} catch (err: any) {
			setLoginError(err?.message || 'Inloggen mislukt.');
		} finally {
			setLoginBusy(false);
		}
	};

	const cleanCode = pairCode
		.trim()
		.toUpperCase()
		.replace(/[^A-Z0-9]/g, '');

	const handleLookupPairCode = async () => {
		if (cleanCode.length !== 6) {
			setPairError('Voer een geldige 6-teken koppelcode in (bijv. ABC-123).');
			return;
		}
		setPairBusy(true);
		setPairError(null);
		setPairStatus(null);
		try {
			const apiBase = resolveMobileApiBaseUrl(metadata.domain);
			const res = await fetch(`${apiBase}/secure/auth/qr?code=${encodeURIComponent(cleanCode)}`);
			if (!res.ok) {
				setPairError('Koppelcode niet gevonden of verlopen.');
				return;
			}
			const data = await res.json();
			if (data?.token && data?.pairCode) {
				setPendingLookup({
					token: data.token,
					pairCode: data.pairCode,
					deviceInfo: data.deviceInfo || 'Crea-Accent Desktop',
				});
			} else {
				setPairError('Geen wachtend toestel gevonden voor deze code.');
			}
		} catch {
			setPairError('Kan de koppelserver niet bereiken.');
		} finally {
			setPairBusy(false);
		}
	};

	const handleApprovePairDevice = async () => {
		if (!pendingLookup) return;
		setPairBusy(true);
		setPairError(null);
		try {
			const apiBase = resolveMobileApiBaseUrl(metadata.domain);
			const res = await fetch(`${apiBase}/secure/auth/qr`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					action: 'approve',
					token: pendingLookup.token,
					code: pendingLookup.pairCode,
					username: metadata.activeUserName,
				}),
			});
			if (res.ok) {
				setPairStatus(`Toestel "${pendingLookup.deviceInfo}" is goedgekeurd!`);
				setPendingLookup(null);
				setPairCode('');
				void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
			} else {
				setPairError('Goedkeuren vereist een actieve sessie-ticket.');
			}
		} catch {
			setPairError('Goedkeuren mislukt.');
		} finally {
			setPairBusy(false);
		}
	};

	const handleCheckMobileUpdate = async () => {
		setCheckingUpdate(true);
		try {
			const res = await checkMobileRelease(metadata.domain);
			onUpdateInfoChange(res);
		} finally {
			setCheckingUpdate(false);
		}
	};

	const handleInstallMobileUpdate = async () => {
		if (!updateInfo) {
			setCheckingUpdate(true);
			try {
				const res = await checkMobileRelease(metadata.domain);
				onUpdateInfoChange(res);
			} finally {
				setCheckingUpdate(false);
			}
		}
		setShowUpdateNotes(true);
	};

	const handleConfirmMobileUpdate = async () => {
		setInstallingUpdate(true);
		try {
			await openMobileUpdateInstaller(updateInfo || undefined, metadata.domain);
			setShowUpdateNotes(false);
		} finally {
			setInstallingUpdate(false);
		}
	};

	const handleTestNotification = async () => {
		await dispatchMobileNotification({
			title: 'Crea-Accent Studio Mobile',
			body: `Testmelding op ${Platform.OS === 'ios' ? 'iOS' : 'Android'} geslaagd!`,
			force: true,
		});
	};

	const isOutdated = Boolean(updateInfo?.outdated);
	const platformLabel = Platform.OS === 'ios' ? 'iOS (IPA / App Store)' : 'Android (APK / Play)';
	const detectedLanIp = detectExpoPackagerLanIp() || metadata.lanHost || '172.16.10.179';

	return (
		<>
			<ScrollView style={[styles.container, { backgroundColor: theme.background }]} contentContainerStyle={styles.content}>
				{/* Account */}
				<View style={styles.topSection}>
					<View style={styles.accountRow}>
						<View style={[styles.avatarCircle, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}>
							<Text style={[styles.avatarInitials, { color: theme.accent }]}>
								{metadata.activeUserName
									.split(' ')
									.map((p) => p[0])
									.join('')
									.slice(0, 2)
									.toUpperCase()}
							</Text>
						</View>
						<View style={{ flex: 1 }}>
							<Text style={[styles.sectionTitle, { color: theme.text }]} numberOfLines={1}>
								{metadata.activeUserName}
							</Text>
							<Text style={[styles.sectionSub, { color: theme.textMuted }]} numberOfLines={1}>
								{metadata.activeUserEmail} · {metadata.activeUserRole}
							</Text>
						</View>
						<TouchableOpacity activeOpacity={0.8} onPress={() => setShowLoginForm((v) => !v)} style={[styles.compactBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
							<Text style={[styles.compactBtnText, { color: theme.text }]}>{showLoginForm ? 'Sluiten' : 'Wissel'}</Text>
						</TouchableOpacity>
					</View>

					{loginStatus && <Text style={[styles.statusSuccess, { color: theme.accentGreen }]}>{loginStatus}</Text>}
					{loginError && <Text style={[styles.statusError, { color: theme.accentRed }]}>{loginError}</Text>}

					{showLoginForm && (
						<View style={[styles.inlineBox, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
							<TextInput
								value={loginEmail}
								onChangeText={setLoginEmail}
								placeholder="ray@crea-accent.be"
								placeholderTextColor={theme.textMuted}
								autoCapitalize="none"
								keyboardType="email-address"
								style={[styles.input, { backgroundColor: theme.background, color: theme.text, borderColor: theme.border }]}
							/>
							<TextInput
								value={loginPassword}
								onChangeText={setLoginPassword}
								placeholder="Wachtwoord"
								placeholderTextColor={theme.textMuted}
								secureTextEntry
								style={[styles.input, { backgroundColor: theme.background, color: theme.text, borderColor: theme.border }]}
							/>
							<TouchableOpacity activeOpacity={0.85} onPress={handleSignInNative} disabled={loginBusy} style={[styles.primaryBtn, { backgroundColor: theme.accent }]}>
								{loginBusy ? (
									<ActivityIndicator size="small" color={theme.accentOnPrimary} />
								) : (
									<Text style={[styles.primaryBtnText, { color: theme.accentOnPrimary }]}>Aanmelden</Text>
								)}
							</TouchableOpacity>
						</View>
					)}
				</View>

				{/* Voorkeuren */}
				<View style={[styles.section, { borderTopColor: theme.border }]}>
					<View style={styles.fieldRow}>
						<Text style={[styles.fieldLabel, { color: theme.textMuted }]}>THEMA</Text>
						<View style={styles.segmentedRow}>
							{[
								{ id: 'dark' as const, label: 'Donker' },
								{ id: 'light' as const, label: 'Licht' },
							].map((opt) => {
								const active = metadata.themeMode === opt.id;
								return (
									<TouchableOpacity
										key={opt.id}
										activeOpacity={0.8}
										onPress={() => void updateFlag({ themeMode: opt.id })}
										style={[
											styles.segBtn,
											{
												backgroundColor: active ? theme.accent : theme.recessed,
												borderColor: active ? theme.accent : theme.border,
											},
										]}
									>
										<Text style={[styles.segBtnText, { color: active ? theme.accentOnPrimary : theme.text }]}>{opt.label}</Text>
									</TouchableOpacity>
								);
							})}
						</View>
					</View>

					<View style={styles.fieldRow}>
						<Text style={[styles.fieldLabel, { color: theme.textMuted }]}>NAVIGATIE</Text>
						<View style={styles.segmentedRow}>
							{[
								{ id: 'auto' as const, label: 'Auto' },
								...(Platform.OS === 'ios' ? [{ id: 'apple' as const, label: 'Kaarten' }] : []),
								{ id: 'google' as const, label: 'Maps' },
								{ id: 'waze' as const, label: 'Waze' },
							].map((opt) => {
								const active = (metadata.navigationApp || 'auto') === opt.id;
								return (
									<TouchableOpacity
										key={opt.id}
										activeOpacity={0.8}
										onPress={() => {
											void Haptics.selectionAsync().catch(() => {});
											void updateFlag({ navigationApp: opt.id });
										}}
										style={[
											styles.segBtn,
											{
												backgroundColor: active ? theme.accent : theme.recessed,
												borderColor: active ? theme.accent : theme.border,
											},
										]}
									>
										<Text style={[styles.segBtnText, { color: active ? theme.accentOnPrimary : theme.text }]}>{opt.label}</Text>
									</TouchableOpacity>
								);
							})}
						</View>
					</View>

					<View style={styles.switchRow}>
						<Text style={[styles.fieldLabelWide, { color: theme.textMuted }]}>BIOMETRIE</Text>
						<Switch value={metadata.biometricLock} onValueChange={(v) => void updateFlag({ biometricLock: v })} trackColor={{ false: theme.border, true: theme.accent }} />
					</View>

					<View style={styles.switchRow}>
						<Text style={[styles.fieldLabelWide, { color: theme.textMuted }]}>MELDINGEN</Text>
						<Switch value={metadata.pushNotifications} onValueChange={(v) => void updateFlag({ pushNotifications: v })} trackColor={{ false: theme.border, true: theme.accent }} />
					</View>

					<View style={styles.switchRow}>
						<Text style={[styles.fieldLabelWide, { color: theme.textMuted }]}>WERKBON 16:45</Text>
						<Switch
							value={metadata.dailyWorkOrderReminder}
							onValueChange={(v) => void updateFlag({ dailyWorkOrderReminder: v })}
							trackColor={{ false: theme.border, true: theme.accent }}
						/>
					</View>

					<View style={styles.switchRow}>
						<Text style={[styles.fieldLabelWide, { color: theme.textMuted }]}>HAPTICS</Text>
						<Switch value={metadata.hapticFeedback} onValueChange={(v) => void updateFlag({ hapticFeedback: v })} trackColor={{ false: theme.border, true: theme.accent }} />
					</View>

					<View style={styles.fieldRow}>
						<Text style={[styles.fieldLabel, { color: theme.textMuted }]}>TESTMELDING</Text>
						<View style={styles.segmentedRow}>
							<TouchableOpacity activeOpacity={0.8} onPress={handleTestNotification} style={[styles.compactBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
								<Text style={[styles.compactBtnText, { color: theme.text }]}>Versturen</Text>
							</TouchableOpacity>
						</View>
					</View>
				</View>

				{/* Toestel koppeling */}
				<View style={[styles.section, { borderTopColor: theme.border }]}>
					<View style={styles.fieldRow}>
						<Text style={[styles.fieldLabel, { color: theme.textMuted }]}>KOPPELCODE</Text>
						<View style={styles.inlineRow}>
							<TextInput
								value={pairCode}
								onChangeText={(txt) => setPairCode(txt.toUpperCase())}
								placeholder="ABC-123"
								placeholderTextColor={theme.textMuted}
								autoCapitalize="characters"
								autoCorrect={false}
								style={[styles.codeInput, { backgroundColor: theme.recessed, color: theme.text, borderColor: theme.border, flex: 1 }]}
							/>
							<TouchableOpacity activeOpacity={0.85} onPress={handleLookupPairCode} disabled={pairBusy} style={[styles.compactPrimaryBtn, { backgroundColor: theme.accent }]}>
								{pairBusy ? (
									<ActivityIndicator size="small" color={theme.accentOnPrimary} />
								) : (
									<Text style={[styles.compactBtnText, { color: theme.accentOnPrimary }]}>Controleer</Text>
								)}
							</TouchableOpacity>
						</View>
					</View>

					{pairError && <Text style={[styles.statusError, { color: theme.accentRed }]}>{pairError}</Text>}
					{pairStatus && <Text style={[styles.statusSuccess, { color: theme.accentGreen }]}>{pairStatus}</Text>}

					{pendingLookup && (
						<View style={[styles.inlineBox, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
							<Text style={[styles.sectionSub, { color: theme.text }]}>Toestel: {pendingLookup.deviceInfo}</Text>
							<View style={styles.inlineRow}>
								<TouchableOpacity
									activeOpacity={0.8}
									onPress={() => setPendingLookup(null)}
									style={[styles.compactBtn, { backgroundColor: theme.background, borderColor: theme.border, flex: 1 }]}
								>
									<Text style={[styles.compactBtnText, { color: theme.text }]}>Annuleren</Text>
								</TouchableOpacity>
								<TouchableOpacity
									activeOpacity={0.85}
									onPress={handleApprovePairDevice}
									disabled={pairBusy}
									style={[styles.compactPrimaryBtn, { backgroundColor: theme.accent, flex: 1 }]}
								>
									<Text style={[styles.compactBtnText, { color: theme.accentOnPrimary }]}>Goedkeuren</Text>
								</TouchableOpacity>
							</View>
						</View>
					)}
				</View>

				{/* Versie & Update */}
				<View style={[styles.section, { borderTopColor: theme.border }]}>
					<View style={styles.fieldRow}>
						<Text style={[styles.fieldLabel, { color: theme.textMuted }]}>VERSIE</Text>
						<View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
							<Text style={[styles.versionInline, { color: isOutdated ? theme.accentOrange : theme.text }]} numberOfLines={1}>
								v{MOBILE_CLIENT_VERSION} · {platformLabel.split(' ')[0]}
								{isOutdated && updateInfo?.latestVersion ? ` (v${updateInfo.latestVersion})` : ''}
							</Text>
							<TouchableOpacity
								activeOpacity={0.8}
								onPress={handleCheckMobileUpdate}
								disabled={checkingUpdate}
								style={[styles.compactBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}
							>
								{checkingUpdate ? <ActivityIndicator size="small" color={theme.accent} /> : <Text style={[styles.compactBtnText, { color: theme.text }]}>Controleer</Text>}
							</TouchableOpacity>
						</View>
					</View>

					{isOutdated && (
						<TouchableOpacity activeOpacity={0.8} onPress={handleInstallMobileUpdate} disabled={installingUpdate} style={[styles.primaryBtn, { backgroundColor: theme.accent }]}>
							<Text style={[styles.primaryBtnText, { color: theme.accentOnPrimary }]}>{Platform.OS === 'ios' ? 'Download iOS Update' : 'Installeer Android APK'}</Text>
						</TouchableOpacity>
					)}
				</View>

				{/* Serveromgeving */}
				<View style={[styles.section, { borderTopColor: theme.border }]}>
					<View style={styles.fieldRow}>
						<Text style={[styles.fieldLabel, { color: theme.textMuted }]}>SERVER</Text>
						<View style={styles.segmentedRow}>
							<TouchableOpacity
								activeOpacity={0.85}
								onPress={() => {
									setDomainInput('crea-accent.app');
									void updateFlag({ connectionMode: 'cloud', domain: 'crea-accent.app' });
								}}
								style={[
									styles.segBtn,
									{
										backgroundColor: metadata.connectionMode !== 'lan' ? theme.accent : theme.recessed,
										borderColor: metadata.connectionMode !== 'lan' ? theme.accent : theme.border,
									},
								]}
							>
								<Text style={[styles.segBtnText, { color: metadata.connectionMode !== 'lan' ? theme.accentOnPrimary : theme.text }]}>Cloud</Text>
							</TouchableOpacity>

							<TouchableOpacity
								activeOpacity={0.85}
								onPress={() => {
									setDomainInput(detectedLanIp);
									void updateFlag({ connectionMode: 'lan', domain: detectedLanIp });
								}}
								style={[
									styles.segBtn,
									{
										backgroundColor: metadata.connectionMode === 'lan' ? theme.accent : theme.recessed,
										borderColor: metadata.connectionMode === 'lan' ? theme.accent : theme.border,
									},
								]}
							>
								<Text style={[styles.segBtnText, { color: metadata.connectionMode === 'lan' ? theme.accentOnPrimary : theme.text }]} numberOfLines={1}>
									LAN ({detectedLanIp})
								</Text>
							</TouchableOpacity>
						</View>
					</View>

					<View style={styles.fieldRow}>
						<Text style={[styles.fieldLabel, { color: theme.textMuted }]}>DOMEIN</Text>
						<View style={styles.inlineRow}>
							<TextInput
								value={domainInput}
								onChangeText={setDomainInput}
								placeholder="crea-accent.app"
								placeholderTextColor={theme.textMuted}
								autoCapitalize="none"
								autoCorrect={false}
								style={[styles.input, { backgroundColor: theme.recessed, color: theme.text, borderColor: theme.border, flex: 1 }]}
							/>
							<TouchableOpacity
								activeOpacity={0.8}
								onPress={() => {
									const cleaned = domainInput.trim() || 'crea-accent.app';
									setDomainInput(cleaned);
									void updateFlag({ domain: cleaned });
								}}
								style={[styles.compactPrimaryBtn, { backgroundColor: theme.accent }]}
							>
								<Text style={[styles.compactBtnText, { color: theme.accentOnPrimary }]}>Opslaan</Text>
							</TouchableOpacity>
						</View>
					</View>
					<View style={styles.switchRow}>
						<View style={{ flex: 1, paddingRight: 12 }}>
							<Text style={[styles.sectionTitle, { color: theme.text }]}>Developer mode</Text>
							<Text style={[styles.sectionSub, { color: theme.textMuted }]}>Toon live netwerk-URL&apos;s (LAN vs. Cloud) en API-responses</Text>
						</View>
						<Switch value={Boolean(metadata.debug)} onValueChange={(v) => void updateFlag({ debug: v })} trackColor={{ false: theme.border, true: theme.accent }} />
					</View>
				</View>
			</ScrollView>
			<MobileUpdateNotesModal
				visible={showUpdateNotes}
				updateInfo={updateInfo}
				theme={theme}
				busy={installingUpdate}
				onCancel={() => setShowUpdateNotes(false)}
				onConfirm={() => void handleConfirmMobileUpdate()}
			/>
		</>
	);
}

const styles = StyleSheet.create({
	container: { flex: 1 },
	content: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 40 },
	topSection: { paddingBottom: 16, gap: 10 },
	section: { borderTopWidth: 1, paddingVertical: 14, gap: 10 },
	accountRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
	avatarCircle: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
	avatarInitials: { fontSize: 13, fontWeight: '800' },
	sectionTitle: { fontSize: 15, fontWeight: '700' },
	sectionSub: { fontSize: 12, marginTop: 1 },
	fieldRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
	switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 34 },
	fieldLabel: { width: 92, fontSize: 10, fontWeight: '700', letterSpacing: 0.7 },
	fieldLabelWide: { flex: 1, fontSize: 10, fontWeight: '700', letterSpacing: 0.7 },
	segmentedRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
	inlineRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
	segBtn: { flex: 1, height: 32, borderRadius: 8, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
	segBtnText: { fontSize: 12, fontWeight: '700' },
	compactBtn: { height: 32, borderRadius: 8, borderWidth: 1, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
	compactPrimaryBtn: { height: 32, borderRadius: 8, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
	compactBtnText: { fontSize: 12, fontWeight: '700' },
	inlineBox: { borderRadius: 10, borderWidth: 1, padding: 10, gap: 8 },
	input: { height: 34, borderRadius: 8, borderWidth: 1, paddingHorizontal: 10, fontSize: 13 },
	codeInput: { height: 32, borderRadius: 8, borderWidth: 1, paddingHorizontal: 10, fontSize: 13, fontWeight: '800', textAlign: 'center', letterSpacing: 2 },
	statusSuccess: { fontSize: 12, fontWeight: '700' },
	statusError: { fontSize: 12, fontWeight: '700' },
	versionInline: { fontSize: 13, fontWeight: '600', flex: 1 },
	primaryBtn: { height: 36, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
	primaryBtnText: { fontSize: 13, fontWeight: '700' },
});
