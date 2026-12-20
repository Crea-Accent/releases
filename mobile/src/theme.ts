/** @format */

export type MobileThemeMode = 'system' | 'dark' | 'light';
export type MobileColorStyle = 'system' | 'monochrome';

export interface MobileThemePalette {
	mode: 'dark' | 'light';
	colorStyle: MobileColorStyle;
	background: string;
	foreground: string;
	card: string;
	cardElevated: string;
	recessed: string;
	text: string;
	textMuted: string;
	border: string;
	accent: string;
	accentOnPrimary: string;
	accentSoft: string;
	accentBorder: string;
	accentGreen: string;
	accentOrange: string;
	accentRed: string;
}

export const CREA_SAGE_ACCENT = '#a4b795';

export const STUDIO_ACCENT_PRESETS: Array<{ key: string; label: string; hex: string }> = [
	{ key: 'green', label: 'Crea Sage', hex: '#a4b795' },
	{ key: 'cobalt', label: 'Kobalt', hex: '#2563eb' },
	{ key: 'sky', label: 'Hemelsblauw', hex: '#38bdf8' },
	{ key: 'emerald', label: 'Smaragd', hex: '#10b981' },
	{ key: 'violet', label: 'Violet', hex: '#7c3aed' },
	{ key: 'red', label: 'Rood', hex: '#dc2626' },
	{ key: 'orange', label: 'Oranje', hex: '#f97316' },
	{ key: 'gold', label: 'Goud', hex: '#f59e0b' },
	{ key: 'pink', label: 'Roze', hex: '#ec4899' },
	{ key: 'slate', label: 'Leisteen', hex: '#64748b' },
];

function hexToRgb(hex: string): { r: number; g: number; b: number } {
	const cleaned = hex.replace('#', '').trim();
	if (cleaned.length !== 6) return { r: 164, g: 183, b: 149 };
	const num = parseInt(cleaned, 16);
	if (Number.isNaN(num)) return { r: 164, g: 183, b: 149 };
	return {
		r: (num >> 16) & 255,
		g: (num >> 8) & 255,
		b: num & 255,
	};
}

function mixRgb(base: { r: number; g: number; b: number }, tint: { r: number; g: number; b: number }, ratio: number): string {
	const r = Math.round(base.r * (1 - ratio) + tint.r * ratio);
	const g = Math.round(base.g * (1 - ratio) + tint.g * ratio);
	const b = Math.round(base.b * (1 - ratio) + tint.b * ratio);
	return `rgb(${r}, ${g}, ${b})`;
}

function getContrastOnAccent(rgb: { r: number; g: number; b: number }): string {
	const luminance = (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255;
	return luminance > 0.58 ? '#090b09' : '#ffffff';
}

export function getMobileTheme(mode: 'dark' | 'light' = 'dark', customAccent?: string, colorStyle: MobileColorStyle = 'system'): MobileThemePalette {
	const accent = customAccent && /^#[0-9a-f]{6}$/i.test(customAccent.trim()) ? customAccent.trim() : CREA_SAGE_ACCENT;
	const rgb = hexToRgb(accent);
	const accentOnPrimary = getContrastOnAccent(rgb);
	const isTinted = colorStyle === 'system';

	if (mode === 'light') {
		return {
			mode: 'light',
			colorStyle,
			background: isTinted ? mixRgb({ r: 246, g: 247, b: 248 }, rgb, 0.08) : '#ffffff',
			foreground: isTinted ? mixRgb({ r: 255, g: 255, b: 255 }, rgb, 0.04) : '#f4f4f5',
			card: isTinted ? mixRgb({ r: 255, g: 255, b: 255 }, rgb, 0.06) : '#ffffff',
			cardElevated: '#ffffff',
			recessed: isTinted ? mixRgb({ r: 238, g: 240, b: 242 }, rgb, 0.12) : '#f4f4f5',
			text: '#09090b',
			textMuted: isTinted ? mixRgb({ r: 95, g: 100, b: 108 }, rgb, 0.22) : '#71717a',
			border: isTinted ? `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.22)` : 'rgba(9, 9, 11, 0.12)',
			accent,
			accentOnPrimary,
			accentSoft: `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.16)`,
			accentBorder: `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.42)`,
			accentGreen: '#16a34a',
			accentOrange: '#d97706',
			accentRed: '#dc2626',
		};
	}

	return {
		mode: 'dark',
		colorStyle,
		background: isTinted ? mixRgb({ r: 9, g: 10, b: 12 }, rgb, 0.08) : '#09090b',
		foreground: isTinted ? mixRgb({ r: 17, g: 19, b: 22 }, rgb, 0.11) : '#141417',
		card: isTinted ? mixRgb({ r: 20, g: 23, b: 26 }, rgb, 0.13) : '#141417',
		cardElevated: isTinted ? mixRgb({ r: 26, g: 29, b: 33 }, rgb, 0.15) : '#1c1c21',
		recessed: isTinted ? mixRgb({ r: 11, g: 13, b: 15 }, rgb, 0.09) : '#09090b',
		text: '#fafafa',
		textMuted: isTinted ? mixRgb({ r: 150, g: 156, b: 164 }, rgb, 0.25) : '#a1a1aa',
		border: isTinted ? `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.22)` : 'rgba(250, 250, 250, 0.12)',
		accent,
		accentOnPrimary,
		accentSoft: `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.16)`,
		accentBorder: `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.38)`,
		accentGreen: '#4ade80',
		accentOrange: '#fbbf24',
		accentRed: '#f87171',
	};
}
