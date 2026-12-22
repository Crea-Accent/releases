/** @format */

import React, { useEffect, useMemo, useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { clearNetworkDebugLogs, getNetworkDebugLogs, type NetworkDebugEntry, subscribeNetworkDebugLogs } from '../api';
import { Code, RefreshCw, Trash2, X } from '../icons';
import { detectExpoPackagerLanIp, type MobileMetadata } from '../metadata';
import { type MobileThemePalette } from '../theme';

interface MobileDebugOverlayProps {
	metadata: MobileMetadata;
	theme: MobileThemePalette;
}

const modalOpenListeners = new Set<(open: boolean) => void>();

export function openNetworkDebugModal(): void {
	for (const cb of modalOpenListeners) {
		try {
			cb(true);
		} catch {}
	}
}

function formatTime(ts: number): string {
	try {
		const d = new Date(ts);
		return d.toTimeString().slice(0, 8);
	} catch {
		return '';
	}
}

export function MobileDevHeaderButton({ metadata, theme }: MobileDebugOverlayProps) {
	const [logs, setLogs] = useState<NetworkDebugEntry[]>(() => getNetworkDebugLogs());

	useEffect(() => {
		if (!metadata.debug) return;
		setLogs(getNetworkDebugLogs());
		return subscribeNetworkDebugLogs(() => {
			setLogs([...getNetworkDebugLogs()]);
		});
	}, [metadata.debug]);

	if (!metadata.debug) return null;

	const lastLog = logs[0];
	const dotColor = !lastLog ? theme.textMuted : lastLog.finalOk === false ? theme.accentRed : lastLog.finalUrl?.startsWith('http://') ? theme.accentGreen : theme.accentOrange;

	return (
		<TouchableOpacity activeOpacity={0.8} onPress={() => openNetworkDebugModal()} style={[styles.headerIconBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
			<Code size={15} color={theme.text} strokeWidth={2.2} />
			<View style={[styles.statusDot, { backgroundColor: dotColor, borderColor: theme.foreground }]} />
		</TouchableOpacity>
	);
}

export function MobileDebugOverlay({ metadata, theme }: MobileDebugOverlayProps) {
	const [open, setOpen] = useState(false);
	const [logs, setLogs] = useState<NetworkDebugEntry[]>(() => getNetworkDebugLogs());

	useEffect(() => {
		modalOpenListeners.add(setOpen);
		return () => {
			modalOpenListeners.delete(setOpen);
		};
	}, []);

	useEffect(() => {
		if (!metadata.debug) {
			setOpen(false);
			return;
		}
		setLogs(getNetworkDebugLogs());
		return subscribeNetworkDebugLogs(() => {
			setLogs([...getNetworkDebugLogs()]);
		});
	}, [metadata.debug]);

	const stats = useMemo(() => {
		let localHits = 0;
		let cloudHits = 0;
		let errors = 0;
		for (const item of logs) {
			if (item.finalOk === false) errors++;
			else if (item.finalUrl?.startsWith('http://')) localHits++;
			else if (item.finalUrl?.startsWith('https://')) cloudHits++;
		}
		return { localHits, cloudHits, errors, total: logs.length };
	}, [logs]);

	if (!metadata.debug) return null;

	const detectedIp = detectExpoPackagerLanIp();

	return (
		<Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
			<View style={styles.backdrop}>
				<TouchableOpacity activeOpacity={1} style={StyleSheet.absoluteFillObject} onPress={() => setOpen(false)} />
				<View style={[styles.floatingCard, { backgroundColor: theme.background, borderColor: theme.border }]}>
					<View style={[styles.modalHeader, { borderBottomColor: theme.border, backgroundColor: theme.foreground }]}>
						<View style={{ flex: 1 }}>
							<Text style={[styles.modalTitle, { color: theme.text }]}>Developer Mode · Requests</Text>
							<Text style={{ fontSize: 10, color: theme.textMuted }} numberOfLines={2}>
								detectedIp: {detectedIp || 'null'} · lanHost: {metadata.lanHost || '—'} · mode: {metadata.connectionMode}
							</Text>
						</View>
						<TouchableOpacity activeOpacity={0.8} onPress={() => clearNetworkDebugLogs()} style={[styles.headerBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
							<Trash2 size={14} color={theme.text} />
						</TouchableOpacity>
						<TouchableOpacity activeOpacity={0.8} onPress={() => setOpen(false)} style={[styles.headerBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
							<X size={16} color={theme.text} />
						</TouchableOpacity>
					</View>

					<View style={[styles.summaryStrip, { borderBottomColor: theme.border, backgroundColor: theme.recessed }]}>
						<Text style={{ fontSize: 11, fontWeight: '700', color: theme.accentGreen }}>LAN: {stats.localHits}</Text>
						<Text style={{ fontSize: 11, fontWeight: '700', color: theme.accentOrange }}>Cloud: {stats.cloudHits}</Text>
						<Text style={{ fontSize: 11, fontWeight: '700', color: theme.accentRed }}>Fouten: {stats.errors}</Text>
						<View style={{ flex: 1 }} />
						<Text style={{ fontSize: 11, color: theme.textMuted }}>Totaal: {stats.total}</Text>
					</View>

					<ScrollView style={styles.scrollArea} contentContainerStyle={styles.listContent}>
						{logs.length === 0 ? (
							<View style={[styles.emptyBox, { backgroundColor: theme.foreground, borderColor: theme.border }]}>
								<RefreshCw size={16} color={theme.textMuted} />
								<Text style={{ fontSize: 12, color: theme.textMuted, marginTop: 6, textAlign: 'center' }}>
									Nog geen API-requests geregistreerd. Navigeer of vernieuw een scherm om live URL&apos;s te zien.
								</Text>
							</View>
						) : (
							logs.map((entry) => (
								<View key={entry.id} style={[styles.logCard, { backgroundColor: theme.foreground, borderColor: theme.border }]}>
									<View style={styles.logTop}>
										<Text style={[styles.methodBadge, { color: theme.accent }]}>{entry.method}</Text>
										<Text style={[styles.logPath, { color: theme.text }]} numberOfLines={2}>
											{entry.path}
										</Text>
										<Text style={{ fontSize: 10, color: theme.textMuted }}>{formatTime(entry.timestamp)}</Text>
									</View>

									<Text style={[styles.metaLine, { color: theme.textMuted }]} numberOfLines={2}>
										detectedIp={String(entry.detectedIp)} · bases={JSON.stringify(entry.bases)}
									</Text>

									{entry.attempts.length === 0 ? (
										<Text style={{ fontSize: 11, color: theme.accent, fontWeight: '600' }}>Bezig met verbinden...</Text>
									) : (
										entry.attempts.map((att, idx) => {
											const isLocal = att.url.startsWith('http://');
											const statusColor = att.ok ? (isLocal ? theme.accentGreen : theme.accentOrange) : theme.accentRed;
											return (
												<View key={idx} style={[styles.attemptBox, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
													<Text style={{ fontSize: 11, fontWeight: '700', color: statusColor }}>
														{att.ok ? `✓ HTTP ${att.status}` : att.status ? `✗ HTTP ${att.status}` : '✗ ERR'} ({att.elapsedMs}ms) · {isLocal ? 'LOKAAL' : 'CLOUD'}
													</Text>
													<Text style={[styles.mono, { color: theme.text }]}>{att.url}</Text>
													{Boolean(att.error) && <Text style={[styles.mono, { color: theme.accentRed }]}>{att.error}</Text>}
													{Boolean(att.preview) && (
														<Text style={[styles.mono, { color: theme.textMuted }]} numberOfLines={4}>
															{att.preview}
														</Text>
													)}
												</View>
											);
										})
									)}
								</View>
							))
						)}
					</ScrollView>
				</View>
			</View>
		</Modal>
	);
}

const styles = StyleSheet.create({
	headerIconBtn: {
		width: 34,
		height: 34,
		borderRadius: 17,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
		position: 'relative',
	},
	statusDot: {
		position: 'absolute',
		top: -1,
		right: -1,
		width: 9,
		height: 9,
		borderRadius: 5,
		borderWidth: 1.5,
	},
	backdrop: {
		flex: 1,
		backgroundColor: 'rgba(0,0,0,0.45)',
		justifyContent: 'center',
		paddingHorizontal: 14,
		paddingVertical: 36,
	},
	floatingCard: {
		maxHeight: '84%',
		borderRadius: 16,
		borderWidth: 1,
		overflow: 'hidden',
		shadowColor: '#000',
		shadowOpacity: 0.22,
		shadowRadius: 14,
		shadowOffset: { width: 0, height: 6 },
		elevation: 10,
	},
	modalHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
		paddingHorizontal: 14,
		paddingVertical: 12,
		borderBottomWidth: 1,
	},
	modalTitle: { fontSize: 15, fontWeight: '800' },
	headerBtn: {
		width: 32,
		height: 32,
		borderRadius: 8,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	summaryStrip: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 14,
		paddingHorizontal: 14,
		paddingVertical: 8,
		borderBottomWidth: 1,
	},
	scrollArea: { maxHeight: 480 },
	listContent: { padding: 12, gap: 10, paddingBottom: 20 },
	emptyBox: { borderRadius: 12, borderWidth: 1, padding: 20, alignItems: 'center' },
	logCard: { borderRadius: 12, borderWidth: 1, padding: 10, gap: 6 },
	logTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
	methodBadge: { fontSize: 10, fontWeight: '800' },
	logPath: { flex: 1, fontSize: 12, fontWeight: '700' },
	metaLine: { fontSize: 10, fontFamily: 'monospace' },
	attemptBox: { borderRadius: 8, borderWidth: 1, padding: 8, gap: 3 },
	mono: { fontSize: 10, fontFamily: 'monospace' },
});
