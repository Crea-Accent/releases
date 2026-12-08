/** @format */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { Linking, Platform } from 'react-native';
import { type StudioCalendarEvent, type StudioDossierSummary } from './api';
import { getCachedMobileMetadata, type NavigationAppPreference } from './metadata';

const GEOCODE_CACHE_STORAGE_KEY = 'crea_accent_mobile_geocode_cache_v1';

// Default fallback: Crea-Accent HQ (Kerkstraat 2, 2970 's-Gravenwezel)
export const CREA_ACCENT_HQ_COORDS = {
	lat: 51.2628,
	lon: 4.5612,
};

export interface GeoCoords {
	lat: number;
	lon: number;
	source: 'gps' | 'ip' | 'office';
}

export interface DrivingTimeEstimate {
	durationMinutes: number;
	distanceKm: number;
	shortLabel: string;
	detailLabel: string;
	destinationAddress: string;
}

const VIRTUAL_LOCATION_PATTERN = /^(?:microsoft\s*teams|teams|online|zoom|google\s*meet|skype|webex|telefoon|call|tbd|n\/a|-)$/i;

// Built-in Belgian / Flemish postal code + municipality fallback table (starting with 's-Gravenwezel / Schilde & Antwerp region)
const FLEMISH_TOWN_COORDS: Array<{ match: RegExp; lat: number; lon: number }> = [
	{ match: /\b(?:2970|gravenwezel|s-gravenwezel|'s-gravenwezel|schilde)\b/i, lat: 51.2628, lon: 4.5612 },
	{ match: /\b(?:2930|brasschaat)\b/i, lat: 51.2922, lon: 4.4914 },
	{ match: /\b(?:2900|schoten)\b/i, lat: 51.2519, lon: 4.5017 },
	{ match: /\b(?:2110|wijnegem)\b/i, lat: 51.2281, lon: 4.5161 },
	{ match: /\b(?:2960|brecht|sint-job|sint-lenaarts)\b/i, lat: 51.3497, lon: 4.6378 },
	{ match: /\b(?:2980|zoersel|halle-zoersel|sint-antonius)\b/i, lat: 51.2672, lon: 4.7128 },
	{ match: /\b(?:2950|kapellen)\b/i, lat: 51.3144, lon: 4.4322 },
	{ match: /\b(?:2920|kalmthout|heide)\b/i, lat: 51.3842, lon: 4.4753 },
	{ match: /\b(?:2910|essen)\b/i, lat: 51.4647, lon: 4.4692 },
	{ match: /\b(?:2990|wuustwezel|loenhout)\b/i, lat: 51.3911, lon: 4.5956 },
	{ match: /\b(?:2940|stabroek|hoevene)\b/i, lat: 51.3319, lon: 4.3711 },
	{ match: /\b(?:2390|malle|westmalle|oostmalle)\b/i, lat: 51.2994, lon: 4.6917 },
	{ match: /\b(?:2240|2242|2243|zandhoven|pulderbos|pulle|viersel)\b/i, lat: 51.2156, lon: 4.6611 },
	{ match: /\b(?:2520|ranst|oelegem|broechem|emblem)\b/i, lat: 51.1922, lon: 4.5614 },
	{ match: /\b(?:2160|wommelgem)\b/i, lat: 51.2039, lon: 4.5225 },
	{ match: /\b(?:2100|deurne)\b/i, lat: 51.2211, lon: 4.4653 },
	{ match: /\b(?:2170|merksem)\b/i, lat: 51.2456, lon: 4.4447 },
	{ match: /\b(?:2180|ekeren)\b/i, lat: 51.2781, lon: 4.4178 },
	{ match: /\b(?:2640|mortsel)\b/i, lat: 51.1703, lon: 4.4567 },
	{ match: /\b(?:2650|edegem)\b/i, lat: 51.1567, lon: 4.4453 },
	{ match: /\b(?:2530|boechout|vremde)\b/i, lat: 51.1603, lon: 4.4939 },
	{ match: /\b(?:2540|hove)\b/i, lat: 51.1544, lon: 4.4708 },
	{ match: /\b(?:2550|kontich|waarloos)\b/i, lat: 51.1347, lon: 4.4458 },
	{ match: /\b(?:2500|lier|koningshooikt)\b/i, lat: 51.1311, lon: 4.5703 },
	{ match: /\b(?:2300|turnhout)\b/i, lat: 51.3225, lon: 4.9447 },
	{ match: /\b(?:2310|rijkevorsel)\b/i, lat: 51.3489, lon: 4.7603 },
	{ match: /\b(?:2320|hoogstraten)\b/i, lat: 51.4008, lon: 4.7611 },
	{ match: /\b(?:2200|herentals)\b/i, lat: 51.1767, lon: 4.8325 },
	{ match: /\b(?:2000|2018|2020|2030|2050|2060|2600|2610|2660|antwerpen|berchem|wilrijk|hoboken|borgerhout)\b/i, lat: 51.2194, lon: 4.4025 },
	{ match: /\b(?:2800|mechelen)\b/i, lat: 51.0259, lon: 4.4775 },
	{ match: /\b(?:9100|sint-niklaas)\b/i, lat: 51.1651, lon: 4.1431 },
	{ match: /\b(?:9000|9030|9040|9050|gent|mariakerke|sint-amandsberg|gentbrugge|ledeberg)\b/i, lat: 51.0543, lon: 3.7174 },
	{ match: /\b(?:8300|8301|knokke|heist|duinbergen|westkapelle|ramskapelle)\b/i, lat: 51.3464, lon: 3.2867 },
	{ match: /\b(?:8000|8200|8310|brugge|sint-andries|sint-michiels|assebroek|sint-kruis)\b/i, lat: 51.2093, lon: 3.2247 },
	{ match: /\b(?:8400|oostende)\b/i, lat: 51.2154, lon: 2.9287 },
	{ match: /\b(?:8500|kortrijk)\b/i, lat: 50.8279, lon: 3.2649 },
	{ match: /\b(?:1000|1050|brussel|ixelles|elsene)\b/i, lat: 50.8503, lon: 4.3517 },
	{ match: /\b(?:3000|leuven)\b/i, lat: 50.8798, lon: 4.7005 },
	{ match: /\b(?:3500|hasselt)\b/i, lat: 50.9307, lon: 5.3325 },
];

let cachedUserCoords: { coords: GeoCoords; timestampMs: number } | null = null;
const memoryGeocodeCache = new Map<string, { lat: number; lon: number }>();
const memoryReverseGeocodeCache = new Map<string, string>();
const memoryRouteCache = new Map<string, DrivingTimeEstimate>();
let storageCacheLoaded = false;

async function ensureGeocodeStorageLoaded(): Promise<void> {
	if (storageCacheLoaded) return;
	storageCacheLoaded = true;
	try {
		const raw = await AsyncStorage.getItem(GEOCODE_CACHE_STORAGE_KEY);
		if (!raw) return;
		const parsed = JSON.parse(raw) as Record<string, { lat: number; lon: number }>;
		for (const [key, val] of Object.entries(parsed)) {
			if (val && typeof val.lat === 'number' && typeof val.lon === 'number') {
				memoryGeocodeCache.set(key, val);
			}
		}
	} catch {}
}

async function persistGeocodeCache(): Promise<void> {
	try {
		const obj: Record<string, { lat: number; lon: number }> = {};
		for (const [k, v] of memoryGeocodeCache.entries()) {
			obj[k] = v;
		}
		await AsyncStorage.setItem(GEOCODE_CACHE_STORAGE_KEY, JSON.stringify(obj));
	} catch {}
}

export function getEffectiveEventLocation(ev: StudioCalendarEvent, dossiers?: StudioDossierSummary[]): string {
	const direct = (ev.location || '').trim();
	if (direct && !VIRTUAL_LOCATION_PATTERN.test(direct)) {
		return direct;
	}
	const linkedDossierId = ev.linkedTargets?.[0]?.dossierId;
	if (linkedDossierId && dossiers && dossiers.length > 0) {
		const found = dossiers.find((d) => d.id === linkedDossierId);
		const dossierAddr = (found?.address || '').trim();
		if (dossierAddr && !VIRTUAL_LOCATION_PATTERN.test(dossierAddr)) {
			return dossierAddr;
		}
	}
	return '';
}

export function shouldShowDrivingTimeForEvent(ev: StudioCalendarEvent, dossiers?: StudioDossierSummary[]): boolean {
	const loc = getEffectiveEventLocation(ev, dossiers);
	if (!loc) return false;
	const isRelevantType = ev.eventType === 'afspraak' || ev.eventType === 'werkbon' || Boolean(ev.werkbon?.isWerkbon) || Boolean(ev.location?.trim());
	return isRelevantType;
}

export async function getUserCurrentCoords(forceRefresh = false): Promise<GeoCoords> {
	if (!forceRefresh && cachedUserCoords && cachedUserCoords.coords.source === 'gps' && Date.now() - cachedUserCoords.timestampMs < 60000) {
		return cachedUserCoords.coords;
	}

	// 1. Try expo-location (works in Expo Go & standalone Android/iOS builds)
	try {
		let perm = await Location.getForegroundPermissionsAsync();
		if (perm.status !== 'granted' && perm.canAskAgain !== false) {
			perm = await Location.requestForegroundPermissionsAsync();
		}
		if (perm.status === 'granted') {
			const livePos = await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000))]);
			if (livePos?.coords && typeof livePos.coords.latitude === 'number') {
				const coords: GeoCoords = {
					lat: livePos.coords.latitude,
					lon: livePos.coords.longitude,
					source: 'gps',
				};
				cachedUserCoords = { coords, timestampMs: Date.now() };
				return coords;
			}

			const lastKnown = await Location.getLastKnownPositionAsync({ maxAge: 600000 });
			if (lastKnown?.coords && typeof lastKnown.coords.latitude === 'number') {
				const coords: GeoCoords = {
					lat: lastKnown.coords.latitude,
					lon: lastKnown.coords.longitude,
					source: 'gps',
				};
				cachedUserCoords = { coords, timestampMs: Date.now() };
				return coords;
			}
		}
	} catch {}

	// 2. Try standard navigator.geolocation fallback
	try {
		const navGeo = (globalThis as any)?.navigator?.geolocation;
		if (navGeo && typeof navGeo.getCurrentPosition === 'function') {
			const pos = await new Promise<{ lat: number; lon: number } | null>((resolve) => {
				const timer = setTimeout(() => resolve(null), 4000);
				navGeo.getCurrentPosition(
					(p: any) => {
						clearTimeout(timer);
						if (p?.coords && typeof p.coords.latitude === 'number') {
							resolve({ lat: p.coords.latitude, lon: p.coords.longitude });
						} else {
							resolve(null);
						}
					},
					() => {
						clearTimeout(timer);
						resolve(null);
					},
					{ enableHighAccuracy: false, timeout: 3800, maximumAge: 60000 }
				);
			});
			if (pos) {
				const coords: GeoCoords = { lat: pos.lat, lon: pos.lon, source: 'gps' };
				cachedUserCoords = { coords, timestampMs: Date.now() };
				return coords;
			}
		}
	} catch {}

	// 3. Fallback to Crea-Accent HQ (never cache office fallback so next GPS attempt can succeed)
	return {
		lat: CREA_ACCENT_HQ_COORDS.lat,
		lon: CREA_ACCENT_HQ_COORDS.lon,
		source: 'office',
	};
}

