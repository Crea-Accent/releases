/** @format */

import * as Haptics from 'expo-haptics';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Platform, SafeAreaView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Circle, Path, Rect, Svg, Image as SvgImage, Text as SvgText } from 'react-native-svg';
import { type CalendarPenStroke } from '../api';
import { ChevronDown, Eraser, FileText, PenTool, Redo2, Slash, Trash2, Undo2 } from '../icons';
import { type MobileThemePalette } from '../theme';
import { PdfRasterizerModal, type SketchBackgroundImage } from './PdfRasterizerModal';

const PEN_WIDTH_OPTIONS = [1.5, 3, 5, 8, 12, 18, 26];

function distToSegmentSq(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
	const dx = bx - ax;
	const dy = by - ay;
	if (dx === 0 && dy === 0) return (px - ax) * (px - ax) + (py - ay) * (py - ay);
	const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
	const cx = ax + t * dx;
	const cy = ay + t * dy;
	return (px - cx) * (px - cx) + (py - cy) * (py - cy);
}

function subdivideLongSegments(pts: number[][], maxStep: number): number[][] {
	if (pts.length < 2) return pts;
	const out: number[][] = [pts[0]];
	for (let i = 1; i < pts.length; i++) {
		const a = pts[i - 1];
		const b = pts[i];
		const dx = b[0] - a[0];
		const dy = b[1] - a[1];
		const dist = Math.hypot(dx, dy);
		if (dist > maxStep) {
			const steps = Math.min(200, Math.ceil(dist / maxStep));
			for (let s = 1; s < steps; s++) {
				const t = s / steps;
				out.push([Math.round((a[0] + dx * t) * 10) / 10, Math.round((a[1] + dy * t) * 10) / 10]);
			}
		}
		out.push(b);
	}
	return out;
}

function eraseStrokesAtPoint(strokes: CalendarPenStroke[], wx: number, wy: number, radius: number): { changed: boolean; next: CalendarPenStroke[] } {
	const rSq = radius * radius;
	let changed = false;
	const next: CalendarPenStroke[] = [];

	for (const stroke of strokes) {
		const rawPts = stroke.points;
		if (!Array.isArray(rawPts) || rawPts.length === 0) continue;

		if (rawPts.length === 1) {
			const dx = rawPts[0][0] - wx;
			const dy = rawPts[0][1] - wy;
			if (dx * dx + dy * dy <= rSq) {
				changed = true;
			} else {
				next.push(stroke);
			}
			continue;
		}

		// Quick bounding / segment check before subdividing long straight lines
		let anyHit = false;
		for (let i = 1; i < rawPts.length; i++) {
			if (distToSegmentSq(wx, wy, rawPts[i - 1][0], rawPts[i - 1][1], rawPts[i][0], rawPts[i][1]) <= rSq) {
				anyHit = true;
				break;
			}
		}
		if (!anyHit) {
			next.push(stroke);
			continue;
		}

		changed = true;
		const pts = subdivideLongSegments(rawPts, Math.max(2, radius * 0.6));
		let currentSegment: number[][] = [];

		for (let i = 0; i < pts.length; i++) {
			const pt = pts[i];
			const dx = pt[0] - wx;
			const dy = pt[1] - wy;
			const ptHit = dx * dx + dy * dy <= rSq;

			if (ptHit) {
				if (currentSegment.length >= 2) {
					next.push({ ...stroke, points: currentSegment });
				}
				currentSegment = [];
			} else {
				currentSegment.push(pt);
			}
		}

		if (currentSegment.length >= 2) {
			next.push({ ...stroke, points: currentSegment });
		}
	}

	return { changed, next };
}

// ISO 216 paper format suggestions centered around (0, 0) on the infinite canvas
const PAPER_FORMATS = [
	{ id: 'A4', w: 320, h: 452 },
	{ id: 'A3', w: 452, h: 640 },
	{ id: 'A2', w: 640, h: 905 },
	{ id: 'A1', w: 905, h: 1280 },
	{ id: 'A0', w: 1280, h: 1810 },
];

