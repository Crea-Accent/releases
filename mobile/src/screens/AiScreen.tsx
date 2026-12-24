/** @format */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, KeyboardAvoidingView, Linking, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import {
	attachAiThreadStream,
	createCalendarItem,
	deleteAiThread,
	fetchAiHealth,
	fetchAiThread,
	fetchAiThreads,
	stopAiThread,
	streamAiChat,
	type MobileAiHealth,
	type MobileAiMessage,
	type MobileAiThreadSummary,
} from '../api';
import { MobileAgentAvatar, resolveMobileAgentAvatarState } from '../components/MobileAgentAvatar';
import { MobileDevHeaderButton } from '../components/MobileDebugOverlay';
import { MobileMarkdown } from '../components/MobileMarkdown';
import { Calendar, Camera, Check, ChevronDown, Clock, Folder, ImageIcon, Mail, Navigation, Phone, Plus, RefreshCw, Send, Square, Trash2, X } from '../icons';
import { type MobileMetadata } from '../metadata';
import { type MobileThemePalette } from '../theme';

interface AiScreenProps {
	metadata: MobileMetadata;
	theme: MobileThemePalette;
	active?: boolean;
	onNavigateTab?: (tab: 'planning' | 'dossiers' | 'guidelines' | 'stock' | 'ai') => void;
	onOpenDossier?: (target: { id?: string; code?: string }) => void;
	onTaskQueued?: () => void;
	onOpenAccount?: () => void;
}

type MobileSuggestedActionType =
	'link_mail_to_dossier' | 'assign_mail_category' | 'open_dossier' | 'reply_mail' | 'create_queued_task' | 'open_agenda' | 'open_navigation' | 'send_mail' | 'call_phone';

interface MobileSuggestedAction {
	id: string;
	type: MobileSuggestedActionType;
	label: string;
	dossierId?: string;
	dossierCode?: string;
	projectId?: string;
	category?: string;
	subject?: string;
	body?: string;
	eventType?: string;
	address?: string;
	email?: string;
	phone?: string;
}

const VALID_ACTION_TYPES = new Set<MobileSuggestedActionType>([
	'link_mail_to_dossier',
	'assign_mail_category',
	'open_dossier',
	'reply_mail',
	'create_queued_task',
	'open_agenda',
	'open_navigation',
	'send_mail',
	'call_phone',
]);

function extractMobileCreaActions(rawContent: string, msgId: string): { cleanContent: string; actions: MobileSuggestedAction[] } {
	if (!rawContent) return { cleanContent: '', actions: [] };
	const actions: MobileSuggestedAction[] = [];
	let clean = rawContent.replace(/<crea-actions>([\s\S]*?)<\/crea-actions>/gi, (_, jsonBody: string) => {
		try {
			const parsed = JSON.parse(jsonBody.trim());
			if (Array.isArray(parsed)) {
				parsed.forEach((item, idx) => {
					if (item && typeof item === 'object' && VALID_ACTION_TYPES.has(item.type) && typeof item.label === 'string' && item.label.trim()) {
						actions.push({
							id: `${msgId}_act_${actions.length + idx}`,
							type: item.type,
							label: item.label.trim(),
							dossierId: typeof item.dossierId === 'string' ? item.dossierId.trim() : undefined,
							dossierCode: typeof item.dossierCode === 'string' ? item.dossierCode.trim() : undefined,
							projectId: typeof item.projectId === 'string' ? item.projectId.trim() : undefined,
							category: typeof item.category === 'string' ? item.category.trim() : undefined,
							subject: typeof item.subject === 'string' ? item.subject.trim() : undefined,
							body: typeof item.body === 'string' ? item.body : undefined,
							eventType: typeof item.eventType === 'string' ? item.eventType.trim() : undefined,
							address: typeof item.address === 'string' ? item.address.trim() : undefined,
							email: typeof item.email === 'string' ? item.email.trim() : undefined,
							phone: typeof item.phone === 'string' ? item.phone.trim() : undefined,
						});
					}
				});
			}
		} catch {}
		return '';
	});
	const partialIdx = clean.search(/<crea-a(?:c(?:t(?:i(?:o(?:n(?:s)?)?)?)?)?)?(?:>[\s\S]*)?$/i);
	if (partialIdx >= 0) {
		clean = clean.slice(0, partialIdx);
	}
	return { cleanContent: clean.trimEnd(), actions: actions.slice(0, 4) };
}

