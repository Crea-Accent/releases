/** @format */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { flushCalendarOfflineQueue, syncActiveWerkbonTimerToServer, updateCalendarItem } from './api';
import { type ActiveWerkbonTimer, loadActiveWerkbonTimer, saveActiveWerkbonTimer } from './components/WerkbonTimerModals';
import { geocodeAddress, getOfficeDrivingEstimateToAddress, haversineDistanceKm } from './location';

export const BACKGROUND_LOCATION_TASK = 'CREA_ACCENT_BACKGROUND_WERKBON_LOCATION_V1';
const BG_CONTEXT_STORAGE_KEY = '@crea_accent_mobile_bg_context_v1';
const LAST_BG_COORDS_STORAGE_KEY = '@crea_accent_mobile_last_bg_coords_v1';

export interface BackgroundTrackingContext {
	userKey: string;
	userId: string;
	userEmail: string;
	userName: string;
	domain: string;
}

export async function saveBackgroundTrackingContext(ctx: BackgroundTrackingContext | null): Promise<void> {
	try {
		if (!ctx || !ctx.userKey) {
			await AsyncStorage.removeItem(BG_CONTEXT_STORAGE_KEY);
		} else {
			await AsyncStorage.setItem(BG_CONTEXT_STORAGE_KEY, JSON.stringify(ctx));
		}
	} catch {}
}

export async function loadLastBackgroundCoords(): Promise<{ lat: number; lon: number; ts: number } | null> {
	try {
		const raw = await AsyncStorage.getItem(LAST_BG_COORDS_STORAGE_KEY);
		if (!raw) return null;
		const parsed = JSON.parse(raw);
		if (typeof parsed?.lat === 'number' && typeof parsed?.lon === 'number') {
			return parsed;
		}
	} catch {}
	return null;
}

