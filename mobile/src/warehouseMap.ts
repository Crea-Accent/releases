/** @format */

export interface MobileWarehouseElement {
	id: string;
	code: string;
	name: string;
	zone: string;
	x: number;
	y?: number;
	z: number;
	width: number;
	depth: number;
	height?: number;
	rotationY?: number;
	levels: number;
	isCart?: boolean;
	colorScheme?: 'orange' | 'purple' | 'blue-bins' | 'grey-crates' | 'wire-cart' | 'white' | 'dark' | 'metal' | 'drawer';
}

const W_TOTAL = 4.34;
const Z_PART = -3.7;
const Z_BRICK = Z_PART - 0.14 - 1.18;
const SLANT_ANGLE = (22.15 * Math.PI) / 180;
const P_360_END_Z = Z_BRICK - 0.07 - 0.19 - 3.0 - 0.5;
const P_TOP_LEFT: [number, number] = [0 - 3.6 * Math.sin(SLANT_ANGLE), P_360_END_Z - 3.6 * Math.cos(SLANT_ANGLE)];
const P_TOP_RIGHT: [number, number] = [P_TOP_LEFT[0] + 6.15 * Math.cos(SLANT_ANGLE), P_TOP_LEFT[1] - 6.15 * Math.sin(SLANT_ANGLE)];
const WALL_550_DIR_X = (P_TOP_LEFT[0] - P_TOP_RIGHT[0]) / 6.15;
const WALL_550_DIR_Z = (P_TOP_LEFT[1] - P_TOP_RIGHT[1]) / 6.15;
const WALL_550_NORM_X = -WALL_550_DIR_Z;
const WALL_550_NORM_Z = WALL_550_DIR_X;

