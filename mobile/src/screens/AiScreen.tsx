/** @format */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { deleteAiThread, fetchAiHealth, fetchAiThread, fetchAiThreads, stopAiThread, streamAiChat, type MobileAiHealth, type MobileAiMessage, type MobileAiThreadSummary } from '../api';
import { MobileAgentAvatar, resolveMobileAgentAvatarState } from '../components/MobileAgentAvatar';
import { Camera, Check, Clock, Cpu, ImageIcon, Plus, RefreshCw, Send, Square, Trash2, X } from '../icons';
import { type MobileMetadata } from '../metadata';
import { type MobileThemePalette } from '../theme';

interface AiScreenProps {
	metadata: MobileMetadata;
	theme: MobileThemePalette;
	active?: boolean;
	onOpenAccount?: () => void;
}

const STARTER_PROMPTS = [
	'Geef een overzicht van de recente actieve dossiers.',
	'Wat staat er de komende dagen op de planning?',
	'Welke Cafca bestellingen staan nog open of zijn te laat?',
	'Zoek in de kennisbank naar AREI stopcontacten & verlichting.',
];

function getInitials(name?: string): string {
	const clean = String(name || '').trim();
	if (!clean) return 'CA';
	const parts = clean.split(/\s+/).filter(Boolean);
	if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
	return clean.slice(0, 2).toUpperCase();
}

