/** @format */

import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { getCachedMobileMetadata } from './metadata';

export const WERKBON_TIMER_NOTIFICATION_ID = 'crea_accent_active_werkbon_timer';
export const DAILY_WERKBON_REMINDER_ID = 'crea_accent_daily_werkbon_reminder';
export const WERKBON_TIMER_CATEGORY_RUNNING = 'WERKBON_TIMER_RUNNING';
export const WERKBON_TIMER_CATEGORY_PAUSED = 'WERKBON_TIMER_PAUSED';
export const WERKBON_ACTION_PAUSE = 'PAUSE_WERKBON';
export const WERKBON_ACTION_RESUME = 'RESUME_WERKBON';
export const WERKBON_ACTION_STOP = 'STOP_WERKBON';

let handlerConfigured = false;
let categoriesConfigured = false;
let channelsConfigured = false;
let lastNotifiedTimerSignature = '';
let notificationSyncQueue: Promise<void> = Promise.resolve();

const ANDROID_TIMER_ALERT_CHANNEL_ID = 'crea-accent-werkbon-timer-active';
const ANDROID_TIMER_SILENT_CHANNEL_ID = 'crea-accent-werkbon-timer-tick';

function ensureForegroundNotificationHandler(): void {
	if (handlerConfigured) return;
	try {
		Notifications.setNotificationHandler({
			handleNotification: async (notification: any) => {
				const reqId = notification?.request?.identifier;
				const dataType = notification?.request?.content?.data?.type;
				const isTimerNotif = reqId === WERKBON_TIMER_NOTIFICATION_ID || dataType === 'werkbon_timer';
				const isSilentUpdate = isTimerNotif || Boolean(notification?.request?.content?.data?.silentUpdate);
				return {
					shouldShowBanner: !isSilentUpdate,
					shouldShowList: true,
					shouldPlaySound: false,
					shouldSetBadge: false,
					priority: isTimerNotif ? Notifications.AndroidNotificationPriority.LOW : Notifications.AndroidNotificationPriority.DEFAULT,
				};
			},
		});
		handlerConfigured = true;
	} catch {}
}

// Register foreground handler immediately at module load time
ensureForegroundNotificationHandler();

export async function ensureWerkbonTimerNotificationCategories(): Promise<void> {
	if (categoriesConfigured) return;
	try {
		await Notifications.setNotificationCategoryAsync(WERKBON_TIMER_CATEGORY_RUNNING, [
			{
				identifier: WERKBON_ACTION_PAUSE,
				buttonTitle: 'Pauzeer',
				options: {
					opensAppToForeground: true,
				},
			},
			{
				identifier: WERKBON_ACTION_STOP,
				buttonTitle: 'Stop',
				options: {
					isDestructive: true,
					opensAppToForeground: true,
				},
			},
		]);

		await Notifications.setNotificationCategoryAsync(WERKBON_TIMER_CATEGORY_PAUSED, [
			{
				identifier: WERKBON_ACTION_RESUME,
				buttonTitle: 'Hervat',
				options: {
					opensAppToForeground: true,
				},
			},
			{
				identifier: WERKBON_ACTION_STOP,
				buttonTitle: 'Stop',
				options: {
					isDestructive: true,
					opensAppToForeground: true,
				},
			},
		]);

		categoriesConfigured = true;
	} catch {}
}

export interface MobileNotificationPayload {
	id?: string;
	title: string;
	body?: string;
	subtitle?: string;
	link?: string | null;
	silent?: boolean;
	urgency?: 'normal' | 'critical' | 'low';
	force?: boolean;
}