function isMobileComplimentOrThanks(text: string): boolean {
	return /\b(dank\s*je(\s*wel)?|dankjewel|dankuwel|super\s*bedankt|superbedankt|heel\s*erg\s*bedankt|dikke\s*merci|bedankt|merci|thanks?|thank\s*you|thx|ty|goed\s*gedaan|goed\s*bezig|lekker\s*bezig|knap(\s*werk)?|geweldig|super(\s*goed)?|toppie?|topper|geniaal|held|lief|schattig|prachtig|chapeau|fantastisch|briljant|awesome|great\s*job|good\s*job|well\s*done|brilliant|amazing|cute|sweet|nice(\s*one)?|legend)\b/i.test(
		text.toLowerCase().trim()
	);
}

const MOBILE_SLASH_COMMANDS = [
	{ cmd: '/foto', desc: 'Genereer afbeelding (Nano Banana 3)' },
	{ cmd: '/arei', desc: 'Zoek regelgeving (AREI / NEN1010 / EV)' },
	{ cmd: '/dossier', desc: 'Dossierstatus, offertes & uren' },
	{ cmd: '/duotecno', desc: 'Check canbus.json, .trik & richtlijnen' },
	{ cmd: '/mail', desc: 'Vat mail samen & dossieracties' },
	{ cmd: '/planning', desc: 'Agenda, werkbonnen & resterende uren' },
	{ cmd: '/nas', desc: 'Zoek bestanden op NAS' },
	{ cmd: '/samenvat', desc: 'Korte samenvatting in 5 bullets' },
	{ cmd: '/antwoord', desc: 'Stel een klant- of leveranciersmail op' },
	{ cmd: '/vergelijk', desc: 'Vergelijk twee opties in een tabel' },
];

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