function normalizeAddressKey(address: string): string {
	return address.trim().toLowerCase().replace(/\s+/g, ' ');
}

function matchFallbackFlemishCoords(address: string): { lat: number; lon: number } | null {
	for (const entry of FLEMISH_TOWN_COORDS) {
		if (entry.match.test(address)) {
			return { lat: entry.lat, lon: entry.lon };
		}
	}
	return null;
}

export async function geocodeAddress(address: string): Promise<{ lat: number; lon: number } | null> {
	const clean = address.trim();
	if (!clean || VIRTUAL_LOCATION_PATTERN.test(clean)) return null;

	await ensureGeocodeStorageLoaded();
	const key = normalizeAddressKey(clean);
	const cached = memoryGeocodeCache.get(key);
	if (cached) return cached;

	// 1. Photon Komoot OSM Geocoder (fast, no API key required)
	try {
		const queryWithCountry = /\b(?:belgi[eë]|belgium|nederland|netherlands)\b/i.test(clean) ? clean : `${clean}, België`;
		const ctrl = new AbortController();
		const timer = setTimeout(() => ctrl.abort(), 2800);
		const res = await fetch(`https://photon.komoot.io/api/?limit=1&lang=nl&q=${encodeURIComponent(queryWithCountry)}`, {
			signal: ctrl.signal,
		});
		clearTimeout(timer);
		if (res.ok) {
			const data = await res.json();
			const coords = data?.features?.[0]?.geometry?.coordinates;
			if (Array.isArray(coords) && coords.length >= 2 && typeof coords[0] === 'number' && typeof coords[1] === 'number') {
				const result = { lat: coords[1], lon: coords[0] };
				memoryGeocodeCache.set(key, result);
				void persistGeocodeCache();
				return result;
			}
		}
	} catch {}

	// 2. OpenStreetMap Nominatim fallback
	try {
		const ctrl = new AbortController();
		const timer = setTimeout(() => ctrl.abort(), 2800);
		const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=be,nl&q=${encodeURIComponent(clean)}`, {
			headers: { Accept: 'application/json' },
			signal: ctrl.signal,
		});
		clearTimeout(timer);
		if (res.ok) {
			const data = await res.json();
			const first = Array.isArray(data) ? data[0] : null;
			const lat = Number(first?.lat);
			const lon = Number(first?.lon);
			if (Number.isFinite(lat) && Number.isFinite(lon)) {
				const result = { lat, lon };
				memoryGeocodeCache.set(key, result);
				void persistGeocodeCache();
				return result;
			}
		}
	} catch {}

	// 3. Offline Flemish / Belgian town & postal code lookup
	const localMatch = matchFallbackFlemishCoords(clean);
	if (localMatch) {
		memoryGeocodeCache.set(key, localMatch);
		return localMatch;
	}

	return null;
}

export function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
	const toRad = (deg: number) => (deg * Math.PI) / 180;
	const R = 6371;
	const dLat = toRad(lat2 - lat1);
	const dLon = toRad(lon2 - lon1);
	const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
	const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
	return R * c;
}

export function formatDrivingMinutes(mins: number): string {
	const rounded = Math.max(1, Math.round(mins));
	if (rounded < 60) {
		return `${rounded} min rijden`;
	}
	const hrs = Math.floor(rounded / 60);
	const rem = rounded % 60;
	return rem > 0 ? `${hrs} u ${rem} min rijden` : `${hrs} u rijden`;
}

const HIGH_TRAFFIC_CORRIDOR_PATTERN =
	/\b(?:2000|2018|2020|2030|2050|2060|2100|2140|2170|2600|2610|2660|antwerpen|berchem|borgerhout|merksem|deurne|linkeroever|hoboken|wilrijk|mechelen|brussel|gent|knokke|brugge|oostende|leuven|hasselt)\b/i;

export function applyTrafficFactorToDrivingMinutes(baseMinutes: number, distanceKm: number, destinationAddress = '', atDate: Date = new Date()): { durationMinutes: number; trafficNote: string } {
	const day = atDate.getDay();
	const isWeekday = day >= 1 && day <= 5;
	const totalMinsOfDay = atDate.getHours() * 60 + atDate.getMinutes();
	const isMorningRush = isWeekday && totalMinsOfDay >= 6 * 60 + 45 && totalMinsOfDay <= 9 * 60 + 30;
	const isEveningRush = isWeekday && totalMinsOfDay >= 15 * 60 + 30 && totalMinsOfDay <= 18 * 60 + 45;
	const isDaytimeTraffic = isWeekday && totalMinsOfDay > 9 * 60 + 30 && totalMinsOfDay < 15 * 60 + 30;
	const isRingOrHighwayCorridor = distanceKm >= 11 || HIGH_TRAFFIC_CORRIDOR_PATTERN.test(destinationAddress);

	let multiplier = 1.12;
	let extraStopMins = 2;
	let trafficNote = 'incl. normaal verkeer';

	if (isMorningRush) {
		multiplier = isRingOrHighwayCorridor ? 1.38 : 1.24;
		extraStopMins = isRingOrHighwayCorridor ? 5 : 3;
		trafficNote = 'incl. ochtendspits';
	} else if (isEveningRush) {
		multiplier = isRingOrHighwayCorridor ? 1.42 : 1.26;
		extraStopMins = isRingOrHighwayCorridor ? 6 : 3;
		trafficNote = 'incl. avondspits';
	} else if (isDaytimeTraffic) {
		multiplier = isRingOrHighwayCorridor ? 1.2 : 1.15;
		extraStopMins = 2;
		trafficNote = 'incl. dagverkeer';
	}

	const adjusted = Math.max(2, Math.round(baseMinutes * multiplier + extraStopMins));
	return { durationMinutes: adjusted, trafficNote };
}

export async function getDrivingEstimateToAddress(origin: GeoCoords, destinationAddress: string, atDate: Date = new Date()): Promise<DrivingTimeEstimate | null> {
	const clean = destinationAddress.trim();
	if (!clean || VIRTUAL_LOCATION_PATTERN.test(clean)) return null;

	const hourBucket = `${atDate.getDay()}-${atDate.getHours()}`;
	const routeCacheKey = `${origin.lat.toFixed(3)},${origin.lon.toFixed(3)}->${normalizeAddressKey(clean)}@${hourBucket}`;
	const cachedRoute = memoryRouteCache.get(routeCacheKey);
	if (cachedRoute) return cachedRoute;

	const dest = await geocodeAddress(clean);
	if (!dest) return null;

	let baseDurationMinutes = 0;
	let distanceKm = 0;

	// 1. Try OSRM road driving route calculation (free-flow base duration)
	try {
		const ctrl = new AbortController();
		const timer = setTimeout(() => ctrl.abort(), 2500);
		const url = `https://router.project-osrm.org/route/v1/driving/${origin.lon},${origin.lat};${dest.lon},${dest.lat}?overview=false`;
		const res = await fetch(url, { signal: ctrl.signal });
		clearTimeout(timer);
		if (res.ok) {
			const data = await res.json();
			const route = data?.routes?.[0];
			if (route && typeof route.duration === 'number' && typeof route.distance === 'number') {
				baseDurationMinutes = Math.max(2, Math.round(route.duration / 60));
				distanceKm = Math.max(0.2, Math.round((route.distance / 1000) * 10) / 10);
			}
		}
	} catch {}

	// 2. Fallback to Haversine road-adjusted driving calculation if OSRM is unreachable
	if (baseDurationMinutes <= 0) {
		const straightKm = haversineDistanceKm(origin.lat, origin.lon, dest.lat, dest.lon);
		const roadKm = Math.max(0.4, straightKm * 1.28);
		distanceKm = Math.round(roadKm * 10) / 10;
		const avgSpeedKmh = roadKm < 8 ? 38 : roadKm < 25 ? 54 : 76;
		baseDurationMinutes = Math.max(2, Math.round((roadKm / avgSpeedKmh) * 60) + 1);
	}

	// 3. Apply realistic traffic & rush-hour factor (Antwerp Ring / E19 / E313 / urban intersections)
	const { durationMinutes } = applyTrafficFactorToDrivingMinutes(baseDurationMinutes, distanceKm, clean, atDate);

	const shortLabel = formatDrivingMinutes(durationMinutes);
	const kmFormatted = String(distanceKm).replace('.', ',');
	const detailLabel = `${shortLabel} · ${kmFormatted} km`;

	const estimate: DrivingTimeEstimate = {
		durationMinutes,
		distanceKm,
		shortLabel,
		detailLabel,
		destinationAddress: clean,
	};

	memoryRouteCache.set(routeCacheKey, estimate);
	return estimate;
}