export function AiScreen({ metadata, theme, active = false, onOpenAccount }: AiScreenProps) {
	const [health, setHealth] = useState<MobileAiHealth | null>(null);
	const [checkingHealth, setCheckingHealth] = useState(false);
	const [selectedModel, setSelectedModel] = useState('gemini-3.8-flash');
	const [threadId, setThreadId] = useState<string | undefined>(undefined);
	const [messages, setMessages] = useState<MobileAiMessage[]>([]);
	const [draft, setDraft] = useState('');
	const [attachments, setAttachments] = useState<Array<{ mimeType: string; data: string }>>([]);
	const [isStreaming, setIsStreaming] = useState(false);

	const [historyOpen, setHistoryOpen] = useState(false);
	const [threads, setThreads] = useState<MobileAiThreadSummary[]>([]);
	const [loadingThreads, setLoadingThreads] = useState(false);
	const [modelPickerOpen, setModelPickerOpen] = useState(false);

	const scrollRef = useRef<any>(null);
	const activeStreamRef = useRef<{ abort: () => void } | null>(null);
	const hydratedThreadRef = useRef(false);

	const AI_THREAD_KEY = 'crea_accent_mobile_ai_thread_v1';

	const refreshHealth = useCallback(async () => {
		setCheckingHealth(true);
		try {
			const h = await fetchAiHealth(metadata.domain);
			setHealth(h);
			if (h.defaultModel) {
				setSelectedModel((prev) => prev || h.defaultModel);
			}
		} finally {
			setCheckingHealth(false);
		}
	}, [metadata.domain]);

	useEffect(() => {
		if (!active) return;
		if (!health) {
			void refreshHealth();
		}
		if (isStreaming) return;
		void fetchAiThreads(metadata.domain)
			.then(async (list) => {
				setThreads(list);
				if (!hydratedThreadRef.current) {
					hydratedThreadRef.current = true;
					const savedId = await AsyncStorage.getItem(AI_THREAD_KEY).catch(() => null);
					const targetId = savedId && list.some((t) => t.id === savedId) ? savedId : list[0]?.id;
					if (targetId && !threadId) {
						const loaded = await fetchAiThread(targetId, metadata.domain).catch(() => null);
						if (loaded) {
							setThreadId(loaded.threadId);
							if (loaded.model) setSelectedModel(loaded.model);
							setMessages(loaded.messages);
						}
					}
					return;
				}
				if (threadId) {
					const loaded = await fetchAiThread(threadId, metadata.domain).catch(() => null);
					if (loaded && loaded.messages.length > messages.length) {
						setMessages(loaded.messages);
					}
				}
			})
			.catch(() => {});
	}, [active, health, isStreaming, messages.length, metadata.domain, refreshHealth, threadId]);

	useEffect(() => {
		if (threadId) {
			void AsyncStorage.setItem(AI_THREAD_KEY, threadId).catch(() => {});
		}
	}, [threadId]);

	useEffect(() => {
		setTimeout(() => {
			scrollRef.current?.scrollToEnd({ animated: true });
		}, 60);
	}, [messages.length, isStreaming]);

	const openHistory = async () => {
		void Haptics.selectionAsync().catch(() => {});
		setHistoryOpen(true);
		setLoadingThreads(true);
		try {
			const list = await fetchAiThreads(metadata.domain);
			setThreads(list);
		} catch {
			setThreads([]);
		} finally {
			setLoadingThreads(false);
		}
	};

	const handleLoadThread = async (t: MobileAiThreadSummary) => {
		void Haptics.selectionAsync().catch(() => {});
		setHistoryOpen(false);
		try {
			const loaded = await fetchAiThread(t.id, metadata.domain);
			if (loaded) {
				setThreadId(loaded.threadId);
				if (loaded.model) setSelectedModel(loaded.model);
				setMessages(loaded.messages);
			}
		} catch {}
	};

	const handleDeleteThread = async (id: string) => {
		void Haptics.selectionAsync().catch(() => {});
		setThreads((prev) => prev.filter((t) => t.id !== id));
		if (threadId === id) {
			setThreadId(undefined);
			setMessages([]);
		}
		await deleteAiThread(id, metadata.domain).catch(() => {});
	};

	const handleNewChat = () => {
		void Haptics.selectionAsync().catch(() => {});
		activeStreamRef.current?.abort();
		activeStreamRef.current = null;
		setIsStreaming(false);
		setThreadId(undefined);
		setMessages([]);
		void AsyncStorage.removeItem(AI_THREAD_KEY).catch(() => {});
	};

	const handleStop = () => {
		void Haptics.selectionAsync().catch(() => {});
		activeStreamRef.current?.abort();
		activeStreamRef.current = null;
		setIsStreaming(false);
		if (threadId) {
			void stopAiThread(threadId, metadata.domain);
		}
		setMessages((prev) => prev.map((m) => (m.toolCalls?.some((tc) => tc.running) ? { ...m, toolCalls: m.toolCalls.map((tc) => (tc.running ? { ...tc, running: false } : tc)) } : m)));
	};

	const pickAttachment = async (source: 'camera' | 'library') => {
		if (isStreaming) return;
		try {
			const perm = source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
			if (!perm.granted) return;
			const result =
				source === 'camera'
					? await ImagePicker.launchCameraAsync({ base64: true, quality: 0.7 })
					: await ImagePicker.launchImageLibraryAsync({ base64: true, quality: 0.7, mediaTypes: ['images'] });
			if (result.canceled || !result.assets?.[0]?.base64) return;
			const asset = result.assets[0];
			setAttachments((prev) => [...prev.slice(0, 5), { mimeType: asset.mimeType || 'image/jpeg', data: String(asset.base64) }]);
		} catch {}
	};

	const handleSend = (customText?: string) => {
		const text = (customText ?? draft).trim();
		const activeAttachments = customText === undefined ? attachments : [];
		if ((!text && activeAttachments.length === 0) || isStreaming) return;
		void Haptics.selectionAsync().catch(() => {});
		if (customText === undefined) {
			setDraft('');
			setAttachments([]);
		}

		const userMsgId = `u_${Date.now()}`;
		const assistantMsgId = `a_${Date.now() + 1}`;
		const priorHistory = messages.map((m) => ({ role: m.role, content: m.content }));

		setMessages((prev) => [
			...prev,
			{ id: userMsgId, role: 'user', content: text || 'Bekijk deze afbeelding.', images: activeAttachments.length > 0 ? activeAttachments : undefined },
			{ id: assistantMsgId, role: 'assistant', content: '', model: selectedModel, toolCalls: [] },
		]);
		setIsStreaming(true);

		activeStreamRef.current = streamAiChat(
			{
				message: text,
				threadId,
				model: selectedModel,
				attachments: activeAttachments.length > 0 ? activeAttachments : undefined,
				history: priorHistory,
			},
			{
				onMeta: (nextTid, nextModel) => {
					if (nextTid) setThreadId(nextTid);
					if (nextModel) setSelectedModel(nextModel);
				},
				onDelta: (delta) => {
					setMessages((prev) => prev.map((m) => (m.id === assistantMsgId ? { ...m, content: `${m.content}${delta}` } : m)));
				},
				onToolStart: (tool) => {
					setMessages((prev) => prev.map((m) => (m.id === assistantMsgId ? { ...m, toolCalls: [...(m.toolCalls || []), tool] } : m)));
				},
				onToolEnd: (tool) => {
					setMessages((prev) =>
						prev.map((m) =>
							m.id === assistantMsgId
								? {
										...m,
										toolCalls: (m.toolCalls || []).map((tc) => (tc.id === tool.id || tc.name === tool.name ? { ...tc, ...tool, running: false } : tc)),
									}
								: m
						)
					);
				},
				onImage: (img) => {
					setMessages((prev) => prev.map((m) => (m.id === assistantMsgId ? { ...m, images: [...(m.images || []), img] } : m)));
				},
				onDone: (payload) => {
					if (payload.threadId) setThreadId(payload.threadId);
					setMessages((prev) =>
						prev.map((m) =>
							m.id === assistantMsgId
								? {
										...m,
										content: payload.content || m.content,
										toolCalls: (m.toolCalls || []).map((tc) => ({ ...tc, running: false })),
									}
								: m
						)
					);
					setIsStreaming(false);
					activeStreamRef.current = null;
				},
				onError: (errMsg) => {
					setMessages((prev) =>
						prev.map((m) =>
							m.id === assistantMsgId
								? {
										...m,
										content: m.content ? `${m.content}\n\n${errMsg}` : errMsg,
										error: true,
										toolCalls: (m.toolCalls || []).map((tc) => ({ ...tc, running: false })),
									}
								: m
						)
					);
					setIsStreaming(false);
					activeStreamRef.current = null;
				},
			},
			metadata.domain
		);
	};

	const statusColor = health?.online && health.geminiConfigured ? theme.accentGreen : health?.online ? theme.accentOrange : theme.accentRed;
	const activeModelLabel = health?.recommendedModels.find((m) => m.id === selectedModel)?.label || selectedModel;
	const avatarState = resolveMobileAgentAvatarState({
		serviceOnline: health ? health.online : true,
		geminiConfigured: health ? health.geminiConfigured : true,
		isStreaming,
		messages,
	});

	return (
		<KeyboardAvoidingView style={[styles.container, { backgroundColor: theme.background }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
			{/* Header */}
			<View style={[styles.header, { backgroundColor: theme.foreground, borderBottomColor: theme.border }]}>
				<View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
					<MobileAgentAvatar state={avatarState} size={32} accentColor={theme.accent} borderColor={theme.border} errorColor={theme.accentRed} />
					<View style={{ flex: 1, minWidth: 0 }}>
						<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
							<Text style={[styles.title, { color: theme.text }]}>{health?.agentName || 'CreAI'}</Text>
							<View style={[styles.statusDot, { backgroundColor: statusColor }]} />
						</View>
						<TouchableOpacity activeOpacity={0.75} onPress={() => setModelPickerOpen(true)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
							<Cpu size={11} color={theme.textMuted} />
							<Text style={{ fontSize: 11, fontWeight: '600', color: theme.textMuted }} numberOfLines={1}>
								{activeModelLabel}
							</Text>
						</TouchableOpacity>
					</View>
				</View>

				<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
					<TouchableOpacity activeOpacity={0.8} onPress={() => void refreshHealth()} style={[styles.iconBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
						<RefreshCw size={14} color={checkingHealth ? theme.accent : theme.textMuted} strokeWidth={2.2} />
					</TouchableOpacity>
					<TouchableOpacity activeOpacity={0.8} onPress={() => void openHistory()} style={[styles.iconBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
						<Clock size={15} color={theme.text} strokeWidth={2.2} />
					</TouchableOpacity>
					<TouchableOpacity activeOpacity={0.8} onPress={handleNewChat} style={[styles.iconBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
						<Plus size={16} color={theme.text} strokeWidth={2.3} />
					</TouchableOpacity>
					{onOpenAccount && (
						<TouchableOpacity activeOpacity={0.8} onPress={onOpenAccount} style={[styles.avatarBtn, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}>
							<Text style={[styles.avatarText, { color: theme.accent }]}>{getInitials(metadata.activeUserName)}</Text>
						</TouchableOpacity>
					)}
				</View>
			</View>

			{/* Messages */}
			<ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={styles.feedContent} keyboardShouldPersistTaps="handled">
				{messages.length === 0 ? (
					<View style={styles.emptyWrap}>
						<MobileAgentAvatar state={avatarState} size={56} accentColor={theme.accent} borderColor={theme.border} errorColor={theme.accentRed} />
						<Text style={[styles.emptyTitle, { color: theme.text }]}>Vraag iets aan {health?.agentName || 'CreAI'}</Text>
						<Text style={[styles.emptySub, { color: theme.textMuted }]}>Dossiers, planning, Cafca bestellingen, NAS-bestanden of kennisbank.</Text>
						<View style={styles.promptsWrap}>
							{STARTER_PROMPTS.map((prompt) => (
								<TouchableOpacity
									key={prompt}
									activeOpacity={0.8}
									onPress={() => handleSend(prompt)}
									style={[styles.promptChip, { backgroundColor: theme.card, borderColor: theme.border }]}
								>
									<Text style={{ fontSize: 12, fontWeight: '600', color: theme.text }}>{prompt}</Text>
								</TouchableOpacity>
							))}
						</View>
					</View>
				) : (
					messages.map((msg) => {
						const isUser = msg.role === 'user';
						return (
							<View key={msg.id} style={[styles.bubbleRow, isUser ? styles.bubbleRowUser : styles.bubbleRowAssistant]}>
								<View
									style={[
										styles.bubble,
										isUser
											? { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }
											: { backgroundColor: theme.card, borderColor: msg.error ? theme.accentRed : theme.border },
									]}
								>
									{!isUser && Array.isArray(msg.toolCalls) && msg.toolCalls.length > 0 && (
										<View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginBottom: 6 }}>
											{msg.toolCalls.map((tc, idx) => (
												<View
													key={`${tc.id}-${idx}`}
													style={[
														styles.toolPill,
														{
															backgroundColor: theme.recessed,
															borderColor: tc.running ? theme.accent : tc.ok === false ? theme.accentRed : theme.border,
														},
													]}
												>
													{tc.running ? (
														<ActivityIndicator size="small" color={theme.accent} />
													) : (
														<Check size={10} color={tc.ok === false ? theme.accentRed : theme.accentGreen} />
													)}
													<Text style={{ fontSize: 10, fontWeight: '700', color: theme.textMuted }}>{tc.name}</Text>
												</View>
											))}
										</View>
									)}

									{msg.content ? (
										<Text style={{ fontSize: 13.5, lineHeight: 20, color: msg.error ? theme.accentRed : theme.text }}>{msg.content}</Text>
									) : !isUser && isStreaming ? (
										<ActivityIndicator size="small" color={theme.accent} style={{ alignSelf: 'flex-start', paddingVertical: 4 }} />
									) : null}

									{Array.isArray(msg.images) &&
										msg.images.map((img, i) => (
											<Image
												key={i}
												source={{ uri: `data:${img.mimeType};base64,${img.data}` }}
												style={{ width: 220, height: 160, borderRadius: 8, marginTop: 8 }}
												resizeMode="contain"
											/>
										))}
								</View>
							</View>
						);
					})
				)}
			</ScrollView>

			{/* Attachment previews */}
			{attachments.length > 0 && (
				<ScrollView
					horizontal
					showsHorizontalScrollIndicator={false}
					style={{ maxHeight: 74, borderTopWidth: 1, borderTopColor: theme.border, backgroundColor: theme.foreground }}
					contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 8, gap: 8 }}
				>
					{attachments.map((att, idx) => (
						<View key={idx} style={{ position: 'relative' }}>
							<Image source={{ uri: `data:${att.mimeType};base64,${att.data}` }} style={{ width: 56, height: 56, borderRadius: 8, borderWidth: 1, borderColor: theme.border }} />
							<TouchableOpacity
								activeOpacity={0.8}
								onPress={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
								style={{
									position: 'absolute',
									top: -5,
									right: -5,
									width: 18,
									height: 18,
									borderRadius: 9,
									backgroundColor: theme.accentRed,
									alignItems: 'center',
									justifyContent: 'center',
								}}
							>
								<X size={11} color="#ffffff" />
							</TouchableOpacity>
						</View>
					))}
				</ScrollView>
			)}

			{/* Composer */}
			<View style={[styles.composerBar, { backgroundColor: theme.foreground, borderTopColor: theme.border }]}>
				<TouchableOpacity
					activeOpacity={0.8}
					disabled={isStreaming}
					onPress={() => void pickAttachment('library')}
					style={[styles.mediaBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}
				>
					<ImageIcon size={17} color={theme.text} strokeWidth={2.1} />
				</TouchableOpacity>
				<TouchableOpacity
					activeOpacity={0.8}
					disabled={isStreaming}
					onPress={() => void pickAttachment('camera')}
					style={[styles.mediaBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}
				>
					<Camera size={17} color={theme.text} strokeWidth={2.1} />
				</TouchableOpacity>
				<TextInput
					value={draft}
					onChangeText={setDraft}
					placeholder="Stel een vraag aan CreAI..."
					placeholderTextColor={theme.textMuted}
					multiline
					style={[styles.composerInput, { backgroundColor: theme.recessed, color: theme.text, borderColor: theme.border }]}
				/>
				{isStreaming ? (
					<TouchableOpacity activeOpacity={0.85} onPress={handleStop} style={[styles.sendBtn, { backgroundColor: theme.accentRed }]}>
						<Square size={15} color="#ffffff" strokeWidth={2.4} />
					</TouchableOpacity>
				) : (
					<TouchableOpacity
						activeOpacity={0.85}
						disabled={!draft.trim() && attachments.length === 0}
						onPress={() => handleSend()}
						style={[styles.sendBtn, { backgroundColor: theme.accent, opacity: draft.trim() || attachments.length > 0 ? 1 : 0.45 }]}
					>
						<Send size={16} color={theme.accentOnPrimary} strokeWidth={2.2} />
					</TouchableOpacity>
				)}
			</View>

			{/* History Modal */}
			<Modal visible={historyOpen} transparent animationType="fade" onRequestClose={() => setHistoryOpen(false)}>
				<View style={styles.modalBackdrop}>
					<View style={[styles.modalCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
						<View style={styles.modalHeader}>
							<Text style={[styles.modalTitle, { color: theme.text }]}>Gesprekken</Text>
							<TouchableOpacity onPress={() => setHistoryOpen(false)} style={{ padding: 4 }}>
								<X size={18} color={theme.textMuted} />
							</TouchableOpacity>
						</View>
						<ScrollView style={{ maxHeight: 360 }}>
							{loadingThreads ? (
								<ActivityIndicator size="small" color={theme.accent} style={{ paddingVertical: 20 }} />
							) : threads.length === 0 ? (
								<Text style={{ fontSize: 12, color: theme.textMuted, textAlign: 'center', paddingVertical: 20 }}>Nog geen eerdere gesprekken.</Text>
							) : (
								threads.map((t, idx) => (
									<View key={t.id} style={[styles.threadRow, idx > 0 && { borderTopWidth: 1, borderTopColor: theme.border }]}>
										<TouchableOpacity activeOpacity={0.8} onPress={() => void handleLoadThread(t)} style={{ flex: 1, minWidth: 0 }}>
											<Text style={{ fontSize: 13, fontWeight: '700', color: theme.text }} numberOfLines={1}>
												{t.title || 'Gesprek'}
											</Text>
											{t.lastMessageAt ? <Text style={{ fontSize: 10, color: theme.textMuted }}>{new Date(t.lastMessageAt).toLocaleString('nl-BE')}</Text> : null}
										</TouchableOpacity>
										<TouchableOpacity activeOpacity={0.8} onPress={() => void handleDeleteThread(t.id)} style={{ padding: 6 }}>
											<Trash2 size={15} color={theme.accentRed} />
										</TouchableOpacity>
									</View>
								))
							)}
						</ScrollView>
					</View>
				</View>
			</Modal>

			{/* Model Picker Modal */}
			<Modal visible={modelPickerOpen} transparent animationType="fade" onRequestClose={() => setModelPickerOpen(false)}>
				<View style={styles.modalBackdrop}>
					<View style={[styles.modalCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
						<View style={styles.modalHeader}>
							<Text style={[styles.modalTitle, { color: theme.text }]}>Model kiezen</Text>
							<TouchableOpacity onPress={() => setModelPickerOpen(false)} style={{ padding: 4 }}>
								<X size={18} color={theme.textMuted} />
							</TouchableOpacity>
						</View>
						{(health?.recommendedModels || [{ id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' }]).map((m, idx) => {
							const isSel = selectedModel === m.id;
							return (
								<TouchableOpacity
									key={m.id}
									activeOpacity={0.8}
									onPress={() => {
										setSelectedModel(m.id);
										setModelPickerOpen(false);
									}}
									style={[styles.threadRow, idx > 0 && { borderTopWidth: 1, borderTopColor: theme.border }, isSel && { backgroundColor: theme.accentSoft }]}
								>
									<Text style={{ flex: 1, fontSize: 13, fontWeight: '700', color: isSel ? theme.accent : theme.text }}>{m.label}</Text>
									{isSel && <Check size={15} color={theme.accent} />}
								</TouchableOpacity>
							);
						})}
					</View>
				</View>
			</Modal>
		</KeyboardAvoidingView>
	);
}

const styles = StyleSheet.create({
	container: { flex: 1 },
	header: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 14,
		paddingVertical: 10,
		borderBottomWidth: 1,
		gap: 10,
	},
	logoBox: { width: 34, height: 34, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
	title: { fontSize: 16, fontWeight: '800' },
	statusDot: { width: 8, height: 8, borderRadius: 4 },
	iconBtn: { width: 34, height: 34, borderRadius: 9, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
	avatarBtn: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
	avatarText: { fontSize: 11, fontWeight: '800' },
	feedContent: { padding: 14, gap: 10, flexGrow: 1 },
	emptyWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 32, gap: 10 },
	emptyIcon: { width: 52, height: 52, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
	emptyTitle: { fontSize: 17, fontWeight: '800' },
	emptySub: { fontSize: 12.5, textAlign: 'center', maxWidth: 290 },
	promptsWrap: { width: '100%', gap: 8, marginTop: 8 },
	promptChip: { paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10, borderWidth: 1 },
	bubbleRow: { flexDirection: 'row', width: '100%' },
	bubbleRowUser: { justifyContent: 'flex-end' },
	bubbleRowAssistant: { justifyContent: 'flex-start' },
	bubble: { maxWidth: '88%', paddingHorizontal: 12, paddingVertical: 9, borderRadius: 12, borderWidth: 1 },
	toolPill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, borderWidth: 1 },
	composerBar: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderTopWidth: 1 },
	composerInput: { flex: 1, minHeight: 40, maxHeight: 110, borderRadius: 10, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8, fontSize: 13.5 },
	mediaBtn: { width: 38, height: 40, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
	sendBtn: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
	modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 },
	modalCard: { borderRadius: 14, borderWidth: 1, padding: 16, gap: 10 },
	modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
	modalTitle: { fontSize: 15, fontWeight: '800' },
	threadRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 6 },
});