// Register top-level background location task so Android & iOS can wake and run GPS tracking even when the app is backgrounded or closed
TaskManager.defineTask(BACKGROUND_LOCATION_TASK, async ({ data, error }: any) => {
	if (error) return;
	const locations = data?.locations;
	if (!Array.isArray(locations) || locations.length === 0) return;

	const latest = locations[locations.length - 1];
	const lat = Number(latest?.coords?.latitude);
	const lon = Number(latest?.coords?.longitude);
	if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

	const nowMs = Date.now();
	await AsyncStorage.setItem(LAST_BG_COORDS_STORAGE_KEY, JSON.stringify({ lat, lon, ts: nowMs })).catch(() => {});

	try {
		const ctxRaw = await AsyncStorage.getItem(BG_CONTEXT_STORAGE_KEY);
		if (!ctxRaw) return;
		const ctx = JSON.parse(ctxRaw) as BackgroundTrackingContext;
		if (!ctx?.userKey) return;

		// Opportunistically flush any pending offline calendar mutations while running in background
		void flushCalendarOfflineQueue(ctx.domain).catch(() => {});

		const cur = await loadActiveWerkbonTimer(ctx.userKey);
		if (!cur || cur.isPaused) return;

		let targetLat = cur.targetLat;
		let targetLon = cur.targetLon;
		if ((typeof targetLat !== 'number' || typeof targetLon !== 'number') && cur.locationAddress) {
			const geo = await geocodeAddress(cur.locationAddress).catch(() => null);
			if (geo) {
				targetLat = geo.lat;
				targetLon = geo.lon;
				const withGeo: ActiveWerkbonTimer = { ...cur, targetLat, targetLon };
				await saveActiveWerkbonTimer(withGeo, ctx.userKey);
			}
		}

		if (typeof targetLat !== 'number' || typeof targetLon !== 'number') return;

		const distKm = haversineDistanceKm(lat, lon, targetLat, targetLon);
		const DWELL_MS = 2 * 60 * 1000;

		if (cur.travelPhase !== 'on_site' && cur.travelPhase !== 'return_trip') {
			if (distKm <= 0.4) {
				if (!cur.onSiteSinceCandidateMs) {
					await saveActiveWerkbonTimer({ ...cur, targetLat, targetLon, onSiteSinceCandidateMs: nowMs }, ctx.userKey);
				} else if (nowMs - cur.onSiteSinceCandidateMs >= DWELL_MS) {
					const officeEst = cur.locationAddress ? await getOfficeDrivingEstimateToAddress(cur.locationAddress, new Date(nowMs)).catch(() => null) : null;
					const distanceKm = Math.max(0, Number(cur.distanceKm || officeEst?.distanceKm || 0));
					const travelMins = Math.max(1, cur.outboundTravelMinutes || officeEst?.durationMinutes || 15);
					const nextTimer: ActiveWerkbonTimer = {
						...cur,
						targetLat,
						targetLon,
						travelPhase: 'on_site',
						arrivedOnSiteAtMs: nowMs,
						onSiteSinceCandidateMs: undefined,
						offSiteSinceCandidateMs: undefined,
						outboundTravelMinutes: travelMins,
						distanceKm: distanceKm > 0 ? distanceKm : cur.distanceKm,
					};
					await saveActiveWerkbonTimer(nextTimer, ctx.userKey);
					await syncActiveWerkbonTimerToServer(ctx.userEmail || ctx.userId, nextTimer, ctx.domain);
					if (nextTimer.isWerkbon !== false && (nextTimer.isWerkbon || Boolean(nextTimer.werkbonCode))) {
						await updateCalendarItem(
							{
								eventId: nextTimer.eventId,
								graphEventId: nextTimer.graphEventId,
								userId: ctx.userEmail || ctx.userId,
								eventType: 'werkbon',
								syncToOutlook: false,
								werkbon: {
									isWerkbon: true,
									...(nextTimer.werkbonCode ? { code: nextTimer.werkbonCode } : {}),
									status: 'in_progress',
									...(nextTimer.distanceKm ? { distanceKm: nextTimer.distanceKm } : {}),
									outboundTravelMinutes: travelMins,
									travelPhase: 'on_site',
									arrivedOnSiteAt: new Date(nowMs).toISOString(),
									memberSession: {
										userId: ctx.userId || ctx.userEmail,
										userName: ctx.userName,
										userEmail: ctx.userEmail,
										travelPhase: 'on_site',
										startedAt: new Date(nextTimer.startedAtMs).toISOString(),
										arrivedOnSiteAt: new Date(nowMs).toISOString(),
										outboundTravelMinutes: travelMins,
										distanceKm: nextTimer.distanceKm,
										isPaused: false,
										updatedAt: new Date(nowMs).toISOString(),
									},
								},
							},
							ctx.domain
						).catch(() => {});
					}
				}
			} else if (cur.onSiteSinceCandidateMs) {
				await saveActiveWerkbonTimer({ ...cur, onSiteSinceCandidateMs: undefined }, ctx.userKey);
			}
			return;
		}

		if (cur.travelPhase === 'on_site') {
			if (distKm >= 0.35) {
				if (!cur.offSiteSinceCandidateMs) {
					await saveActiveWerkbonTimer({ ...cur, offSiteSinceCandidateMs: nowMs }, ctx.userKey);
				} else if (nowMs - cur.offSiteSinceCandidateMs >= DWELL_MS) {
					const officeEst = cur.locationAddress ? await getOfficeDrivingEstimateToAddress(cur.locationAddress, new Date(nowMs)).catch(() => null) : null;
					const outboundMins = Math.max(1, cur.outboundTravelMinutes || officeEst?.durationMinutes || 15);
					const returnMins = Math.max(1, officeEst?.durationMinutes || outboundMins);
					const nextTimer: ActiveWerkbonTimer = {
						...cur,
						travelPhase: 'return_trip',
						returnTripStartedAtMs: nowMs,
						offSiteSinceCandidateMs: undefined,
						outboundTravelMinutes: outboundMins,
						returnTravelMinutes: returnMins,
					};
					await saveActiveWerkbonTimer(nextTimer, ctx.userKey);
					await syncActiveWerkbonTimerToServer(ctx.userEmail || ctx.userId, nextTimer, ctx.domain);
					if (nextTimer.isWerkbon !== false && (nextTimer.isWerkbon || Boolean(nextTimer.werkbonCode))) {
						await updateCalendarItem(
							{
								eventId: nextTimer.eventId,
								graphEventId: nextTimer.graphEventId,
								userId: ctx.userEmail || ctx.userId,
								eventType: 'werkbon',
								syncToOutlook: false,
								werkbon: {
									isWerkbon: true,
									...(nextTimer.werkbonCode ? { code: nextTimer.werkbonCode } : {}),
									status: 'in_progress',
									...(nextTimer.distanceKm ? { distanceKm: nextTimer.distanceKm } : {}),
									outboundTravelMinutes: outboundMins,
									returnTravelMinutes: returnMins,
									travelPhase: 'return_trip',
									arrivedOnSiteAt: nextTimer.arrivedOnSiteAtMs ? new Date(nextTimer.arrivedOnSiteAtMs).toISOString() : undefined,
									returnTripStartedAt: new Date(nowMs).toISOString(),
									memberSession: {
										userId: ctx.userId || ctx.userEmail,
										userName: ctx.userName,
										userEmail: ctx.userEmail,
										travelPhase: 'return_trip',
										startedAt: new Date(nextTimer.startedAtMs).toISOString(),
										arrivedOnSiteAt: nextTimer.arrivedOnSiteAtMs ? new Date(nextTimer.arrivedOnSiteAtMs).toISOString() : undefined,
										returnTripStartedAt: new Date(nowMs).toISOString(),
										outboundTravelMinutes: outboundMins,
										returnTravelMinutes: returnMins,
										distanceKm: nextTimer.distanceKm,
										isPaused: false,
										updatedAt: new Date(nowMs).toISOString(),
									},
								},
							},
							ctx.domain
						).catch(() => {});
					}
				}
			} else if (cur.offSiteSinceCandidateMs) {
				await saveActiveWerkbonTimer({ ...cur, offSiteSinceCandidateMs: undefined }, ctx.userKey);
			}
		}
	} catch {}
});