export const MOBILE_WAREHOUSE_ELEMENTS: MobileWarehouseElement[] = [
	...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
		const letter = String.fromCharCode(65 + i); // A..H
		return {
			id: `bera-9m-${i + 1}`,
			code: letter,
			name: `Rek ${letter} · BERA Module`,
			zone: 'Hoofdgang (Rechterwand)',
			x: W_TOTAL - 0.1 - 0.364 / 2,
			z: P_TOP_RIGHT[1] + 1.58 + 0.77 / 2 + i * 0.77,
			width: 0.364,
			depth: 0.77,
			levels: 8,
		};
	}),
	...[0, 1, 2].map((i) => {
		const distFromCorner = 0.1 + 0.75 + i * 1.5;
		const letter = String.fromCharCode(73 + i); // I..K
		return {
			id: `grijs-5m-${i + 1}`,
			code: letter,
			name: `Rek ${letter} · Grijs Schab`,
			zone: 'Schuine Muur (90° hoek links)',
			x: P_TOP_LEFT[0] - WALL_550_DIR_X * distFromCorner - WALL_550_NORM_X * 0.35,
			z: P_TOP_LEFT[1] - WALL_550_DIR_Z * distFromCorner - WALL_550_NORM_Z * 0.35,
			width: 1.5,
			depth: 0.5,
			levels: 5,
		};
	}),
	...[0, 1].map((i) => {
		const distFromCorner = 0.1 + 0.75 + i * 1.5;
		const letter = String.fromCharCode(76 + i); // L..M
		return {
			id: `grijs-bl-${i + 1}`,
			code: letter,
			name: `Rek ${letter} · Grijs Schab Blauw`,
			zone: 'Smalle Gang',
			x: P_TOP_LEFT[0] - WALL_550_DIR_X * distFromCorner - WALL_550_NORM_X * 1.85,
			z: P_TOP_LEFT[1] - WALL_550_DIR_Z * distFromCorner - WALL_550_NORM_Z * 1.85,
			width: 1.5,
			depth: 0.5,
			levels: 6,
		};
	}),
	{ id: 'lm-led-toren', code: 'N', name: 'Rek N · LED-Profiel Toren', zone: 'Baksteenmuur', x: 1.005, z: Z_BRICK - 0.165, width: 2.01, depth: 0.19, levels: 14 },
	{ id: 'lm-kabelgoot-bak', code: 'O', name: 'Rek O · Kabelgoot Bakken', zone: 'Baksteenmuur', x: 1.305, z: Z_BRICK - 0.46, width: 1.41, depth: 0.4, levels: 4 },
	...[0, 1].map((i) => {
		const letter = String.fromCharCode(80 + i); // P..Q
		return {
			id: `grijs-links-${i + 1}`,
			code: letter,
			name: `Rek ${letter} · Eurokratten`,
			zone: 'Linkerwand',
			x: 0.35,
			z: Z_BRICK - 0.26 - 0.75 - i * 1.5,
			width: 0.5,
			depth: 1.5,
			levels: 5,
		};
	}),
	{ id: 'lm-drawer-alcove', code: 'R', name: 'Rek R · BERA 13 Laden', zone: 'Nis', x: 0.282, z: Z_BRICK + 0.34, width: 0.364, depth: 0.54, levels: 4 },
	{ id: 'bera-chemie', code: 'S', name: 'Rek S · BERA Chemie', zone: 'Nis', x: 0.282, z: Z_BRICK + 0.96, width: 0.364, depth: 0.54, levels: 8 },
	...[0, 1].map((i) => {
		const letter = String.fromCharCode(84 + i); // T..U
		return {
			id: `nis-bera-${i + 1}`,
			code: letter,
			name: `Rek ${letter} · BERA Nis-Rek`,
			zone: 'Nis (1.80m muur)',
			x: 0.464 + 0.385 + i * 0.77,
			z: Z_PART - 0.252,
			width: 0.77,
			depth: 0.364,
			levels: 8,
		};
	}),
	{ id: 'rack-trap-tall', code: 'V', name: 'Rek V · Onder-Trap Hoog', zone: 'Trapzone', x: 3.18, z: Z_PART - 0.48, width: 0.5, depth: 0.9, levels: 4 },
	{ id: 'rack-trap-low', code: 'W', name: 'Rek W · Onder-Trap Laag', zone: 'Trapzone', x: 3.62, z: Z_PART - 0.48, width: 0.4, depth: 0.9, levels: 3 },
	...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
		const row = Math.floor(i / 4);
		const col = i % 4;
		return {
			id: `cart-${i + 1}`,
			code: `${i + 1}`,
			name: `Kar ${i + 1}`,
			zone: 'Middenzone (Kelder)',
			x: 1.65 + row * 0.82,
			z: -7.65 - col * 0.72,
			width: 0.79,
			depth: 0.69,
			levels: 4,
			isCart: true,
		};
	}),
	...[0, 1].map((i) => ({
		id: `wp-bera-side-${i + 1}`,
		code: `W-${i + 1}`,
		name: `BERA Werkplaats ${i + 1}`,
		zone: 'Werkplaats',
		x: 0.85 + i * 0.77,
		z: Z_PART + 0.252,
		width: 0.77,
		depth: 0.364,
		levels: 8,
	})),
	{ id: 'wp-bera-bottom-corner', code: 'W-3', name: 'BERA Werkplaats W-3', zone: 'Werkplaats', x: 0.485, z: -0.282, width: 0.77, depth: 0.364, levels: 8 },
	...[0, 1, 2, 3].map((i) => ({
		id: `wp-bera-left-${i + 1}`,
		code: `W-${i + 4}`,
		name: `BERA Werkplaats W-${i + 4}`,
		zone: 'Werkplaats',
		x: 0.282,
		z: -0.85 - i * 0.77,
		width: 0.364,
		depth: 0.77,
		levels: 8,
	})),
	...[0, 1].map((i) => ({
		id: `wp-bera-bottom-${i + 1}`,
		code: `W-${i + 8}`,
		name: `BERA Werkplaats W-${i + 8}`,
		zone: 'Werkplaats',
		x: 1.255 + i * 0.77,
		z: -0.282,
		width: 0.77,
		depth: 0.364,
		levels: 8,
	})),
];

export function getMobileRackById(rackId?: string): MobileWarehouseElement | undefined {
	if (!rackId) return undefined;
	return MOBILE_WAREHOUSE_ELEMENTS.find((el) => el.id === rackId);
}

export function formatMobileWarehouseLocation(item: { locationName?: string; rackId?: string; shelfLevel?: number | null; shelfSlot?: string }): string {
	const rack = getMobileRackById(item.rackId);
	const rackCode = rack ? `${rack.code}${item.shelfLevel || ''}${item.shelfSlot || ''}` : '';
	return [item.locationName, rackCode].filter(Boolean).join(' · ');
}