function pointsToSvgPath(points: number[][]): string {
	if (points.length === 0) return '';
	if (points.length === 1) {
		const [x, y] = points[0];
		return `M ${x} ${y} L ${x + 0.5} ${y + 0.5}`;
	}
	return points.map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt[0]} ${pt[1]}`).join(' ');
}

function computeStrokesViewBox(strokes: CalendarPenStroke[]): { x: number; y: number; w: number; h: number } {
	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;

	for (const s of strokes) {
		if (!Array.isArray(s.points)) continue;
		for (const pt of s.points) {
			const x = Number(pt[0]);
			const y = Number(pt[1]);
			if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
			if (x < minX) minX = x;
			if (y < minY) minY = y;
			if (x > maxX) maxX = x;
			if (y > maxY) maxY = y;
		}
	}

	if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
		return { x: -160, y: -226, w: 320, h: 452 };
	}

	const pad = 40;
	const rawW = Math.max(120, maxX - minX + pad * 2);
	const rawH = Math.max(120, maxY - minY + pad * 2);
	return {
		x: Math.round((minX - pad) * 10) / 10,
		y: Math.round((minY - pad) * 10) / 10,
		w: Math.round(rawW * 10) / 10,
		h: Math.round(rawH * 10) / 10,
	};
}

function encodeUtf8Base64(str: string): string {
	try {
		const bytes = encodeURIComponent(str).replace(/%([0-9A-F]{2})/g, (_, p1) => String.fromCharCode(parseInt(p1, 16)));
		return btoa(bytes);
	} catch {
		return '';
	}
}

function getBackgroundWorldRect(bg?: SketchBackgroundImage | null): { x: number; y: number; w: number; h: number } | null {
	if (!bg || !bg.dataUri) return null;
	if (bg.pdfPtWidth && bg.pdfPtHeight && bg.pdfPtWidth > 0 && bg.pdfPtHeight > 0) {
		// Exact ISO 216 scale matching PAPER_FORMATS (A4 = 595.28pt = 320 world units, A0 = 2383.94pt = 1280 world units)
		const worldUnitsPerPt = 320 / 595.28;
		const w = Math.round(bg.pdfPtWidth * worldUnitsPerPt);
		const h = Math.round(bg.pdfPtHeight * worldUnitsPerPt);
		return { x: -w / 2, y: -h / 2, w, h };
	}
	const maxTarget = 640;
	const aspect = Math.max(0.1, bg.width / Math.max(1, bg.height));
	const w = aspect >= 1 ? maxTarget : Math.round(maxTarget * aspect);
	const h = aspect >= 1 ? Math.round(maxTarget / aspect) : maxTarget;
	return { x: -w / 2, y: -h / 2, w, h };
}

export function buildSketchSvgBase64(strokes: CalendarPenStroke[], backgroundHex = '#ffffff', bg?: SketchBackgroundImage | null): string {
	const box = computeStrokesViewBox(strokes);
	const bgRect = getBackgroundWorldRect(bg);
	const mergedBox = bgRect
		? {
				x: Math.min(box.x, bgRect.x - 20),
				y: Math.min(box.y, bgRect.y - 20),
				w: Math.max(box.x + box.w, bgRect.x + bgRect.w + 20) - Math.min(box.x, bgRect.x - 20),
				h: Math.max(box.y + box.h, bgRect.y + bgRect.h + 20) - Math.min(box.y, bgRect.y - 20),
			}
		: box;
	const bgTag = bgRect && bg ? `<image href="${bg.dataUri}" x="${bgRect.x}" y="${bgRect.y}" width="${bgRect.w}" height="${bgRect.h}" preserveAspectRatio="xMidYMid meet" />` : '';
	const paths = strokes
		.filter((s) => Array.isArray(s.points) && s.points.length > 0)
		.map((s) => `<path d="${pointsToSvgPath(s.points)}" stroke="${s.color}" stroke-width="${s.width}" stroke-linecap="round" stroke-linejoin="round" fill="none" />`)
		.join('');
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${mergedBox.x} ${mergedBox.y} ${mergedBox.w} ${mergedBox.h}"><rect x="${mergedBox.x}" y="${mergedBox.y}" width="${mergedBox.w}" height="${mergedBox.h}" fill="${backgroundHex}" />${bgTag}${paths}</svg>`;
	return encodeUtf8Base64(svg);
}

interface PenNotesPreviewProps {
	strokes: CalendarPenStroke[];
	theme: MobileThemePalette;
	height?: number;
	onPress?: () => void;
}

export function PenNotesPreview({ strokes, theme, height = 110, onPress }: PenNotesPreviewProps) {
	const box = useMemo(() => computeStrokesViewBox(strokes), [strokes]);
	return (
		<TouchableOpacity
			activeOpacity={0.85}
			onPress={onPress}
			style={[
				styles.previewBox,
				{
					height,
					backgroundColor: theme.card,
					borderColor: theme.border,
				},
			]}
		>
			<Svg width="100%" height="100%" viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} preserveAspectRatio="xMidYMid meet">
				{strokes.map((s, idx) => (
					<Path key={`pv-${idx}`} d={pointsToSvgPath(s.points)} stroke={s.color} strokeWidth={s.width} strokeLinecap="round" strokeLinejoin="round" fill="none" />
				))}
			</Svg>
		</TouchableOpacity>
	);
}

interface PenNotesModalProps {
	visible: boolean;
	initialStrokes: CalendarPenStroke[];
	theme: MobileThemePalette;
	onDiscard: () => void;
	onSave: (nextStrokes: CalendarPenStroke[], backgroundImage?: SketchBackgroundImage | null) => void | Promise<void>;
	saving?: boolean;
}

interface CanvasCamera {
	cx: number;
	cy: number;
	scale: number;
}

const StaticGuidesAndStrokesLayer = React.memo(function StaticGuidesAndStrokesLayer({
	strokes,
	backgroundImage,
	showPaperGuides,
	cameraScale,
	borderColor,
	textMutedColor,
}: {
	strokes: CalendarPenStroke[];
	backgroundImage?: SketchBackgroundImage | null;
	showPaperGuides: boolean;
	cameraScale: number;
	borderColor: string;
	textMutedColor: string;
}) {
	const guideStrokeWidth = 1 / cameraScale;
	const guideDash = `${6 / cameraScale} ${6 / cameraScale}`;
	const guideFontSize = 11 / cameraScale;
	const bgRect = getBackgroundWorldRect(backgroundImage);
	const isLandscapeBg = Boolean(bgRect && bgRect.w > bgRect.h);

	return (
		<>
			{bgRect && backgroundImage && <SvgImage href={{ uri: backgroundImage.dataUri }} x={bgRect.x} y={bgRect.y} width={bgRect.w} height={bgRect.h} preserveAspectRatio="xMidYMid meet" />}

			{showPaperGuides &&
				PAPER_FORMATS.map((fmt) => {
					const fw = isLandscapeBg ? fmt.h : fmt.w;
					const fh = isLandscapeBg ? fmt.w : fmt.h;
					const rx = -fw / 2;
					const ry = -fh / 2;
					return (
						<React.Fragment key={fmt.id}>
							<Rect x={rx} y={ry} width={fw} height={fh} stroke={borderColor} strokeWidth={guideStrokeWidth} strokeDasharray={guideDash} fill="none" />
							<SvgText x={rx + 6 / cameraScale} y={ry + 14 / cameraScale} fill={textMutedColor} fontSize={guideFontSize} fontWeight="700">
								{fmt.id}
							</SvgText>
						</React.Fragment>
					);
				})}

			{strokes.map((s, idx) => (
				<Path key={`st-${idx}`} d={pointsToSvgPath(s.points)} stroke={s.color} strokeWidth={s.width} strokeLinecap="round" strokeLinejoin="round" fill="none" />
			))}
		</>
	);
});

