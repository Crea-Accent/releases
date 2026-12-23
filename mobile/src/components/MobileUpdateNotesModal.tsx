/** @format */

import React from 'react';
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { X } from '../icons';
import type { MobileThemePalette } from '../theme';
import type { MobileUpdateCheckResult } from '../updater';

interface MobileUpdateNotesModalProps {
	visible: boolean;
	updateInfo: MobileUpdateCheckResult | null;
	theme: MobileThemePalette;
	busy?: boolean;
	onCancel: () => void;
	onConfirm: () => void;
}

export function MobileUpdateNotesModal({ visible, updateInfo, theme, busy = false, onCancel, onConfirm }: MobileUpdateNotesModalProps) {
	const versionLabel = updateInfo?.latestVersion ? `v${updateInfo.latestVersion}` : 'nieuwe versie';
	const currentLabel = updateInfo?.currentVersion ? `v${updateInfo.currentVersion}` : null;
	const notesText = updateInfo?.notes?.trim() || 'Verbeteringen, bugfixes en prestatie-updates.';

	return (
		<Modal visible={visible} transparent animationType="fade" onRequestClose={() => !busy && onCancel()}>
			<View style={styles.backdrop}>
				<View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
					<View style={styles.header}>
						<View style={{ flex: 1 }}>
							<Text style={[styles.title, { color: theme.text }]}>Wat is er nieuw in {versionLabel}</Text>
							{currentLabel && updateInfo?.latestVersion && (
								<Text style={[styles.subtitle, { color: theme.textMuted }]}>
									{currentLabel} → {versionLabel}
								</Text>
							)}
						</View>
						<TouchableOpacity onPress={() => !busy && onCancel()} style={{ padding: 4 }}>
							<X size={18} color={theme.textMuted} />
						</TouchableOpacity>
					</View>

					<ScrollView style={[styles.notesBox, { backgroundColor: theme.recessed, borderColor: theme.border }]} contentContainerStyle={{ padding: 12 }}>
						<Text style={[styles.notesText, { color: theme.text }]}>{notesText}</Text>
					</ScrollView>

					<View style={styles.actions}>
						<TouchableOpacity activeOpacity={0.8} disabled={busy} onPress={onCancel} style={[styles.btn, { backgroundColor: theme.recessed, borderColor: theme.border, borderWidth: 1 }]}>
							<Text style={[styles.btnText, { color: theme.text }]}>Annuleren</Text>
						</TouchableOpacity>
						<TouchableOpacity activeOpacity={0.85} disabled={busy} onPress={onConfirm} style={[styles.btn, { backgroundColor: theme.accent, opacity: busy ? 0.6 : 1 }]}>
							<Text style={[styles.btnText, { color: theme.accentOnPrimary }]}>{busy ? 'Openen...' : 'Ok, updaten'}</Text>
						</TouchableOpacity>
					</View>
				</View>
			</View>
		</Modal>
	);
}

const styles = StyleSheet.create({
	backdrop: {
		flex: 1,
		backgroundColor: 'rgba(0,0,0,0.45)',
		justifyContent: 'center',
		alignItems: 'center',
		padding: 20,
	},
	card: {
		width: '100%',
		maxWidth: 400,
		borderRadius: 14,
		borderWidth: 1,
		padding: 16,
		gap: 12,
	},
	header: {
		flexDirection: 'row',
		alignItems: 'flex-start',
		justifyContent: 'space-between',
		gap: 10,
	},
	title: {
		fontSize: 16,
		fontWeight: '800',
	},
	subtitle: {
		fontSize: 12,
		fontWeight: '600',
		marginTop: 2,
	},
	notesBox: {
		maxHeight: 240,
		borderRadius: 10,
		borderWidth: 1,
	},
	notesText: {
		fontSize: 13,
		lineHeight: 19,
	},
	actions: {
		flexDirection: 'row',
		gap: 10,
	},
	btn: {
		flex: 1,
		height: 40,
		borderRadius: 10,
		alignItems: 'center',
		justifyContent: 'center',
	},
	btnText: {
		fontSize: 13,
		fontWeight: '700',
	},
});
