/** @format */

import * as Haptics from 'expo-haptics';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Platform, SafeAreaView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Path, Rect, Svg, Text as SvgText } from 'react-native-svg';
import { type CalendarPenStroke } from '../api';
import { RotateCcw, Trash2 } from '../icons';
import { type MobileThemePalette } from '../theme';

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

export function buildSketchSvgBase64(strokes: CalendarPenStroke[], backgroundHex = '#ffffff'): string {
	const box = computeStrokesViewBox(strokes);
	const paths = strokes
		.filter((s) => Array.isArray(s.points) && s.points.length > 0)
		.map((s) => `<path d="${pointsToSvgPath(s.points)}" stroke="${s.color}" stroke-width="${s.width}" stroke-linecap="round" stroke-linejoin="round" fill="none" />`)
		.join('');
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.x} ${box.y} ${box.w} ${box.h}"><rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" fill="${backgroundHex}" />${paths}</svg>`;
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
	onSave: (nextStrokes: CalendarPenStroke[]) => void | Promise<void>;
	saving?: boolean;
}

interface CanvasCamera {
	cx: number;
	cy: number;
	scale: number;
}

const StaticGuidesAndStrokesLayer = React.memo(function StaticGuidesAndStrokesLayer({
	strokes,
	showPaperGuides,
	cameraScale,
	borderColor,
	textMutedColor,
}: {
	strokes: CalendarPenStroke[];
	showPaperGuides: boolean;
	cameraScale: number;
	borderColor: string;
	textMutedColor: string;
}) {
	const guideStrokeWidth = 1 / cameraScale;
	const guideDash = `${6 / cameraScale} ${6 / cameraScale}`;
	const guideFontSize = 11 / cameraScale;

	return (
		<>
			{showPaperGuides &&
				PAPER_FORMATS.map((fmt) => {
					const rx = -fmt.w / 2;
					const ry = -fmt.h / 2;
					return (
						<React.Fragment key={fmt.id}>
							<Rect x={rx} y={ry} width={fmt.w} height={fmt.h} stroke={borderColor} strokeWidth={guideStrokeWidth} strokeDasharray={guideDash} fill="none" />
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
	const [activeColor, setActiveColor] = useState<string>(defaultInk);
	const [activeWidth, setActiveWidth] = useState<number>(4);
	const [penOnlyMode, setPenOnlyMode] = useState<boolean>(false);
	const [showPaperGuides, setShowPaperGuides] = useState<boolean>(true);
	const [liveStroke, setLiveStroke] = useState<CalendarPenStroke | null>(null);

	// Infinite SVG camera (cx, cy = world center of viewport; scale = pixels per world unit)
	const [camera, setCamera] = useState<CanvasCamera>({ cx: 0, cy: 0, scale: 1 });
	const [stageSize, setStageSize] = useState<{ width: number; height: number }>({ width: 360, height: 520 });
	const cameraRef = useRef<CanvasCamera>({ cx: 0, cy: 0, scale: 1 });
	const stageSizeRef = useRef<{ width: number; height: number }>({ width: 360, height: 520 });
	const gestureModeRef = useRef<'none' | 'draw' | 'panzoom'>('none');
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
		if (visible) {
			setDraftStrokes(initialStrokes);
			setLiveStroke(null);
			liveStrokeRef.current = null;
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
		}
	}, [visible, initialStrokes]);

	const colorChoices = [
		{ id: 'ink', color: defaultInk },
		{ id: 'accent', color: theme.accent },
		{ id: 'blue', color: '#3b82f6' },
		{ id: 'red', color: '#ef4444' },
	];

	const widthChoices = [
		{ id: 'thin', width: 2.5, dot: 5 },
		{ id: 'med', width: 5, dot: 8 },
		{ id: 'thick', width: 9, dot: 12 },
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
			setDraftStrokes((prev) => [...prev, current]);
		}
		clearLivePath();
		gestureModeRef.current = 'none';
		pinchStartRef.current = null;
	};

	const viewW = Math.max(1, stageSize.width) / camera.scale;
	const viewH = Math.max(1, stageSize.height) / camera.scale;
	const viewLeft = camera.cx - viewW / 2;
	const viewTop = camera.cy - viewH / 2;

	return (
		<Modal visible={visible} animationType="slide" onRequestClose={onDiscard}>
			<SafeAreaView style={[styles.fullRoot, { backgroundColor: theme.background }]}>
				{/* Top Pen Options Toolbar */}
				<View style={[styles.topBar, { borderBottomColor: theme.border, backgroundColor: theme.foreground }]}>
					<View style={styles.toolGroup}>
						{colorChoices.map((c) => {
							const active = activeColor === c.color;
							return (
								<TouchableOpacity
									key={c.id}
									activeOpacity={0.8}
									onPress={() => {
										void Haptics.selectionAsync().catch(() => {});
										setActiveColor(c.color);
									}}
									style={[
										styles.colorDotWrap,
										{
											borderColor: active ? theme.accent : theme.border,
											backgroundColor: active ? theme.accentSoft : 'transparent',
										},
									]}
								>
									<View style={[styles.colorDot, { backgroundColor: c.color }]} />
								</TouchableOpacity>
							);
						})}

						<View style={[styles.toolDivider, { backgroundColor: theme.border }]} />

						{widthChoices.map((w) => {
							const active = activeWidth === w.width;
							return (
								<TouchableOpacity
									key={w.id}
									activeOpacity={0.8}
									onPress={() => {
										void Haptics.selectionAsync().catch(() => {});
										setActiveWidth(w.width);
									}}
									style={[
										styles.widthBtn,
										{
											borderColor: active ? theme.accent : theme.border,
											backgroundColor: active ? theme.accentSoft : 'transparent',
										},
									]}
								>
									<View style={{ width: w.dot, height: w.dot, borderRadius: w.dot / 2, backgroundColor: active ? theme.accent : theme.textMuted }} />
								</TouchableOpacity>
							);
						})}
					</View>

					<View style={styles.toolGroup}>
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
							<Text style={[styles.pillBtnText, { color: penOnlyMode ? theme.accent : theme.textMuted }]}>Alleen pen</Text>
						</TouchableOpacity>

						{(Math.abs(camera.scale - 1) > 0.02 || Math.abs(camera.cx) > 2 || Math.abs(camera.cy) > 2) && (
							<TouchableOpacity activeOpacity={0.8} onPress={handleResetZoom} style={[styles.pillBtn, { backgroundColor: theme.card, borderColor: theme.border }]}>
								<Text style={[styles.pillBtnText, { color: theme.text }]}>{Math.round(camera.scale * 100)}%</Text>
							</TouchableOpacity>
						)}

						<TouchableOpacity
							activeOpacity={0.8}
							disabled={draftStrokes.length === 0}
							onPress={() => {
								void Haptics.selectionAsync().catch(() => {});
								setDraftStrokes((prev) => prev.slice(0, -1));
							}}
							style={[styles.iconBtn, { backgroundColor: theme.card, borderColor: theme.border, opacity: draftStrokes.length === 0 ? 0.4 : 1 }]}
						>
							<RotateCcw size={15} color={theme.text} strokeWidth={2.2} />
						</TouchableOpacity>

						<TouchableOpacity
							activeOpacity={0.8}
							disabled={draftStrokes.length === 0}
							onPress={() => {
								void Haptics.selectionAsync().catch(() => {});
								setDraftStrokes([]);
							}}
							style={[styles.iconBtn, { backgroundColor: theme.card, borderColor: theme.border, opacity: draftStrokes.length === 0 ? 0.4 : 1 }]}
						>
							<Trash2 size={15} color={theme.accentRed} strokeWidth={2.2} />
						</TouchableOpacity>
					</View>
				</View>

				{/* Infinite Fullscreen Non-Scrollable Canvas (1 finger/pen = draw, 2 fingers = zoom & pan) */}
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
						const touches = (e.nativeEvent as any).touches || [];
						if (touches.length >= 2) {
							gestureModeRef.current = 'panzoom';
							clearLivePath();
							startPinchFromTouches(touches);
							return;
						}
						if (touches.length === 1 && isTouchAllowedForDraw(e.nativeEvent)) {
							gestureModeRef.current = 'draw';
							const pt = screenToWorldPoint(e.nativeEvent.locationX, e.nativeEvent.locationY);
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

						if (gestureModeRef.current === 'draw' && liveStrokeRef.current && isTouchAllowedForDraw(e.nativeEvent)) {
							const pt = screenToWorldPoint(e.nativeEvent.locationX, e.nativeEvent.locationY);
							const pts = liveStrokeRef.current.points;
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
						if (gestureModeRef.current === 'draw') {
							commitCurrentStroke();
						}
					}}
					onResponderTerminate={() => {
						if (gestureModeRef.current === 'draw') {
							commitCurrentStroke();
						} else {
							gestureModeRef.current = 'none';
							pinchStartRef.current = null;
						}
					}}
				>
					<View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
						<Svg width="100%" height="100%" viewBox={`${viewLeft} ${viewTop} ${viewW} ${viewH}`}>
							<StaticGuidesAndStrokesLayer
								strokes={draftStrokes}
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
						</Svg>
					</View>

					{draftStrokes.length === 0 && !liveStroke && (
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
							void onSave(draftStrokes);
						}}
						style={[styles.bottomBtn, { backgroundColor: theme.accent, opacity: saving ? 0.65 : 1 }]}
					>
						<Text style={[styles.bottomBtnText, { color: theme.accentOnPrimary }]}>{saving ? 'Opslaan...' : 'Opslaan'}</Text>
					</TouchableOpacity>
				</View>
			</SafeAreaView>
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
	colorDotWrap: {
		width: 28,
		height: 28,
		borderRadius: 14,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	colorDot: {
		width: 15,
		height: 15,
		borderRadius: 8,
	},
	widthBtn: {
		width: 28,
		height: 28,
		borderRadius: 8,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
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