export async function getOfficeDrivingEstimateToAddress(destinationAddress: string, atDate: Date = new Date()): Promise<DrivingTimeEstimate | null> {
	return getDrivingEstimateToAddress(
		{
			lat: CREA_ACCENT_HQ_COORDS.lat,
			lon: CREA_ACCENT_HQ_COORDS.lon,
			source: 'office',
		},
		destinationAddress,
		atDate
	);
}

export function openDrivingNavigation(destinationAddress: string, overrideApp?: NavigationAppPreference): void {
	const clean = destinationAddress.trim();
	if (!clean) return;
	const encoded = encodeURIComponent(clean);
	const pref = overrideApp || getCachedMobileMetadata().navigationApp || 'auto';
	const effective = pref === 'auto' ? (Platform.OS === 'ios' ? 'apple' : 'google') : pref;

	if (effective === 'waze') {
		const wazeNative = `waze://?q=${encoded}&navigate=yes`;
		const wazeWeb = `https://waze.com/ul?q=${encoded}&navigate=yes`;
		void Linking.canOpenURL(wazeNative)
			.then((can) => Linking.openURL(can ? wazeNative : wazeWeb))
			.catch(() => Linking.openURL(wazeWeb).catch(() => {}));
		return;
	}

	if (effective === 'google') {
		if (Platform.OS === 'ios') {
			const googleNative = `comgooglemaps://?daddr=${encoded}&directionsmode=driving`;
			const googleWeb = `https://www.google.com/maps/dir/?api=1&destination=${encoded}&travelmode=driving`;
			void Linking.canOpenURL(googleNative)
				.then((can) => Linking.openURL(can ? googleNative : googleWeb))
				.catch(() => Linking.openURL(googleWeb).catch(() => {}));
			return;
		}
		void Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${encoded}&travelmode=driving`).catch(() => {});
		return;
	}

	const appleUrl = `http://maps.apple.com/?daddr=${encoded}&dirflg=d`;
	void Linking.openURL(appleUrl).catch(() => {});
}

const navigationPickerListeners = new Set<(address: string) => void>();

export function subscribeNavigationAppPicker(listener: (address: string) => void): () => void {
	navigationPickerListeners.add(listener);
	return () => {
		navigationPickerListeners.delete(listener);
	};
}

export function openNavigationAppPicker(destinationAddress: string): void {
	const clean = destinationAddress.trim();
	if (!clean) return;
	if (navigationPickerListeners.size === 0) {
		openDrivingNavigation(clean);
		return;
	}
	for (const listener of navigationPickerListeners) {
		listener(clean);
	}
}

export async function getUserCurrentAddress(forceRefresh = false): Promise<string> {
	const coords = await getUserCurrentCoords(forceRefresh);
	const distToHqKm = haversineDistanceKm(coords.lat, coords.lon, CREA_ACCENT_HQ_COORDS.lat, CREA_ACCENT_HQ_COORDS.lon);
	const isNearOffice = distToHqKm <= 0.18;

	if (coords.source === 'office') {
		return "Kerkstraat 2, 2970 's-Gravenwezel (Kantoor)";
	}

	const cacheKey = `${coords.lat.toFixed(4)},${coords.lon.toFixed(4)}`;
	const cached = memoryReverseGeocodeCache.get(cacheKey);
	if (cached) return cached;

	// 1. Try native expo-location reverseGeocodeAsync
	try {
		const list = await Promise.race([Location.reverseGeocodeAsync({ latitude: coords.lat, longitude: coords.lon }), new Promise<null>((resolve) => setTimeout(() => resolve(null), 2200))]);
		const first = Array.isArray(list) ? list[0] : null;
		if (first) {
			const streetPart = [first.street || first.name || '', first.streetNumber || ''].filter(Boolean).join(' ').trim();
			const cityPart = [first.postalCode || '', first.city || first.subregion || first.district || ''].filter(Boolean).join(' ').trim();
			const combined = [streetPart, cityPart].filter(Boolean).join(', ');
			if (combined) {
				const finalLabel = isNearOffice && !/kantoor/i.test(combined) ? `${combined} (Kantoor)` : combined;
				memoryReverseGeocodeCache.set(cacheKey, finalLabel);
				return finalLabel;
			}
		}
	} catch {}

	// 2. Try Photon Komoot reverse geocoder
	try {
		const ctrl = new AbortController();
		const timer = setTimeout(() => ctrl.abort(), 2500);
		const res = await fetch(`https://photon.komoot.io/reverse?lon=${coords.lon}&lat=${coords.lat}&lang=nl`, {
			signal: ctrl.signal,
		});
		clearTimeout(timer);
		if (res.ok) {
			const data = await res.json();
			const props = data?.features?.[0]?.properties;
			if (props) {
				const streetPart = props.street ? `${props.street}${props.housenumber ? ` ${props.housenumber}` : ''}` : props.name || '';
				const cityPart = [props.postcode || '', props.city || props.locality || props.district || ''].filter(Boolean).join(' ').trim();
				const combined = [streetPart, cityPart].filter(Boolean).join(', ');
				if (combined) {
					const finalLabel = isNearOffice && !/kantoor/i.test(combined) ? `${combined} (Kantoor)` : combined;
					memoryReverseGeocodeCache.set(cacheKey, finalLabel);
					return finalLabel;
				}
			}
		}
	} catch {}

	// 3. Try OpenStreetMap Nominatim reverse geocoder
	try {
		const ctrl = new AbortController();
		const timer = setTimeout(() => ctrl.abort(), 2500);
		const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${coords.lat}&lon=${coords.lon}&accept-language=nl`, {
			headers: { Accept: 'application/json' },
			signal: ctrl.signal,
		});
		clearTimeout(timer);
		if (res.ok) {
			const data = await res.json();
			const addr = data?.address;
			if (addr) {
				const streetPart = addr.road ? `${addr.road}${addr.house_number ? ` ${addr.house_number}` : ''}` : addr.pedestrian || addr.suburb || '';
				const cityPart = [addr.postcode || '', addr.city || addr.town || addr.village || addr.municipality || ''].filter(Boolean).join(' ').trim();
				const combined = [streetPart, cityPart].filter(Boolean).join(', ');
				if (combined) {
					const finalLabel = isNearOffice && !/kantoor/i.test(combined) ? `${combined} (Kantoor)` : combined;
					memoryReverseGeocodeCache.set(cacheKey, finalLabel);
					return finalLabel;
				}
			}
		}
	} catch {}

	if (isNearOffice) {
		return "Kerkstraat 2, 2970 's-Gravenwezel (Kantoor)";
	}

	return `${coords.lat.toFixed(4)}, ${coords.lon.toFixed(4)}`;
}