export function PenNotesModal({ visible, initialStrokes, theme, onDiscard, onSave, saving = false }: PenNotesModalProps) {
	const defaultInk = theme.mode === 'dark' ? '#f4f4f5' : '#111827';
	const [draftStrokes, setDraftStrokes] = useState<CalendarPenStroke[]>(initialStrokes);
	const [undoStack, setUndoStack] = useState<CalendarPenStroke[][]>([]);
	const [redoStack, setRedoStack] = useState<CalendarPenStroke[][]>([]);
	const [backgroundImage, setBackgroundImage] = useState<SketchBackgroundImage | null>(null);
	const [pdfModalOpen, setPdfModalOpen] = useState<boolean>(false);
	const [activeColor, setActiveColor] = useState<string>(defaultInk);
	const [activeWidth, setActiveWidth] = useState<number>(4);
	const [toolMode, setToolMode] = useState<'pen' | 'line' | 'eraser'>('pen');
	const [openPicker, setOpenPicker] = useState<'none' | 'color' | 'width'>('none');
	const [customHexInput, setCustomHexInput] = useState<string>('');
	const [penOnlyMode, setPenOnlyMode] = useState<boolean>(false);
	const [showPaperGuides, setShowPaperGuides] = useState<boolean>(true);
	const [liveStroke, setLiveStroke] = useState<CalendarPenStroke | null>(null);
	const [eraserCursor, setEraserCursor] = useState<{ x: number; y: number } | null>(null);

	// Infinite SVG camera (cx, cy = world center of viewport; scale = pixels per world unit)
	const [camera, setCamera] = useState<CanvasCamera>({ cx: 0, cy: 0, scale: 1 });
	const [stageSize, setStageSize] = useState<{ width: number; height: number }>({ width: 360, height: 520 });
	const cameraRef = useRef<CanvasCamera>({ cx: 0, cy: 0, scale: 1 });
	const stageSizeRef = useRef<{ width: number; height: number }>({ width: 360, height: 520 });
	const draftStrokesRef = useRef<CalendarPenStroke[]>(initialStrokes);
	const eraseStartSnapshotRef = useRef<CalendarPenStroke[] | null>(null);
	const wasVisibleRef = useRef<boolean>(false);
	const gestureModeRef = useRef<'none' | 'draw' | 'erase' | 'panzoom'>('none');
	const liveStrokeRef = useRef<CalendarPenStroke | null>(null);
	const livePathRef = useRef<any>(null);
	const livePathDRef = useRef<string>('');
	const pinchStartRef = useRef<{
		dist: number;
		midPageX: number;
		midPageY: number;
		startMidOffsetX: number;
		startMidOffsetY: number;
		camera: CanvasCamera;
	} | null>(null);

	useEffect(() => {
		draftStrokesRef.current = draftStrokes;
	}, [draftStrokes]);

	useEffect(() => {
		const becameVisible = visible && !wasVisibleRef.current;
		wasVisibleRef.current = visible;
		if (!becameVisible) return;

		setDraftStrokes(initialStrokes);
		draftStrokesRef.current = initialStrokes;
		setUndoStack([]);
		setRedoStack([]);
		eraseStartSnapshotRef.current = null;
		setLiveStroke(null);
		liveStrokeRef.current = null;
		setOpenPicker('none');
		setToolMode('pen');
		setEraserCursor(null);
		let nextCam: CanvasCamera = { cx: 0, cy: 0, scale: 1 };
		if (initialStrokes.length > 0) {
			const box = computeStrokesViewBox(initialStrokes);
			const fitScale = Math.max(0.2, Math.min(1.5, Math.min(stageSizeRef.current.width / box.w, stageSizeRef.current.height / box.h) * 0.9));
			nextCam = {
				cx: box.x + box.w / 2,
				cy: box.y + box.h / 2,
				scale: fitScale,
			};
		}
		cameraRef.current = nextCam;
		setCamera(nextCam);
		gestureModeRef.current = 'none';
	}, [visible, initialStrokes]);

	const colorChoices = [
		{ id: 'ink', color: defaultInk },
		{ id: 'black', color: '#000000' },
		{ id: 'white', color: '#ffffff' },
		{ id: 'slate', color: '#52525b' },
		{ id: 'gray', color: '#9ca3af' },
		{ id: 'sage', color: '#a4b795' },
		{ id: 'emerald', color: '#10b981' },
		{ id: 'green', color: '#22c55e' },
		{ id: 'sky', color: '#0ea5e9' },
		{ id: 'blue', color: '#2563eb' },
		{ id: 'indigo', color: '#6366f1' },
		{ id: 'violet', color: '#8b5cf6' },
		{ id: 'pink', color: '#ec4899' },
		{ id: 'red', color: '#ef4444' },
		{ id: 'orange', color: '#f97316' },
		{ id: 'amber', color: '#f59e0b' },
		{ id: 'yellow', color: '#eab308' },
		{ id: 'brown', color: '#92400e' },
	];

	const isTouchAllowedForDraw = (nativeEvent: any): boolean => {
		if (!penOnlyMode) return true;
		const touchType = String(nativeEvent?.touchType || '').toLowerCase();
		const pointerType = String(nativeEvent?.pointerType || '').toLowerCase();
		if (touchType) return touchType === 'stylus';
		if (pointerType) return pointerType === 'pen';
		return true;
	};

	const screenToWorldPoint = (locX: number, locY: number): [number, number] => {
		const w = Math.max(1, stageSizeRef.current.width);
		const h = Math.max(1, stageSizeRef.current.height);
		const { cx, cy, scale } = cameraRef.current;
		const wx = cx + (locX - w / 2) / scale;
		const wy = cy + (locY - h / 2) / scale;
		return [Math.round(wx * 10) / 10, Math.round(wy * 10) / 10];
	};

	const startPinchFromTouches = (touches: any[]) => {
		const t0 = touches[0];
		const t1 = touches[1];
		const dx = Number(t1.pageX) - Number(t0.pageX);
		const dy = Number(t1.pageY) - Number(t0.pageY);
		const dist = Math.max(10, Math.hypot(dx, dy));
		const midPageX = (Number(t0.pageX) + Number(t1.pageX)) / 2;
		const midPageY = (Number(t0.pageY) + Number(t1.pageY)) / 2;
		const w = Math.max(1, stageSizeRef.current.width);
		const h = Math.max(1, stageSizeRef.current.height);
		const hasLoc = typeof t0.locationX === 'number' && typeof t1.locationX === 'number';
		const midLocX = hasLoc ? (Number(t0.locationX) + Number(t1.locationX)) / 2 : w / 2;
		const midLocY = hasLoc ? (Number(t0.locationY) + Number(t1.locationY)) / 2 : h / 2;
		pinchStartRef.current = {
			dist,
			midPageX,
			midPageY,
			startMidOffsetX: midLocX - w / 2,
			startMidOffsetY: midLocY - h / 2,
			camera: { ...cameraRef.current },
		};
	};

	const handleResetZoom = () => {
		void Haptics.selectionAsync().catch(() => {});
		const nextCam: CanvasCamera = { cx: 0, cy: 0, scale: 1 };
		cameraRef.current = nextCam;
		setCamera(nextCam);
	};

	const clearLivePath = () => {
		liveStrokeRef.current = null;
		livePathDRef.current = '';
		if (livePathRef.current?.setNativeProps) {
			livePathRef.current.setNativeProps({ d: '' });
		}
		setLiveStroke(null);
	};

	const commitCurrentStroke = () => {
		const current = liveStrokeRef.current;
		if (current && current.points.length > 0) {
			const prev = draftStrokesRef.current;
			const next = [...prev, current];
			setUndoStack((st) => [...st.slice(-49), prev]);
			setRedoStack([]);
			draftStrokesRef.current = next;
			setDraftStrokes(next);
		}
		clearLivePath();
		gestureModeRef.current = 'none';
		pinchStartRef.current = null;
	};

	const handleUndo = () => {
		if (undoStack.length === 0) return;
		void Haptics.selectionAsync().catch(() => {});
		const previous = undoStack[undoStack.length - 1];
		const current = draftStrokesRef.current;
		setUndoStack((st) => st.slice(0, -1));
		setRedoStack((st) => [...st.slice(-49), current]);
		draftStrokesRef.current = previous;
		setDraftStrokes(previous);
	};

	const handleRedo = () => {
		if (redoStack.length === 0) return;
		void Haptics.selectionAsync().catch(() => {});
		const restored = redoStack[redoStack.length - 1];
		const current = draftStrokesRef.current;
		setRedoStack((st) => st.slice(0, -1));
		setUndoStack((st) => [...st.slice(-49), current]);
		draftStrokesRef.current = restored;
		setDraftStrokes(restored);
	};

	const handleClearAll = () => {
		if (draftStrokesRef.current.length === 0) return;
		void Haptics.selectionAsync().catch(() => {});
		const prev = draftStrokesRef.current;
		setUndoStack((st) => [...st.slice(-49), prev]);
		setRedoStack([]);
		draftStrokesRef.current = [];
		setDraftStrokes([]);
	};

	const applyEraseAt = (wx: number, wy: number) => {
		const eraserRadius = Math.max(5, activeWidth * 1.15) / cameraRef.current.scale;
		setEraserCursor({ x: wx, y: wy });
		const { changed, next } = eraseStrokesAtPoint(draftStrokesRef.current, wx, wy, eraserRadius);
		if (changed) {
			draftStrokesRef.current = next;
			setDraftStrokes(next);
		}
	};

	const viewW = Math.max(1, stageSize.width) / camera.scale;
	const viewH = Math.max(1, stageSize.height) / camera.scale;
	const viewLeft = camera.cx - viewW / 2;
	const viewTop = camera.cy - viewH / 2;
	const eraserRadiusWorld = Math.max(5, activeWidth * 1.15) / camera.scale;

	return (
		<Modal visible={visible} animationType="slide" onRequestClose={onDiscard}>
			<SafeAreaView style={[styles.fullRoot, { backgroundColor: theme.background }]}>
				{/* Top Pen Options Toolbar */}
				<View style={[styles.topBar, { borderBottomColor: theme.border, backgroundColor: theme.foreground }]}>
					<View style={styles.toolGroup}>
						{/* Pen Tool */}
						<TouchableOpacity
							activeOpacity={0.8}
							onPress={() => {
								void Haptics.selectionAsync().catch(() => {});
								setToolMode('pen');
								setOpenPicker('none');
							}}
							style={[
								styles.iconBtn,
								{
									backgroundColor: toolMode === 'pen' ? theme.accentSoft : theme.card,
									borderColor: toolMode === 'pen' ? theme.accent : theme.border,
								},
							]}
						>
							<PenTool size={14} color={toolMode === 'pen' ? theme.accent : theme.textMuted} strokeWidth={2.2} />
						</TouchableOpacity>

						{/* Straight Line Tool */}
						<TouchableOpacity
							activeOpacity={0.8}
							onPress={() => {
								void Haptics.selectionAsync().catch(() => {});
								setToolMode('line');
								setOpenPicker('none');
							}}
							style={[
								styles.iconBtn,
								{
									backgroundColor: toolMode === 'line' ? theme.accentSoft : theme.card,
									borderColor: toolMode === 'line' ? theme.accent : theme.border,
								},
							]}
						>
							<Slash size={14} color={toolMode === 'line' ? theme.accent : theme.textMuted} strokeWidth={2.2} />
						</TouchableOpacity>

						{/* Eraser Tool */}
						<TouchableOpacity
							activeOpacity={0.8}
							onPress={() => {
								void Haptics.selectionAsync().catch(() => {});
								setToolMode((m) => (m === 'eraser' ? 'pen' : 'eraser'));
								setOpenPicker('none');
							}}
							style={[
								styles.iconBtn,
								{
									backgroundColor: toolMode === 'eraser' ? theme.accentSoft : theme.card,
									borderColor: toolMode === 'eraser' ? theme.accent : theme.border,
								},
							]}
						>
							<Eraser size={14} color={toolMode === 'eraser' ? theme.accent : theme.textMuted} strokeWidth={2.2} />
						</TouchableOpacity>

						<View style={[styles.toolDivider, { backgroundColor: theme.border }]} />

						{/* Color Picker Trigger */}
						<TouchableOpacity
							activeOpacity={0.8}
							onPress={() => {
								void Haptics.selectionAsync().catch(() => {});
								setOpenPicker((p) => (p === 'color' ? 'none' : 'color'));
							}}
							style={[
								styles.pickerTriggerBtn,
								{
									backgroundColor: openPicker === 'color' ? theme.accentSoft : theme.card,
									borderColor: openPicker === 'color' ? theme.accent : theme.border,
								},
							]}
						>
							<View style={[styles.colorDot, { backgroundColor: activeColor, borderWidth: 1, borderColor: theme.border }]} />
							<ChevronDown size={12} color={theme.textMuted} strokeWidth={2.2} />
						</TouchableOpacity>

						{/* Stroke Width Picker Trigger */}
						<TouchableOpacity
							activeOpacity={0.8}
							onPress={() => {
								void Haptics.selectionAsync().catch(() => {});
								setOpenPicker((p) => (p === 'width' ? 'none' : 'width'));
							}}
							style={[
								styles.pickerTriggerBtn,
								{
									backgroundColor: openPicker === 'width' ? theme.accentSoft : theme.card,
									borderColor: openPicker === 'width' ? theme.accent : theme.border,
								},
							]}
						>
							<View
								style={{
									width: Math.max(4, Math.min(13, activeWidth * 0.8 + 2)),
									height: Math.max(4, Math.min(13, activeWidth * 0.8 + 2)),
									borderRadius: 8,
									backgroundColor: theme.text,
								}}
							/>
							<Text style={[styles.pillBtnText, { color: theme.text }]}>{activeWidth}</Text>
							<ChevronDown size={12} color={theme.textMuted} strokeWidth={2.2} />
						</TouchableOpacity>
					</View>

					<View style={styles.toolGroup}>
						<TouchableOpacity
							activeOpacity={0.8}
							onPress={() => {
								void Haptics.selectionAsync().catch(() => {});
								setOpenPicker('none');
								setPdfModalOpen(true);
							}}
							style={[
								styles.pillBtn,
								{
									backgroundColor: backgroundImage ? theme.accentSoft : theme.card,
									borderColor: backgroundImage ? theme.accent : theme.border,
									flexDirection: 'row',
									gap: 4,
								},
							]}
						>
							<FileText size={12} color={backgroundImage ? theme.accent : theme.textMuted} strokeWidth={2.2} />
							<Text style={[styles.pillBtnText, { color: backgroundImage ? theme.accent : theme.textMuted }]}>PDF</Text>
						</TouchableOpacity>

						<TouchableOpacity
							activeOpacity={0.8}
							onPress={() => {
								void Haptics.selectionAsync().catch(() => {});
								setShowPaperGuides((v) => !v);
							}}
							style={[
								styles.pillBtn,
								{
									backgroundColor: showPaperGuides ? theme.accentSoft : theme.card,
									borderColor: showPaperGuides ? theme.accent : theme.border,
								},
							]}
						>
							<Text style={[styles.pillBtnText, { color: showPaperGuides ? theme.accent : theme.textMuted }]}>A4–A0</Text>
						</TouchableOpacity>

						<TouchableOpacity
							activeOpacity={0.8}
							onPress={() => {
								void Haptics.selectionAsync().catch(() => {});
								setPenOnlyMode((v) => !v);
							}}
							style={[
								styles.pillBtn,
								{
									backgroundColor: penOnlyMode ? theme.accentSoft : theme.card,
									borderColor: penOnlyMode ? theme.accent : theme.border,
								},
							]}
						>
							<Text style={[styles.pillBtnText, { color: penOnlyMode ? theme.accent : theme.textMuted }]}>Pen</Text>
						</TouchableOpacity>

						{(Math.abs(camera.scale - 1) > 0.02 || Math.abs(camera.cx) > 2 || Math.abs(camera.cy) > 2) && (
							<TouchableOpacity activeOpacity={0.8} onPress={handleResetZoom} style={[styles.pillBtn, { backgroundColor: theme.card, borderColor: theme.border }]}>
								<Text style={[styles.pillBtnText, { color: theme.text }]}>{Math.round(camera.scale * 100)}%</Text>
							</TouchableOpacity>
						)}

						<TouchableOpacity
							activeOpacity={0.8}
							disabled={undoStack.length === 0}
							onPress={handleUndo}
							style={[styles.iconBtn, { backgroundColor: theme.card, borderColor: theme.border, opacity: undoStack.length === 0 ? 0.4 : 1 }]}
						>
							<Undo2 size={15} color={theme.text} strokeWidth={2.2} />
						</TouchableOpacity>

						<TouchableOpacity
							activeOpacity={0.8}
							disabled={redoStack.length === 0}
							onPress={handleRedo}
							style={[styles.iconBtn, { backgroundColor: theme.card, borderColor: theme.border, opacity: redoStack.length === 0 ? 0.4 : 1 }]}
						>
							<Redo2 size={15} color={theme.text} strokeWidth={2.2} />
						</TouchableOpacity>

						<TouchableOpacity
							activeOpacity={0.8}
							disabled={draftStrokes.length === 0}
							onPress={handleClearAll}
							style={[styles.iconBtn, { backgroundColor: theme.card, borderColor: theme.border, opacity: draftStrokes.length === 0 ? 0.4 : 1 }]}
						>
							<Trash2 size={15} color={theme.accentRed} strokeWidth={2.2} />
						</TouchableOpacity>
					</View>
				</View>

				{/* Color Picker Dropdown */}
				{openPicker === 'color' && (
					<View style={[styles.pickerPopover, { backgroundColor: theme.foreground, borderBottomColor: theme.border }]}>
						<View style={styles.colorGrid}>
							{colorChoices.map((c) => {
								const active = activeColor.toLowerCase() === c.color.toLowerCase();
								return (
									<TouchableOpacity
										key={c.id}
										activeOpacity={0.8}
										onPress={() => {
											void Haptics.selectionAsync().catch(() => {});
											setActiveColor(c.color);
											if (toolMode === 'eraser') setToolMode('pen');
											setOpenPicker('none');
										}}
										style={[
											styles.colorSwatchBtn,
											{
												borderColor: active ? theme.accent : theme.border,
												backgroundColor: active ? theme.accentSoft : 'transparent',
											},
										]}
									>
										<View style={[styles.colorSwatchFill, { backgroundColor: c.color, borderColor: theme.border }]} />
									</TouchableOpacity>
								);
							})}
						</View>

						<View style={styles.hexRow}>
							<TextInput
								value={customHexInput}
								onChangeText={setCustomHexInput}
								placeholder="#RRGGBB"
								placeholderTextColor={theme.textMuted}
								autoCapitalize="none"
								autoCorrect={false}
								style={[styles.hexInput, { backgroundColor: theme.card, color: theme.text, borderColor: theme.border }]}
							/>
							<TouchableOpacity
								activeOpacity={0.8}
								onPress={() => {
									const cleaned = customHexInput.trim().startsWith('#') ? customHexInput.trim() : `#${customHexInput.trim()}`;
									if (/^#[0-9a-f]{6}$/i.test(cleaned)) {
										setActiveColor(cleaned);
										setToolMode('pen');
										setOpenPicker('none');
									}
								}}
								style={[styles.pillBtn, { backgroundColor: theme.accent, borderColor: theme.accent }]}
							>
								<Text style={[styles.pillBtnText, { color: theme.accentOnPrimary }]}>Kies hex</Text>
							</TouchableOpacity>
						</View>
					</View>
				)}

				{/* Stroke Width Picker Dropdown */}
				{openPicker === 'width' && (
					<View style={[styles.pickerPopover, { backgroundColor: theme.foreground, borderBottomColor: theme.border }]}>
						<View style={styles.widthRow}>
							{PEN_WIDTH_OPTIONS.map((wVal) => {
								const active = activeWidth === wVal;
								const dotSize = Math.max(4, Math.min(20, wVal * 0.78 + 2));
								return (
									<TouchableOpacity
										key={wVal}
										activeOpacity={0.8}
										onPress={() => {
											void Haptics.selectionAsync().catch(() => {});
											setActiveWidth(wVal);
											setOpenPicker('none');
										}}
										style={[
											styles.widthChoiceBtn,
											{
												backgroundColor: active ? theme.accentSoft : theme.card,
												borderColor: active ? theme.accent : theme.border,
											},
										]}
									>
										<View style={{ width: dotSize, height: dotSize, borderRadius: dotSize / 2, backgroundColor: active ? theme.accent : theme.text }} />
										<Text style={{ fontSize: 10, fontWeight: '700', color: active ? theme.accent : theme.textMuted }}>{wVal}</Text>
									</TouchableOpacity>
								);
							})}
						</View>
					</View>
				)}

				{/* Infinite Fullscreen Non-Scrollable Canvas (1 finger/pen = draw or erase, 2 fingers = zoom & pan) */}
				<View
					style={[styles.canvasStage, { backgroundColor: theme.card }]}
					onLayout={(e) => {
						const nextSize = {
							width: Math.max(1, e.nativeEvent.layout.width),
							height: Math.max(1, e.nativeEvent.layout.height),
						};
						stageSizeRef.current = nextSize;
						setStageSize(nextSize);
					}}
					onStartShouldSetResponder={() => true}
					onMoveShouldSetResponder={() => true}
					onResponderTerminationRequest={() => false}
					onResponderGrant={(e) => {
						if (openPicker !== 'none') setOpenPicker('none');
						const touches = (e.nativeEvent as any).touches || [];
						if (touches.length >= 2) {
							gestureModeRef.current = 'panzoom';
							clearLivePath();
							setEraserCursor(null);
							startPinchFromTouches(touches);
							return;
						}
						if (touches.length === 1 && isTouchAllowedForDraw(e.nativeEvent)) {
							const pt = screenToWorldPoint(e.nativeEvent.locationX, e.nativeEvent.locationY);
							if (toolMode === 'eraser') {
								gestureModeRef.current = 'erase';
								eraseStartSnapshotRef.current = draftStrokesRef.current;
								applyEraseAt(pt[0], pt[1]);
								return;
							}
							gestureModeRef.current = 'draw';
							const next: CalendarPenStroke = { color: activeColor, width: activeWidth, points: [pt] };
							liveStrokeRef.current = next;
							const initD = `M ${pt[0]} ${pt[1]} L ${pt[0] + 0.5} ${pt[1] + 0.5}`;
							livePathDRef.current = initD;
							if (livePathRef.current?.setNativeProps) {
								livePathRef.current.setNativeProps({ d: initD, stroke: activeColor, strokeWidth: activeWidth });
							} else {
								setLiveStroke(next);
							}
						}
					}}
					onResponderMove={(e) => {
						const touches = (e.nativeEvent as any).touches || [];
						if (touches.length >= 2) {
							if (gestureModeRef.current !== 'panzoom' || !pinchStartRef.current) {
								gestureModeRef.current = 'panzoom';
								clearLivePath();
								setEraserCursor(null);
								startPinchFromTouches(touches);
								return;
							}
							const t0 = touches[0];
							const t1 = touches[1];
							const dx = Number(t1.pageX) - Number(t0.pageX);
							const dy = Number(t1.pageY) - Number(t0.pageY);
							const dist = Math.max(10, Math.hypot(dx, dy));
							const midPageX = (Number(t0.pageX) + Number(t1.pageX)) / 2;
							const midPageY = (Number(t0.pageY) + Number(t1.pageY)) / 2;
							const start = pinchStartRef.current;

							const nextScale = Math.max(0.1, Math.min(8, start.camera.scale * (dist / start.dist)));
							const panDx = midPageX - start.midPageX;
							const panDy = midPageY - start.midPageY;

							// Anchor world point under initial midpoint, keep it under current midpoint
							const anchorWorldX = start.camera.cx + start.startMidOffsetX / start.camera.scale;
							const anchorWorldY = start.camera.cy + start.startMidOffsetY / start.camera.scale;
							const curMidOffsetX = start.startMidOffsetX + panDx;
							const curMidOffsetY = start.startMidOffsetY + panDy;

							const nextCam: CanvasCamera = {
								cx: anchorWorldX - curMidOffsetX / nextScale,
								cy: anchorWorldY - curMidOffsetY / nextScale,
								scale: nextScale,
							};
							cameraRef.current = nextCam;
							setCamera(nextCam);
							return;
						}

						if (gestureModeRef.current === 'erase' && isTouchAllowedForDraw(e.nativeEvent)) {
							const pt = screenToWorldPoint(e.nativeEvent.locationX, e.nativeEvent.locationY);
							applyEraseAt(pt[0], pt[1]);
							return;
						}

						if (gestureModeRef.current === 'draw' && liveStrokeRef.current && isTouchAllowedForDraw(e.nativeEvent)) {
							const rawPt = screenToWorldPoint(e.nativeEvent.locationX, e.nativeEvent.locationY);
							const pts = liveStrokeRef.current.points;

							if (toolMode === 'line') {
								const p0 = pts[0];
								let p1: [number, number] = rawPt;
								const dx = Math.abs(rawPt[0] - p0[0]);
								const dy = Math.abs(rawPt[1] - p0[1]);
								// Light horizontal/vertical snap (~4 deg) for clean straight plans
								if (dx > 12 / cameraRef.current.scale && dy / Math.max(1, dx) < 0.07) {
									p1 = [rawPt[0], p0[1]];
								} else if (dy > 12 / cameraRef.current.scale && dx / Math.max(1, dy) < 0.07) {
									p1 = [p0[0], rawPt[1]];
								}
								liveStrokeRef.current.points = [p0, p1];
								livePathDRef.current = `M ${p0[0]} ${p0[1]} L ${p1[0]} ${p1[1]}`;
								if (livePathRef.current?.setNativeProps) {
									livePathRef.current.setNativeProps({ d: livePathDRef.current });
								} else {
									setLiveStroke({ ...liveStrokeRef.current, points: [p0, p1] });
								}
								return;
							}

							const pt = rawPt;
							const prev = pts[pts.length - 1];
							const minStep = 1.6 / cameraRef.current.scale;
							if (prev) {
								const dx = pt[0] - prev[0];
								const dy = pt[1] - prev[1];
								if (dx * dx + dy * dy < minStep * minStep) return;
							}
							pts.push(pt);
							livePathDRef.current = `${livePathDRef.current} L ${pt[0]} ${pt[1]}`;
							if (livePathRef.current?.setNativeProps) {
								livePathRef.current.setNativeProps({ d: livePathDRef.current });
							} else {
								setLiveStroke({ ...liveStrokeRef.current, points: [...pts] });
							}
						}
					}}
					onResponderRelease={(e) => {
						const remainingTouches = (e.nativeEvent as any).touches?.length || 0;
						if (gestureModeRef.current === 'panzoom') {
							if (remainingTouches === 0) {
								gestureModeRef.current = 'none';
								pinchStartRef.current = null;
							}
							return;
						}
						if (gestureModeRef.current === 'erase') {
							if (eraseStartSnapshotRef.current && eraseStartSnapshotRef.current !== draftStrokesRef.current) {
								const prev = eraseStartSnapshotRef.current;
								setUndoStack((st) => [...st.slice(-49), prev]);
								setRedoStack([]);
							}
							eraseStartSnapshotRef.current = null;
							gestureModeRef.current = 'none';
							setEraserCursor(null);
							return;
						}
						if (gestureModeRef.current === 'draw') {
							commitCurrentStroke();
						}
					}}
					onResponderTerminate={() => {
						if (gestureModeRef.current === 'draw') {
							commitCurrentStroke();
						} else {
							if (gestureModeRef.current === 'erase' && eraseStartSnapshotRef.current && eraseStartSnapshotRef.current !== draftStrokesRef.current) {
								const prev = eraseStartSnapshotRef.current;
								setUndoStack((st) => [...st.slice(-49), prev]);
								setRedoStack([]);
							}
							eraseStartSnapshotRef.current = null;
							gestureModeRef.current = 'none';
							pinchStartRef.current = null;
							setEraserCursor(null);
						}
					}}
				>
					<View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
						<Svg width="100%" height="100%" viewBox={`${viewLeft} ${viewTop} ${viewW} ${viewH}`}>
							<StaticGuidesAndStrokesLayer
								strokes={draftStrokes}
								backgroundImage={backgroundImage}
								showPaperGuides={showPaperGuides}
								cameraScale={camera.scale}
								borderColor={theme.border}
								textMutedColor={theme.textMuted}
							/>
							<Path
								ref={livePathRef}
								d={liveStroke ? pointsToSvgPath(liveStroke.points) : ''}
								stroke={liveStroke ? liveStroke.color : activeColor}
								strokeWidth={liveStroke ? liveStroke.width : activeWidth}
								strokeLinecap="round"
								strokeLinejoin="round"
								fill="none"
							/>
							{eraserCursor && (
								<Circle cx={eraserCursor.x} cy={eraserCursor.y} r={eraserRadiusWorld} stroke={theme.accentRed} strokeWidth={1.5 / camera.scale} fill="rgba(239, 68, 68, 0.12)" />
							)}
						</Svg>
					</View>

					{draftStrokes.length === 0 && !liveStroke && !backgroundImage && (
						<View pointerEvents="none" style={styles.emptyHint}>
							<Text style={[styles.emptyHintText, { color: theme.textMuted }]}>1 vinger of pen om te tekenen · 2 vingers om te zoomen en verplaatsen</Text>
						</View>
					)}
				</View>

				{/* Bottom 2-Button Bar: Weggooien | Opslaan */}
				<View style={[styles.bottomBar, { borderTopColor: theme.border, backgroundColor: theme.foreground }]}>
					<TouchableOpacity
						activeOpacity={0.8}
						disabled={saving}
						onPress={() => {
							void Haptics.selectionAsync().catch(() => {});
							onDiscard();
						}}
						style={[styles.bottomBtn, { backgroundColor: theme.recessed, borderColor: theme.border, borderWidth: 1 }]}
					>
						<Text style={[styles.bottomBtnText, { color: theme.text }]}>Weggooien</Text>
					</TouchableOpacity>

					<TouchableOpacity
						activeOpacity={0.85}
						disabled={saving}
						onPress={() => {
							void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
							void onSave(draftStrokes, backgroundImage);
						}}
						style={[styles.bottomBtn, { backgroundColor: theme.accent, opacity: saving ? 0.65 : 1 }]}
					>
						<Text style={[styles.bottomBtnText, { color: theme.accentOnPrimary }]}>{saving ? 'Opslaan...' : 'Opslaan'}</Text>
					</TouchableOpacity>
				</View>
			</SafeAreaView>

			<PdfRasterizerModal
				visible={pdfModalOpen}
				theme={theme}
				hasExistingBackground={Boolean(backgroundImage)}
				onClose={() => setPdfModalOpen(false)}
				onClearBackground={() => setBackgroundImage(null)}
				onSelectPage={(bg) => {
					setBackgroundImage(bg);
					const bgRect = getBackgroundWorldRect(bg);
					if (bgRect) {
						const fitScale = Math.max(0.2, Math.min(1.5, Math.min(stageSizeRef.current.width / bgRect.w, stageSizeRef.current.height / bgRect.h) * 0.92));
						const nextCam: CanvasCamera = { cx: 0, cy: 0, scale: fitScale };
						cameraRef.current = nextCam;
						setCamera(nextCam);
					}
				}}
			/>
		</Modal>
	);
}