export async function ensureAlwaysOnBackgroundLocationTracking(ctx: BackgroundTrackingContext): Promise<{ active: boolean; backgroundGranted: boolean }> {
	await saveBackgroundTrackingContext(ctx);
	if (Platform.OS === 'web') return { active: false, backgroundGranted: false };

	try {
		const fg = await Location.requestForegroundPermissionsAsync();
		if (fg.status !== 'granted') {
			return { active: false, backgroundGranted: false };
		}

		const bg = await Location.requestBackgroundPermissionsAsync();
		if (bg.status !== 'granted') {
			return { active: false, backgroundGranted: false };
		}

		const alreadyStarted = await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK).catch(() => false);
		if (!alreadyStarted) {
			await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, {
				accuracy: Location.Accuracy.Balanced,
				timeInterval: 30000,
				distanceInterval: 50,
				deferredUpdatesInterval: 30000,
				pausesUpdatesAutomatically: false,
				showsBackgroundLocationIndicator: true,
				foregroundService: {
					notificationTitle: 'Crea-Accent Werftracking actief',
					notificationBody: 'Locatie en werkbon-aanwezigheid blijven op de achtergrond actief.',
					notificationColor: '#a4b795',
				},
			});
		}

		return { active: true, backgroundGranted: true };
	} catch {
		return { active: false, backgroundGranted: false };
	}
}

export async function stopAlwaysOnBackgroundLocationTracking(): Promise<void> {
	await saveBackgroundTrackingContext(null);
	if (Platform.OS === 'web') return;
	try {
		const started = await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK).catch(() => false);
		if (started) {
			await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
		}
	} catch {}
}