export function AiScreen({ metadata, theme, active = false, onNavigateTab, onOpenDossier, onTaskQueued, onOpenAccount }: AiScreenProps) {
	const [health, setHealth] = useState<MobileAiHealth | null>(null);
	const [checkingHealth, setCheckingHealth] = useState(false);
	const [selectedModel, setSelectedModel] = useState('gemini-3.8-flash');
	const [threadId, setThreadId] = useState<string | undefined>(undefined);
	const [messages, setMessages] = useState<MobileAiMessage[]>([]);
	const [draft, setDraft] = useState('');
	const [attachments, setAttachments] = useState<Array<{ mimeType: string; data: string }>>([]);
	const [isStreaming, setIsStreaming] = useState(false);
	const [isSleeping, setIsSleeping] = useState(false);
	const [isShy, setIsShy] = useState(false);
	const [activityTick, setActivityTick] = useState(0);
	const [actionStates, setActionStates] = useState<Record<string, 'idle' | 'running' | 'done' | 'error'>>({});
	const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({});

	const [historyOpen, setHistoryOpen] = useState(false);
	const [threads, setThreads] = useState<MobileAiThreadSummary[]>([]);
	const [loadingThreads, setLoadingThreads] = useState(false);
	const [modelPickerOpen, setModelPickerOpen] = useState(false);

	const scrollRef = useRef<any>(null);
	const activeStreamRef = useRef<{ abort: () => void } | null>(null);
	const hydratedThreadRef = useRef(false);
	const shyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	const AI_THREAD_KEY = 'crea_accent_mobile_ai_thread_v1';

	const wakeUpAgent = useCallback(() => {
		setIsSleeping(false);
		setActivityTick((n) => n + 1);
	}, []);

	const triggerShyReaction = useCallback((durationMs = 8000) => {
		setIsShy(true);
		if (shyTimerRef.current) clearTimeout(shyTimerRef.current);
		shyTimerRef.current = setTimeout(() => {
			setIsShy(false);
			shyTimerRef.current = null;
		}, durationMs);
	}, []);

	useEffect(() => {
		if (isStreaming) {
			setIsSleeping(false);
			return;
		}
		const timer = setTimeout(() => setIsSleeping(true), 5 * 60 * 1000);
		return () => clearTimeout(timer);
	}, [isStreaming, activityTick]);

	useEffect(() => {
		return () => {
			if (shyTimerRef.current) clearTimeout(shyTimerRef.current);
		};
	}, []);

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

	const syncThreadsNow = useCallback(async () => {
		if (isStreaming) return;
		try {
			const list = await fetchAiThreads(metadata.domain);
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
				if (!list.some((t) => t.id === threadId)) {
					setThreadId(undefined);
					setMessages([]);
					void AsyncStorage.removeItem(AI_THREAD_KEY).catch(() => {});
					return;
				}
				const loaded = await fetchAiThread(threadId, metadata.domain).catch(() => null);
				if (loaded) {
					if (loaded.activeRun?.running) {
						const liveAssistantId = `a_live_${Date.now()}`;
						setMessages([
							...loaded.messages,
							{ id: `u_live_${Date.now()}`, role: 'user', content: String(loaded.activeRun.userMessage || '') },
							{
								id: liveAssistantId,
								role: 'assistant',
								content: String(loaded.activeRun.content || ''),
								model: loaded.activeRun.model,
								images: loaded.activeRun.images,
								toolCalls: loaded.activeRun.toolCalls,
							},
						]);
						setIsStreaming(true);
						activeStreamRef.current = attachAiThreadStream(
							threadId,
							{
								onSnapshot: (snap) => {
									setMessages((prev) =>
										prev.map((m) =>
											m.id === liveAssistantId
												? {
														...m,
														content: snap.content ?? m.content,
														images: snap.images ?? m.images,
														toolCalls: snap.toolCalls ?? m.toolCalls,
													}
												: m
										)
									);
								},
								onDelta: (delta) => {
									setMessages((prev) => prev.map((m) => (m.id === liveAssistantId ? { ...m, content: m.content + delta } : m)));
								},
								onToolStart: (tool) => {
									setMessages((prev) => prev.map((m) => (m.id === liveAssistantId ? { ...m, toolCalls: [...(m.toolCalls || []).filter((t) => t.id !== tool.id), tool] } : m)));
								},
								onToolEnd: (tool) => {
									setMessages((prev) => prev.map((m) => (m.id === liveAssistantId ? { ...m, toolCalls: (m.toolCalls || []).map((t) => (t.id === tool.id ? tool : t)) } : m)));
								},
								onImage: (img) => {
									setMessages((prev) => prev.map((m) => (m.id === liveAssistantId ? { ...m, images: [...(m.images || []), img] } : m)));
								},
								onDone: () => {
									setIsStreaming(false);
									activeStreamRef.current = null;
									void fetchAiThreads(metadata.domain)
										.then(setThreads)
										.catch(() => {});
								},
								onError: (errMsg) => {
									setIsStreaming(false);
									activeStreamRef.current = null;
									setMessages((prev) => prev.map((m) => (m.id === liveAssistantId ? { ...m, content: m.content || errMsg, error: true } : m)));
								},
							},
							metadata.domain
						);
						return;
					}
					const lastPrev = messages[messages.length - 1];
					const lastNext = loaded.messages[loaded.messages.length - 1];
					if (
						loaded.messages.length !== messages.length ||
						(lastNext && lastPrev && (lastNext.content !== lastPrev.content || (lastNext.images?.length || 0) !== (lastPrev.images?.length || 0)))
					) {
						setMessages(loaded.messages);
					}
				}
			}
		} catch {}
	}, [isStreaming, messages, metadata.domain, threadId]);

	useEffect(() => {
		if (!active) return;
		if (!health) {
			void refreshHealth();
		}
		void syncThreadsNow();
		const timer = setInterval(() => {
			void syncThreadsNow();
		}, 8_000);
		return () => clearInterval(timer);
	}, [active, health, refreshHealth, syncThreadsNow]);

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
		wakeUpAgent();
		const text = (customText ?? draft).trim();
		const activeAttachments = customText === undefined ? attachments : [];
		if ((!text && activeAttachments.length === 0) || isStreaming) return;
		if (isMobileComplimentOrThanks(text)) {
			triggerShyReaction(8000);
		}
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
					if (isMobileComplimentOrThanks(text)) {
						triggerShyReaction(5500);
					}
					void syncThreadsNow();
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
					if (isMobileComplimentOrThanks(text)) {
						triggerShyReaction(5500);
					}
					void syncThreadsNow();
				},
			},
			metadata.domain
		);
	};

	const handleExecuteAction = async (act: MobileSuggestedAction) => {
		wakeUpAgent();
		void Haptics.selectionAsync().catch(() => {});
		setActionStates((prev) => ({ ...prev, [act.id]: 'running' }));
		try {
			if (act.type === 'create_queued_task') {
				const now = new Date();
				const end = new Date(now.getTime() + 60 * 60 * 1000);
				const taskSubject = act.subject || act.label;
				const created = await createCalendarItem(
					{
						userId: metadata.activeUserId || undefined,
						ownerId: metadata.activeUserId || undefined,
						subject: taskSubject,
						eventType: (act.eventType as any) || 'taak',
						dossierId: act.dossierId,
						isQueued: true,
						isAllDay: true,
						hasSpecificTime: false,
						startAt: now.toISOString(),
						endAt: end.toISOString(),
						syncToOutlook: false,
					},
					metadata.domain
				);
				setActionStates((prev) => ({ ...prev, [act.id]: created ? 'done' : 'error' }));
				if (!created) {
					Alert.alert('Actie mislukt', 'Kon taak niet toevoegen aan de agenda-wachtrij.');
				} else {
					onTaskQueued?.();
					Alert.alert('Toegevoegd aan wachtrij', `"${taskSubject}" staat nu in je agenda-wachtrij.`, [{ text: 'OK' }, { text: 'Open Planning', onPress: () => onNavigateTab?.('planning') }]);
				}
				return;
			}
			if (act.type === 'open_agenda') {
				setActionStates((prev) => ({ ...prev, [act.id]: 'done' }));
				onNavigateTab?.('planning');
				return;
			}
			if (act.type === 'open_dossier') {
				setActionStates((prev) => ({ ...prev, [act.id]: 'done' }));
				if (onOpenDossier && (act.dossierId || act.dossierCode)) {
					onOpenDossier({ id: act.dossierId, code: act.dossierCode });
				} else {
					onNavigateTab?.('dossiers');
				}
				return;
			}
			if (act.type === 'open_navigation') {
				const query = String(act.address || act.label || '').trim();
				if (!query) {
					setActionStates((prev) => ({ ...prev, [act.id]: 'error' }));
					return;
				}
				const encoded = encodeURIComponent(query);
				const nativeUrl = Platform.OS === 'ios' ? `maps:0,0?q=${encoded}` : `geo:0,0?q=${encoded}`;
				const fallbackUrl = `https://www.google.com/maps/search/?api=1&query=${encoded}`;
				await Linking.openURL(nativeUrl).catch(() => Linking.openURL(fallbackUrl));
				setActionStates((prev) => ({ ...prev, [act.id]: 'done' }));
				return;
			}
			if (act.type === 'send_mail') {
				const email = String(act.email || '').trim();
				if (!email) {
					setActionStates((prev) => ({ ...prev, [act.id]: 'error' }));
					return;
				}
				const qs = act.subject ? `?subject=${encodeURIComponent(act.subject)}` : '';
				await Linking.openURL(`mailto:${email}${qs}`);
				setActionStates((prev) => ({ ...prev, [act.id]: 'done' }));
				return;
			}
			if (act.type === 'call_phone') {
				const tel = String(act.phone || '').replace(/[^\d+]/g, '');
				if (!tel) {
					setActionStates((prev) => ({ ...prev, [act.id]: 'error' }));
					return;
				}
				await Linking.openURL(`tel:${tel}`);
				setActionStates((prev) => ({ ...prev, [act.id]: 'done' }));
				return;
			}
			setActionStates((prev) => ({ ...prev, [act.id]: 'error' }));
			Alert.alert('Niet ondersteund op mobiel', 'Deze e-mailactie kan momenteel alleen op desktop worden uitgevoerd.');
		} catch {
			setActionStates((prev) => ({ ...prev, [act.id]: 'error' }));
		}
	};

	const statusColor = health?.online && health.geminiConfigured ? theme.accentGreen : health?.online ? theme.accentOrange : theme.accentRed;
	const activeModelLabel = health?.recommendedModels.find((m) => m.id === selectedModel)?.label || selectedModel;
	const avatarState = resolveMobileAgentAvatarState({
		serviceOnline: health ? health.online : true,
		geminiConfigured: health ? health.geminiConfigured : true,
		isStreaming,
		isSleeping,
		isShy,
		messages,
	});

	return (
		<KeyboardAvoidingView style={[styles.container, { backgroundColor: theme.background }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
			{/* Header */}
			<View style={[styles.header, { backgroundColor: theme.foreground, borderBottomColor: theme.border }]}>
				<View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
					<TouchableOpacity activeOpacity={0.8} onPress={wakeUpAgent}>
						<MobileAgentAvatar state={avatarState} size={32} accentColor={theme.accent} borderColor={theme.border} errorColor={theme.accentRed} />
					</TouchableOpacity>
					<View style={{ flex: 1, minWidth: 0 }}>
						<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
							<Text style={[styles.title, { color: theme.text }]}>{health?.agentName || 'CreAI'}</Text>
							<View style={[styles.statusDot, { backgroundColor: statusColor }]} />
						</View>
						<TouchableOpacity activeOpacity={0.75} onPress={() => setModelPickerOpen(true)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
							<Text style={{ fontSize: 11, fontWeight: '600', color: theme.textMuted }} numberOfLines={1}>
								{activeModelLabel}
							</Text>
							<ChevronDown size={11} color={theme.textMuted} />
						</TouchableOpacity>
					</View>
				</View>

				<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
					<TouchableOpacity
						activeOpacity={0.8}
						onPress={() => {
							void refreshHealth();
							void syncThreadsNow();
						}}
						style={[styles.iconBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}
					>
						<RefreshCw size={14} color={checkingHealth ? theme.accent : theme.textMuted} strokeWidth={2.2} />
					</TouchableOpacity>
					<TouchableOpacity activeOpacity={0.8} onPress={() => void openHistory()} style={[styles.iconBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
						<Clock size={15} color={theme.text} strokeWidth={2.2} />
					</TouchableOpacity>
					<TouchableOpacity activeOpacity={0.8} onPress={handleNewChat} style={[styles.iconBtn, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
						<Plus size={16} color={theme.text} strokeWidth={2.3} />
					</TouchableOpacity>
					<MobileDevHeaderButton metadata={metadata} theme={theme} />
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
						<TouchableOpacity activeOpacity={0.8} onPress={wakeUpAgent}>
							<MobileAgentAvatar state={avatarState} size={56} accentColor={theme.accent} borderColor={theme.border} errorColor={theme.accentRed} />
						</TouchableOpacity>
						<Text style={[styles.emptyTitle, { color: theme.text }]}>Vraag iets aan {health?.agentName || 'CreAI'}</Text>
						<Text style={[styles.emptySub, { color: theme.textMuted }]}>Dossiers, planning, Cafca bestellingen, NAS-bestanden of kennisbank.</Text>
						{threads.length > 0 && (
							<View style={[styles.promptsWrap, { marginBottom: 4 }]}>
								<Text style={{ fontSize: 10.5, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6, color: theme.textMuted, paddingHorizontal: 2 }}>Verder gaan met</Text>
								{threads.slice(0, 4).map((t) => (
									<TouchableOpacity
										key={t.id}
										activeOpacity={0.8}
										onPress={() => void handleLoadThread(t)}
										style={[
											styles.promptChip,
											{ backgroundColor: theme.foreground, borderColor: theme.border, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
										]}
									>
										<Text style={{ fontSize: 12, fontWeight: '700', color: theme.text, flex: 1 }} numberOfLines={1}>
											{t.title || 'Gesprek'}
										</Text>
										<Clock size={12} color={theme.textMuted} />
									</TouchableOpacity>
								))}
							</View>
						)}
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
					messages.map((msg, msgIdx) => {
						const isUser = msg.role === 'user';
						const isLatestAssistant = !isUser && msgIdx === messages.length - 1;
						const parsed = isUser ? { cleanContent: msg.content, actions: [] as MobileSuggestedAction[] } : extractMobileCreaActions(msg.content || '', msg.id);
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
									{!isUser &&
										Array.isArray(msg.toolCalls) &&
										msg.toolCalls.length > 0 &&
										(() => {
											const calls = msg.toolCalls!;
											const anyRunning = calls.some((tc) => tc.running);
											const failedCount = calls.filter((tc) => !tc.running && tc.ok === false).length;
											const lastRunning = [...calls].reverse().find((tc) => tc.running);
											const totalMs = calls.reduce((sum, tc) => sum + (typeof tc.durationMs === 'number' ? tc.durationMs : 0), 0);
											const durStr = totalMs > 0 ? (totalMs >= 1000 ? `${(totalMs / 1000).toFixed(1)}s` : `${totalMs}ms`) : '';
											const isExpanded = Boolean(expandedTools[msg.id]);
											const label = anyRunning
												? `${calls.length > 1 ? `${calls.length} stappen · ` : ''}${lastRunning?.name || 'tool'}...`
												: `${calls.length} ${calls.length === 1 ? 'stap' : 'stappen'}${failedCount > 0 ? ` · ${failedCount} mislukt` : ''}${durStr ? ` · ${durStr}` : ''}`;

											return (
												<View style={{ marginBottom: 6 }}>
													<TouchableOpacity
														activeOpacity={0.75}
														onPress={() => setExpandedTools((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))}
														style={[
															styles.toolPill,
															{
																alignSelf: 'flex-start',
																backgroundColor: theme.recessed,
																borderColor: anyRunning ? theme.accent : failedCount > 0 ? theme.accentRed : theme.border,
																paddingHorizontal: 8,
																paddingVertical: 4,
															},
														]}
													>
														{anyRunning ? (
															<ActivityIndicator size="small" color={theme.accent} />
														) : failedCount > 0 ? (
															<X size={11} color={theme.accentRed} />
														) : (
															<Check size={11} color={theme.accentGreen} />
														)}
														<Text style={{ fontSize: 10.5, fontWeight: '700', color: failedCount > 0 && !anyRunning ? theme.accentRed : theme.textMuted }}>{label}</Text>
														<View style={isExpanded ? { transform: [{ rotate: '180deg' }] } : undefined}>
															<ChevronDown size={11} color={theme.textMuted} />
														</View>
													</TouchableOpacity>
													{isExpanded && (
														<View
															style={{
																marginTop: 5,
																borderRadius: 8,
																borderWidth: 1,
																borderColor: theme.border,
																backgroundColor: theme.recessed,
																paddingHorizontal: 8,
																paddingVertical: 6,
																gap: 4,
															}}
														>
															{calls.map((tc, idx) => (
																<View key={`${tc.id}-${idx}`} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
																	<View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flex: 1 }}>
																		{tc.running ? (
																			<ActivityIndicator size="small" color={theme.accent} />
																		) : tc.ok === false ? (
																			<X size={10} color={theme.accentRed} />
																		) : (
																			<Check size={10} color={theme.accentGreen} />
																		)}
																		<Text style={{ fontSize: 10.5, color: theme.text, flex: 1 }} numberOfLines={2}>
																			{tc.running ? `${tc.name}...` : tc.summary || tc.name}
																		</Text>
																	</View>
																	{!tc.running && typeof tc.durationMs === 'number' && (
																		<Text style={{ fontSize: 9.5, color: theme.textMuted }}>{`${tc.durationMs}ms`}</Text>
																	)}
																</View>
															))}
														</View>
													)}
												</View>
											);
										})()}

									{parsed.cleanContent ? (
										isUser ? (
											<Text style={{ fontSize: 13.5, lineHeight: 20, color: theme.text }}>{parsed.cleanContent}</Text>
										) : (
											<MobileMarkdown content={parsed.cleanContent} theme={theme} textColor={msg.error ? theme.accentRed : theme.text} />
										)
									) : !isUser && isStreaming && isLatestAssistant ? (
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

									{!isUser && !(isStreaming && isLatestAssistant) && parsed.actions.length > 0 && (
										<View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
											{parsed.actions.map((act) => {
												const st = actionStates[act.id] || 'idle';
												const IconComp =
													act.type === 'open_dossier'
														? Folder
														: act.type === 'open_navigation'
															? Navigation
															: act.type === 'call_phone'
																? Phone
																: act.type === 'link_mail_to_dossier' || act.type === 'assign_mail_category' || act.type === 'reply_mail' || act.type === 'send_mail'
																	? Mail
																	: Calendar;
												return (
													<TouchableOpacity
														key={act.id}
														activeOpacity={0.8}
														disabled={st === 'running' || st === 'done'}
														onPress={() => void handleExecuteAction(act)}
														style={[
															styles.actionChip,
															{
																backgroundColor: st === 'done' ? theme.accentSoft : theme.recessed,
																borderColor: st === 'done' ? theme.accentBorder : st === 'error' ? theme.accentRed : theme.border,
															},
														]}
													>
														{st === 'running' ? (
															<ActivityIndicator size="small" color={theme.accent} />
														) : st === 'done' ? (
															<Check size={12} color={theme.accentGreen} />
														) : (
															<IconComp size={12} color={theme.accent} />
														)}
														<Text style={{ fontSize: 11.5, fontWeight: '700', color: st === 'done' ? theme.accent : theme.text }}>{act.label}</Text>
													</TouchableOpacity>
												);
											})}
										</View>
									)}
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

			{/* Slash command autocomplete */}
			{(() => {
				const trimmed = draft.trimStart();
				const m = trimmed.match(/^\/([a-z0-9_-]*)$/i);
				if (!m) return null;
				const prefix = m[1].toLowerCase();
				const matches = MOBILE_SLASH_COMMANDS.filter((item) => item.cmd.slice(1).startsWith(prefix));
				if (matches.length === 0) return null;
				return (
					<ScrollView
						style={{ maxHeight: 170, borderTopWidth: 1, borderTopColor: theme.border, backgroundColor: theme.foreground }}
						contentContainerStyle={{ paddingHorizontal: 10, paddingVertical: 6, gap: 4 }}
						keyboardShouldPersistTaps="handled"
					>
						{matches.map((item) => (
							<TouchableOpacity
								key={item.cmd}
								activeOpacity={0.75}
								onPress={() => setDraft(`${item.cmd} `)}
								style={{
									flexDirection: 'row',
									alignItems: 'center',
									gap: 8,
									paddingHorizontal: 10,
									paddingVertical: 7,
									borderRadius: 8,
									backgroundColor: theme.recessed,
								}}
							>
								<Text style={{ fontSize: 12, fontWeight: '800', color: theme.accent }}>{item.cmd}</Text>
								<Text style={{ fontSize: 11.5, color: theme.textMuted, flex: 1 }} numberOfLines={1}>
									{item.desc}
								</Text>
							</TouchableOpacity>
						))}
					</ScrollView>
				);
			})()}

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
					onChangeText={(next) => {
						wakeUpAgent();
						setDraft(next);
					}}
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
						<ScrollView style={{ maxHeight: 360 }}>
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
						</ScrollView>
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
	actionChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 6, borderRadius: 8, borderWidth: 1 },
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