const styles = StyleSheet.create({
	previewBox: {
		borderRadius: 10,
		borderWidth: 1,
		overflow: 'hidden',
	},
	fullRoot: {
		flex: 1,
	},
	topBar: {
		paddingTop: Platform.OS === 'android' ? 12 : 6,
		paddingBottom: 10,
		paddingHorizontal: 12,
		borderBottomWidth: 1,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		flexWrap: 'wrap',
		gap: 8,
	},
	toolGroup: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	toolDivider: {
		width: 1,
		height: 18,
		marginHorizontal: 2,
	},
	colorDot: {
		width: 15,
		height: 15,
		borderRadius: 8,
	},
	pickerTriggerBtn: {
		height: 28,
		paddingHorizontal: 8,
		borderRadius: 8,
		borderWidth: 1,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 5,
	},
	pickerPopover: {
		paddingHorizontal: 12,
		paddingVertical: 10,
		borderBottomWidth: 1,
		gap: 10,
	},
	colorGrid: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
	},
	colorSwatchBtn: {
		width: 34,
		height: 34,
		borderRadius: 17,
		borderWidth: 1.5,
		alignItems: 'center',
		justifyContent: 'center',
	},
	colorSwatchFill: {
		width: 24,
		height: 24,
		borderRadius: 12,
		borderWidth: 1,
	},
	hexRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	hexInput: {
		flex: 1,
		height: 30,
		borderRadius: 8,
		borderWidth: 1,
		paddingHorizontal: 10,
		fontSize: 12,
		fontWeight: '600',
	},
	widthRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
		flexWrap: 'wrap',
	},
	widthChoiceBtn: {
		minWidth: 44,
		height: 44,
		paddingHorizontal: 8,
		borderRadius: 10,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
		gap: 3,
	},
	pillBtn: {
		height: 28,
		paddingHorizontal: 10,
		borderRadius: 8,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	pillBtnText: {
		fontSize: 11,
		fontWeight: '700',
	},
	iconBtn: {
		width: 30,
		height: 28,
		borderRadius: 8,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	canvasStage: {
		flex: 1,
		overflow: 'hidden',
		position: 'relative',
	},
	emptyHint: {
		position: 'absolute',
		top: 0,
		left: 0,
		right: 0,
		bottom: 0,
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 28,
	},
	emptyHintText: {
		fontSize: 12,
		fontWeight: '600',
		textAlign: 'center',
	},
	bottomBar: {
		paddingHorizontal: 14,
		paddingVertical: 12,
		paddingBottom: Platform.OS === 'android' ? 16 : 12,
		borderTopWidth: 1,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
	},
	bottomBtn: {
		flex: 1,
		height: 40,
		borderRadius: 10,
		alignItems: 'center',
		justifyContent: 'center',
	},
	bottomBtnText: {
		fontSize: 13,
		fontWeight: '700',
	},
});
