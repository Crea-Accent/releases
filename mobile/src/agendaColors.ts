/** @format */

import { type MobileThemePalette } from './theme';

export interface MobilePlanningTypeInput {
	id: string;
	label?: string;
	color?: string;
}

export interface MobileAgendaTypeConfig {
	id: string;
	label: string;
	colorKey: string;
	hexColor?: string;
}

const PALETTE_HEX_MAP: Record<string, string> = {
	accent: 'accent',
	amber: '#f59e0b',
	sky: '#0ea5e9',
	orange: '#f97316',
	violet: '#8b5cf6',
	emerald: '#10b981',
	rose: '#f43f5e',
	indigo: '#6366f1',
	muted: '#64748b',
};

const HEX_TO_PALETTE_KEY: Record<string, string> = {
	'#a4b795': 'accent',
	'#f59e0b': 'amber',
	'#0ea5e9': 'sky',
	'#f97316': 'orange',
	'#8b5cf6': 'violet',
	'#10b981': 'emerald',
	'#f43f5e': 'rose',
	'#6366f1': 'indigo',
	'#64748b': 'muted',
};

const DEFAULT_TYPES: MobileAgendaTypeConfig[] = [
	{ id: 'bespreking', label: 'Afspraak', colorKey: 'sky' },
	{ id: 'algemeen', label: 'Algemeen', colorKey: 'muted' },
	{ id: 'call', label: 'Call', colorKey: 'sky' },
	{ id: 'keuring', label: 'Keuring', colorKey: 'orange' },
	{ id: 'mail', label: 'Mail', colorKey: 'indigo' },
	{ id: 'plaatsbezoek', label: 'Plaatsbezoek', colorKey: 'accent' },
	{ id: 'uitvoering', label: 'Programmatie', colorKey: 'violet' },
	{ id: 'taak', label: 'Taak', colorKey: 'accent' },
	{ id: 'verlof', label: 'Verlof', colorKey: 'rose' },
	{ id: 'werkbon', label: 'Werkbon', colorKey: 'amber' },
	{ id: 'oplevering', label: 'Oplevering', colorKey: 'emerald' },
];

let activeTypes: MobileAgendaTypeConfig[] = DEFAULT_TYPES.map((item) => ({ ...item }));

export function applyMobilePlanningTypeConfig(customTypes?: MobilePlanningTypeInput[] | null): void {
	if (!Array.isArray(customTypes) || customTypes.length === 0) return;
	const baseById = new Map(DEFAULT_TYPES.map((item) => [item.id, item]));
	const next: MobileAgendaTypeConfig[] = [];
	const seen = new Set<string>();

	for (const item of customTypes) {
		if (!item || typeof item.id !== 'string' || !item.id.trim()) continue;
		const id = item.id.trim().toLowerCase();
		seen.add(id);
		const base = baseById.get(id);
		const rawColor = String(item.color || '').trim();
		const lowerColor = rawColor.toLowerCase();
		const paletteKey = PALETTE_HEX_MAP[lowerColor] ? lowerColor : HEX_TO_PALETTE_KEY[lowerColor] || base?.colorKey || 'accent';
		const hexColor = /^#[0-9a-f]{6}$/i.test(rawColor) ? rawColor : undefined;
		next.push({
			id,
			label: (item.label && item.label.trim()) || base?.label || id,
			colorKey: paletteKey,
			hexColor,
		});
	}

	// Keep werkbon and oplevering fallback entries if not explicitly listed
	for (const base of DEFAULT_TYPES) {
		if (!seen.has(base.id) && (base.id === 'werkbon' || base.id === 'oplevering' || base.id === 'algemeen')) {
			next.push({ ...base });
		}
	}

	if (next.length > 0) {
		activeTypes = next;
	}
}

export function getMobileAgendaTypes(): MobileAgendaTypeConfig[] {
	return activeTypes;
}

function parseHexRgb(hex: string): { r: number; g: number; b: number } | null {
	const cleaned = hex.replace('#', '').trim();
	if (!/^[0-9a-f]{6}$/i.test(cleaned)) return null;
	const num = parseInt(cleaned, 16);
	return {
		r: (num >> 16) & 255,
		g: (num >> 8) & 255,
		b: num & 255,
	};
}

function getContrastText(rgb: { r: number; g: number; b: number }): string {
	const luminance = (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255;
	return luminance > 0.62 ? '#090b09' : '#ffffff';
}

function darkenHexForLightText(rgb: { r: number; g: number; b: number }): string {
	const luminance = (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255;
	if (luminance <= 0.52) {
		return `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`;
	}
	const factor = 0.72;
	return `rgb(${Math.round(rgb.r * factor)}, ${Math.round(rgb.g * factor)}, ${Math.round(rgb.b * factor)})`;
}

export interface MobileEventVisual {
	id: string;
	label: string;
	hex: string;
	softBg: string;
	borderColor: string;
	textColor: string;
	onSolidText: string;
}

export function getEventTypeVisual(input: { eventType?: string; werkbon?: { isWerkbon?: boolean } | null } | string | undefined, theme: MobileThemePalette): MobileEventVisual {
	const rawType = typeof input === 'string' ? input : input?.werkbon?.isWerkbon ? 'werkbon' : input?.eventType;
	const key = String(rawType || 'algemeen')
		.trim()
		.toLowerCase();
	const found = activeTypes.find((t) => t.id === key) || DEFAULT_TYPES.find((t) => t.id === key) || DEFAULT_TYPES[1];

	let resolvedHex = found.hexColor || PALETTE_HEX_MAP[found.colorKey] || theme.accent;
	if (resolvedHex === 'accent' || found.colorKey === 'accent') {
		resolvedHex = theme.accent;
	}

	const rgb = parseHexRgb(resolvedHex) || parseHexRgb(theme.accent) || { r: 164, g: 183, b: 149 };
	const isDark = theme.mode === 'dark';

	return {
		id: found.id,
		label: found.label,
		hex: resolvedHex,
		softBg: `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${isDark ? 0.16 : 0.12})`,
		borderColor: `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${isDark ? 0.38 : 0.32})`,
		textColor: isDark ? resolvedHex : darkenHexForLightText(rgb),
		onSolidText: getContrastText(rgb),
	};
}