export async function configureMobileNotifications(): Promise<boolean> {
	ensureForegroundNotificationHandler();

	if (Platform.OS === 'android' && !channelsConfigured) {
		channelsConfigured = true;
		await Notifications.deleteNotificationChannelAsync('crea-accent-werkbon-timer').catch(() => {});
		await Notifications.setNotificationChannelAsync(ANDROID_TIMER_ALERT_CHANNEL_ID, {
			name: 'Actieve Werkbon Timer',
			importance: Notifications.AndroidImportance.LOW,
			lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
			sound: null,
			vibrationPattern: [0],
			enableVibrate: false,
			lightColor: '#a4b795',
			showBadge: false,
		}).catch(() => {});
		await Notifications.setNotificationChannelAsync(ANDROID_TIMER_SILENT_CHANNEL_ID, {
			name: 'Werkbon Timer Klok',
			importance: Notifications.AndroidImportance.LOW,
			lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
			sound: null,
			vibrationPattern: [0],
			lightColor: '#a4b795',
			enableVibrate: false,
			showBadge: false,
		}).catch(() => {});
		await Notifications.setNotificationChannelAsync('crea-accent-default', {
			name: 'Crea-Accent Studio',
			importance: Notifications.AndroidImportance.HIGH,
			vibrationPattern: [0, 200, 120, 200],
			lightColor: '#a4b795',
		}).catch(() => {});
		await Notifications.setNotificationChannelAsync('crea-accent-werkbon', {
			name: 'Werkbonnen & Planning',
			importance: Notifications.AndroidImportance.MAX,
			vibrationPattern: [0, 250, 150, 250],
			lightColor: '#a4b795',
		}).catch(() => {});
	}

	await ensureWerkbonTimerNotificationCategories();

	try {
		const existing = await Notifications.getPermissionsAsync();
		if (existing.granted || existing.status === 'granted' || (existing as any)?.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL) {
			return true;
		}

		const requested = await Notifications.requestPermissionsAsync({
			ios: {
				allowAlert: true,
				allowBadge: true,
				allowSound: true,
			},
		});
		return Boolean(requested.granted || requested.status === 'granted' || (requested as any)?.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL);
	} catch (err) {
		console.warn('[Notifications] Permission check warning:', (err as Error)?.message);
		return false;
	}
}

export async function syncPersistentWerkbonTimerNotification(
	timer: {
		eventId: string;
		subject: string;
		werkbonCode?: string;
		dossierName?: string;
		isPaused?: boolean;
		travelPhase?: string;
		distanceKm?: number;
		outboundTravelMinutes?: number;
	} | null,
	elapsedLabel = '00:00',
	options?: { silentUpdate?: boolean }
): Promise<void> {
	const run = async () => {
		try {
			if (!timer) {
				lastNotifiedTimerSignature = '';
				await Notifications.dismissNotificationAsync(WERKBON_TIMER_NOTIFICATION_ID).catch(() => {});
				await Notifications.cancelScheduledNotificationAsync(WERKBON_TIMER_NOTIFICATION_ID).catch(() => {});
				return;
			}

			const permitted = await configureMobileNotifications();

			const isPaused = Boolean(timer.isPaused);
			const phase = timer.travelPhase || 'outbound';
			const nextSignature = `${timer.eventId}:${isPaused ? 'paused' : 'running'}:${phase}`;
			const isStateTransition = nextSignature !== lastNotifiedTimerSignature;
			lastNotifiedTimerSignature = nextSignature;

			const isSilentUpdate = Boolean(options?.silentUpdate && !isStateTransition);
			const codeTag = (timer.werkbonCode || 'WERKBON').trim();
			const contextTag = timer.dossierName ? `${timer.subject} · ${timer.dossierName}` : timer.subject;
			const phaseLabel = phase === 'return_trip' ? 'TERUGRIT ACTIEF' : phase === 'on_site' ? 'OP WERF' : 'TIJDGEVOELIG';
			const subtitle = isPaused ? `GEPAUZEERD · ${codeTag}` : `${phaseLabel} · ${codeTag}`;
			const title = isPaused ? `Werkbon gepauzeerd · ${elapsedLabel}` : phase === 'return_trip' ? `Terugrit actief · ${elapsedLabel}` : `Je hebt een actieve werkbon · ${elapsedLabel}`;
			const travelSuffix =
				phase === 'on_site' && timer.distanceKm
					? ` (Heenrit ${timer.outboundTravelMinutes || 15} min · ${String(timer.distanceKm).replace('.', ',')} km in bon geboekt)`
					: phase === 'return_trip' && timer.distanceKm
						? ` (Terugrit gestart · ${String(timer.distanceKm).replace('.', ',')} km)`
						: '';
			const body = isPaused
				? `Sessie in [${codeTag}] voor [${contextTag}] staat op pauze. Tik hier om te hervatten of te stoppen.`
				: `Je hebt een actieve sessie in [${codeTag}] voor [${contextTag}]${travelSuffix}. Tik hier om te pauzeren of te stoppen.`;

			const targetChannelId = isSilentUpdate ? ANDROID_TIMER_SILENT_CHANNEL_ID : ANDROID_TIMER_ALERT_CHANNEL_ID;

			await Notifications.scheduleNotificationAsync({
				identifier: WERKBON_TIMER_NOTIFICATION_ID,
				content: {
					title,
					body,
					subtitle,
					sound: false,
					...(Platform.OS === 'ios' ? { interruptionLevel: 'passive' as any } : {}),
					priority: Notifications.AndroidNotificationPriority.LOW,
					sticky: true,
					autoDismiss: false,
					color: isPaused ? '#f59e0b' : '#a4b795',
					categoryIdentifier: isPaused ? WERKBON_TIMER_CATEGORY_PAUSED : WERKBON_TIMER_CATEGORY_RUNNING,
					data: {
						type: 'werkbon_timer',
						eventId: timer.eventId,
						isPaused,
						silentUpdate: true,
					},
				},
				trigger: Platform.OS === 'android' ? { channelId: ANDROID_TIMER_SILENT_CHANNEL_ID } : null,
			});
		} catch (err) {
			console.warn('[Notifications] syncPersistentWerkbonTimerNotification error:', (err as Error)?.message);
		}
	};

	notificationSyncQueue = notificationSyncQueue.then(run, run);
	return notificationSyncQueue;
}

