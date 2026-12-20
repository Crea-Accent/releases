/** @format */

import * as Haptics from 'expo-haptics';
import React, { useEffect, useState } from 'react';
import { Modal, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Circle, Path, Svg } from 'react-native-svg';
import { ChevronRight, Navigation, X } from '../icons';
import { openDrivingNavigation, subscribeNavigationAppPicker } from '../location';
import { getCachedMobileMetadata, type NavigationAppPreference } from '../metadata';
import { type MobileThemePalette } from '../theme';

interface NavigationAppPickerModalProps {
	theme: MobileThemePalette;
}

function GoogleMapsIcon() {
	return (
		<Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
			<Path d="M12 2C8.13 2 5 5.13 5 9c0 1.74.63 3.34 1.68 4.58L12 22l5.32-8.42A6.96 6.96 0 0 0 19 9c0-3.87-3.13-7-7-7z" fill="#34A853" />
			<Path d="M12 2C8.13 2 5 5.13 5 9c0 1.74.63 3.34 1.68 4.58L12 12V2z" fill="#EA4335" />
			<Path d="M12 2v10l5.32 1.58A6.96 6.96 0 0 0 19 9c0-3.87-3.13-7-7-7z" fill="#4285F4" />
			<Path d="M6.68 13.58L12 22V12l-5.32 1.58z" fill="#FBBC04" />
			<Circle cx="12" cy="9" r="2.7" fill="#FFFFFF" />
		</Svg>
	);
}

function WazeIcon() {
	return (
		<Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
			<Path
				d="M19.5 11.2c0-4.2-3.4-7.5-7.6-7.5-4.3 0-7.7 3.3-7.7 7.4 0 1.9.7 3.4 1.8 4.6-.4.7-1.1 1.1-1.9 1.2.9 1 2.2 1.5 3.6 1.5h.5c.3.9 1.1 1.6 2.1 1.6 1 0 1.8-.7 2-1.6h2.2c.2.9 1 1.6 2 1.6s1.9-.8 1.9-1.9c0-.4-.1-.7-.3-1 1.5-1.4 1.4-3.7 1.4-5.9z"
				fill="#33CCFF"
				stroke="#0F172A"
				strokeWidth={1.3}
			/>
			<Circle cx="10" cy="10" r="1.15" fill="#0F172A" />
			<Circle cx="14.5" cy="10" r="1.15" fill="#0F172A" />
			<Path d="M9.6 13.1c.8.9 2.9.9 3.8 0" stroke="#0F172A" strokeWidth={1.3} strokeLinecap="round" />
		</Svg>
	);
}

export function NavigationAppPickerModal({ theme }: NavigationAppPickerModalProps) {
	const [address, setAddress] = useState<string | null>(null);

	useEffect(() => {
		return subscribeNavigationAppPicker((nextAddress) => {
			setAddress(nextAddress);
		});
	}, []);

	if (!address) return null;

	const currentPref = getCachedMobileMetadata().navigationApp || 'auto';
	const effectiveDefault: NavigationAppPreference = currentPref === 'auto' ? (Platform.OS === 'ios' ? 'apple' : 'google') : currentPref;

	const handleSelect = (app: NavigationAppPreference) => {
		const target = address;
		setAddress(null);
		void Haptics.selectionAsync().catch(() => {});
		openDrivingNavigation(target, app);
	};

	const options: Array<{ id: NavigationAppPreference; label: string; renderIcon: () => React.ReactNode }> = [
		...(Platform.OS === 'ios'
			? [
					{
						id: 'apple' as const,
						label: 'Apple Kaarten',
						renderIcon: () => <Navigation size={18} color={theme.accent} strokeWidth={2.2} />,
					},
				]
			: []),
		{
			id: 'google',
			label: 'Google Maps',
			renderIcon: () => <GoogleMapsIcon />,
		},
		{
			id: 'waze',
			label: 'Waze',
			renderIcon: () => <WazeIcon />,
		},
	];

	return (
		<Modal visible={Boolean(address)} animationType="fade" transparent onRequestClose={() => setAddress(null)}>
			<TouchableOpacity activeOpacity={1} onPress={() => setAddress(null)} style={styles.backdrop}>
				<TouchableOpacity activeOpacity={1} onPress={() => {}} style={[styles.sheet, { backgroundColor: theme.background, borderColor: theme.border }]}>
					<View style={[styles.header, { borderBottomColor: theme.border }]}>
						<View style={{ flex: 1, gap: 2 }}>
							<Text style={[styles.title, { color: theme.text }]}>Navigeer met</Text>
							<Text style={[styles.addressText, { color: theme.textMuted }]} numberOfLines={2}>
								{address}
							</Text>
						</View>
						<TouchableOpacity activeOpacity={0.8} onPress={() => setAddress(null)} style={[styles.closeBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
							<X size={15} color={theme.text} strokeWidth={2.2} />
						</TouchableOpacity>
					</View>

					<View style={styles.list}>
						{options.map((opt, idx) => {
							const isDefault = effectiveDefault === opt.id;
							return (
								<TouchableOpacity
									key={opt.id}
									activeOpacity={0.8}
									onPress={() => handleSelect(opt.id)}
									style={[styles.optionRow, idx > 0 && { borderTopWidth: 1, borderTopColor: theme.border }]}
								>
									<View style={[styles.iconWrap, { backgroundColor: theme.card, borderColor: theme.border }]}>{opt.renderIcon()}</View>
									<Text style={[styles.optionLabel, { color: theme.text }]}>{opt.label}</Text>
									{isDefault && (
										<View style={[styles.defaultBadge, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}>
											<Text style={[styles.defaultBadgeText, { color: theme.accent }]}>Standaard</Text>
										</View>
									)}
									<ChevronRight size={16} color={theme.textMuted} strokeWidth={2.2} />
								</TouchableOpacity>
							);
						})}
					</View>
				</TouchableOpacity>
			</TouchableOpacity>
		</Modal>
	);
}

const styles = StyleSheet.create({
	backdrop: {
		flex: 1,
		backgroundColor: 'rgba(0, 0, 0, 0.55)',
		justifyContent: 'center',
		paddingHorizontal: 22,
	},
	sheet: {
		borderRadius: 14,
		borderWidth: 1,
		overflow: 'hidden',
	},
	header: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 16,
		paddingVertical: 14,
		borderBottomWidth: 1,
		gap: 12,
	},
	title: {
		fontSize: 16,
		fontWeight: '700',
	},
	addressText: {
		fontSize: 12,
		fontWeight: '500',
	},
	closeBtn: {
		width: 30,
		height: 30,
		borderRadius: 8,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	list: {
		paddingHorizontal: 14,
	},
	optionRow: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingVertical: 13,
		gap: 12,
	},
	iconWrap: {
		width: 34,
		height: 34,
		borderRadius: 9,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	optionLabel: {
		flex: 1,
		fontSize: 14,
		fontWeight: '600',
	},
	defaultBadge: {
		paddingHorizontal: 7,
		paddingVertical: 2,
		borderRadius: 6,
		borderWidth: 1,
	},
	defaultBadgeText: {
		fontSize: 10,
		fontWeight: '700',
	},
});