export async function dispatchMobileNotification(payload: MobileNotificationPayload): Promise<boolean> {
	const meta = getCachedMobileMetadata();
	if (!payload.force && meta.pushNotifications === false) {
		return false;
	}

	try {
		const permitted = await configureMobileNotifications();
		if (!permitted) return false;

		await Notifications.scheduleNotificationAsync({
			content: {
				title: payload.title,
				body: payload.body || '',
				subtitle: payload.subtitle,
				sound: !payload.silent,
				data: {
					id: payload.id || `mobile-${Date.now()}`,
					link: payload.link || null,
				},
			},
			trigger: null,
		});
		return true;
	} catch {
		return false;
	}
}

export async function syncMobileBadgeCount(count: number): Promise<void> {
	try {
		const normalized = Math.max(0, Math.floor(Number(count) || 0));
		await Notifications.setBadgeCountAsync(normalized);
	} catch {}
}

export async function scheduleDailyWerkbonReminder(enabled: boolean): Promise<boolean> {
	try {
		await Notifications.cancelScheduledNotificationAsync(DAILY_WERKBON_REMINDER_ID).catch(() => {});
		for (const wd of [1, 2, 3, 4, 5, 6, 7]) {
			await Notifications.cancelScheduledNotificationAsync(`${DAILY_WERKBON_REMINDER_ID}_wd_${wd}`).catch(() => {});
		}
		const getAll = (Notifications as any)?.getAllScheduledNotificationsAsync;
		if (typeof getAll === 'function') {
			const existing = await getAll().catch(() => []);
			for (const item of Array.isArray(existing) ? existing : []) {
				const id = item?.identifier;
				const title = item?.content?.title;
				const link = item?.content?.data?.link;
				if (id && (String(id).startsWith(DAILY_WERKBON_REMINDER_ID) || title === 'Werkbonnen van vandaag nakijken' || link === 'crea-accent://home')) {
					await Notifications.cancelScheduledNotificationAsync(String(id)).catch(() => {});
				}
			}
		}
	} catch {}

	if (!enabled) return false;
	try {
		const permitted = await configureMobileNotifications();
		if (!permitted) return false;

		// Schedule strictly on weekdays (Mon=2 .. Fri=6) with fixed identifiers so launches never create duplicates
		for (const weekday of [2, 3, 4, 5, 6]) {
			await Notifications.scheduleNotificationAsync({
				identifier: `${DAILY_WERKBON_REMINDER_ID}_wd_${weekday}`,
				content: {
					title: 'Werkbonnen van vandaag nakijken',
					body: 'Vergeet niet om je gepresteerde uren en gebruikte materialen van vandaag in te vullen.',
					...(Platform.OS === 'ios' ? { sound: 'default' } : {}),
					data: { link: 'crea-accent://home' },
				},
				trigger: {
					type: (Notifications.SchedulableTriggerInputTypes as any).WEEKLY || 'weekly',
					weekday,
					hour: 16,
					minute: 45,
				} as any,
			});
		}
		return true;
	} catch {
		return false;
	}
}
