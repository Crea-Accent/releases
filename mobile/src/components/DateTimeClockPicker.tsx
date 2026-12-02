/** @format */

import * as Haptics from 'expo-haptics';
import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Circle, Line, Svg } from 'react-native-svg';
import { ChevronLeft, ChevronRight } from '../icons';
import { type MobileThemePalette } from '../theme';

const WEEKDAYS_SHORT = ['Ma', 'Di', 'Wo', 'Do', 'Vr', 'Za', 'Zo'];
const MONTHS_NL = ['Januari', 'Februari', 'Maart', 'April', 'Mei', 'Juni', 'Juli', 'Augustus', 'September', 'Oktober', 'November', 'December'];

function toYMD(d: Date): string {
	const y = d.getFullYear();
	const m = String(d.getMonth() + 1).padStart(2, '0');
	const day = String(d.getDate()).padStart(2, '0');
	return `${y}-${m}-${day}`;
}

function parseYMD(str: string): Date {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str.trim());
	if (!m) return new Date();
	const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
	return Number.isNaN(d.getTime()) ? new Date() : d;
}

export function formatDutchDateDisplay(ymd: string): string {
	const d = parseYMD(ymd);
	const today = new Date();
	today.setHours(0, 0, 0, 0);
	const tomorrow = new Date(today);
	tomorrow.setDate(today.getDate() + 1);

	const targetKey = toYMD(d);
	const shortDate = d.toLocaleDateString('nl-BE', { weekday: 'short', day: 'numeric', month: 'short' });
	if (targetKey === toYMD(today)) return `Vandaag · ${d.toLocaleDateString('nl-BE', { day: 'numeric', month: 'short' })}`;
	if (targetKey === toYMD(tomorrow)) return `Morgen · ${d.toLocaleDateString('nl-BE', { day: 'numeric', month: 'short' })}`;
	return shortDate.charAt(0).toUpperCase() + shortDate.slice(1);
}

export function addMinutesToHHMM(hhmm: string, addMins: number): string {
	const [hStr, mStr] = hhmm.split(':');
	const base = (Number(hStr) || 0) * 60 + (Number(mStr) || 0);
	const next = Math.max(0, Math.min(23 * 60 + 55, base + addMins));
	const h = Math.floor(next / 60);
	const m = next % 60;
	return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function hhmmToMinutes(hhmm: string): number {
	const [hStr, mStr] = hhmm.split(':');
	return (Number(hStr) || 0) * 60 + (Number(mStr) || 0);
}

interface CalendarDatePickerProps {
	value: string;
	onChange: (nextYmd: string) => void;
	onDone?: () => void;
	theme: MobileThemePalette;
}

export function CalendarDatePicker({ value, onChange, onDone, theme }: CalendarDatePickerProps) {
	const selectedDate = useMemo(() => parseYMD(value), [value]);
	const [viewYear, setViewYear] = useState<number>(() => selectedDate.getFullYear());
	const [viewMonth, setViewMonth] = useState<number>(() => selectedDate.getMonth());

	const todayYmd = useMemo(() => toYMD(new Date()), []);

	const calendarCells = useMemo(() => {
		const firstOfMonth = new Date(viewYear, viewMonth, 1);
		const startOffset = (firstOfMonth.getDay() + 6) % 7; // Monday = 0
		const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

		const cells: Array<{ key: string; ymd: string | null; dayNum: number | null }> = [];
		for (let i = 0; i < startOffset; i++) {
			cells.push({ key: `pad-${i}`, ymd: null, dayNum: null });
		}
		for (let day = 1; day <= daysInMonth; day++) {
			const d = new Date(viewYear, viewMonth, day);
			cells.push({ key: toYMD(d), ymd: toYMD(d), dayNum: day });
		}
		return cells;
	}, [viewYear, viewMonth]);

	const shiftMonth = (delta: number) => {
		void Haptics.selectionAsync().catch(() => {});
		const next = new Date(viewYear, viewMonth + delta, 1);
		setViewYear(next.getFullYear());
		setViewMonth(next.getMonth());
	};

	const selectQuickOffset = (daysOffset: number) => {
		void Haptics.selectionAsync().catch(() => {});
		const d = new Date();
		d.setDate(d.getDate() + daysOffset);
		setViewYear(d.getFullYear());
		setViewMonth(d.getMonth());
		onChange(toYMD(d));
		onDone?.();
	};

	return (
		<View style={[styles.pickerContainer, { backgroundColor: theme.recessed, borderColor: theme.accentBorder }]}>
			{/* Quick Date Shortcuts */}
			<View style={styles.quickRow}>
				{[
					{ label: 'Vandaag', offset: 0 },
					{ label: 'Morgen', offset: 1 },
					{ label: '+2 dagen', offset: 2 },
					{ label: 'Volgende week', offset: 7 },
				].map((q) => {
					const target = new Date();
					target.setDate(target.getDate() + q.offset);
					const isCurrent = toYMD(target) === value;
					return (
						<TouchableOpacity
							key={q.label}
							activeOpacity={0.8}
							onPress={() => selectQuickOffset(q.offset)}
							style={[
								styles.quickChip,
								{
									backgroundColor: isCurrent ? theme.accent : theme.card,
									borderColor: isCurrent ? theme.accent : theme.border,
								},
							]}
						>
							<Text style={[styles.quickChipText, { color: isCurrent ? '#090b09' : theme.text }]}>{q.label}</Text>
						</TouchableOpacity>
					);
				})}
			</View>

			{/* Month Navigator */}
			<View style={styles.monthHeader}>
				<TouchableOpacity activeOpacity={0.75} onPress={() => shiftMonth(-1)} style={[styles.monthNavBtn, { backgroundColor: theme.card, borderColor: theme.border }]}>
					<ChevronLeft size={16} color={theme.text} strokeWidth={2.2} />
				</TouchableOpacity>
				<Text style={[styles.monthTitle, { color: theme.text }]}>
					{MONTHS_NL[viewMonth]} {viewYear}
				</Text>
				<TouchableOpacity activeOpacity={0.75} onPress={() => shiftMonth(1)} style={[styles.monthNavBtn, { backgroundColor: theme.card, borderColor: theme.border }]}>
					<ChevronRight size={16} color={theme.text} strokeWidth={2.2} />
				</TouchableOpacity>
			</View>

			{/* Weekday Headers */}
			<View style={styles.weekdayRow}>
				{WEEKDAYS_SHORT.map((wd) => (
					<View key={wd} style={styles.weekdayCell}>
						<Text style={[styles.weekdayText, { color: theme.textMuted }]}>{wd}</Text>
					</View>
				))}
			</View>

			{/* Days Grid */}
			<View style={styles.daysGrid}>
				{calendarCells.map((cell) => {
					if (!cell.ymd || !cell.dayNum) {
						return <View key={cell.key} style={styles.dayCell} />;
					}
					const isSelected = cell.ymd === value;
					const isToday = cell.ymd === todayYmd;
					return (
						<TouchableOpacity
							key={cell.key}
							activeOpacity={0.75}
							onPress={() => {
								void Haptics.selectionAsync().catch(() => {});
								onChange(cell.ymd!);
								onDone?.();
							}}
							style={[
								styles.dayCell,
								isSelected && { backgroundColor: theme.accent },
								!isSelected && isToday && { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder, borderWidth: 1 },
							]}
						>
							<Text
								style={[
									styles.dayNumText,
									{
										color: isSelected ? '#090b09' : isToday ? theme.accent : theme.text,
										fontWeight: isSelected || isToday ? '900' : '600',
									},
								]}
							>
								{cell.dayNum}
							</Text>
						</TouchableOpacity>
					);
				})}
			</View>
		</View>
	);
}

interface ClockTimePickerProps {
	label: string;
	value: string;
	referenceStartValue?: string;
	isEndTime?: boolean;
	onChange: (nextHHMM: string) => void;
	onDone?: () => void;
	theme: MobileThemePalette;
}

const DIAL_SIZE = 224;
const DIAL_CENTER = DIAL_SIZE / 2;
const OUTER_RADIUS = 84;
const INNER_RADIUS = 54;

const OUTER_HOURS = [12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23];
const INNER_HOURS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTE_STOPS = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

export function ClockTimePicker({ label, value, referenceStartValue, isEndTime = false, onChange, onDone, theme }: ClockTimePickerProps) {
	const [step, setStep] = useState<'hour' | 'minute'>('hour');

	const { hour, minute } = useMemo(() => {
		const [hStr, mStr] = (value || '08:30').split(':');
		const h = Math.max(0, Math.min(23, Number(hStr) || 8));
		const m = Math.max(0, Math.min(59, Number(mStr) || 0));
		return { hour: h, minute: m };
	}, [value]);

	const updateHour = (nextHour: number, autoAdvance = false) => {
		const clamped = ((nextHour % 24) + 24) % 24;
		const formatted = `${String(clamped).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
		if (formatted !== value) {
			void Haptics.selectionAsync().catch(() => {});
			onChange(formatted);
		}
		if (autoAdvance) {
			setStep('minute');
		}
	};

	const updateMinute = (nextMinute: number, finishOnRelease = false) => {
		const clamped = ((nextMinute % 60) + 60) % 60;
		const formatted = `${String(hour).padStart(2, '0')}:${String(clamped).padStart(2, '0')}`;
		if (formatted !== value) {
			void Haptics.selectionAsync().catch(() => {});
			onChange(formatted);
		}
		if (finishOnRelease) {
			onDone?.();
		}
	};

	const handleDialTouch = (e: any, isRelease: boolean) => {
		const locX = e?.nativeEvent?.locationX;
		const locY = e?.nativeEvent?.locationY;
		if (typeof locX !== 'number' || typeof locY !== 'number') return;

		const dx = locX - DIAL_CENTER;
		const dy = locY - DIAL_CENTER;
		const dist = Math.sqrt(dx * dx + dy * dy);
		if (dist < 14) return;

		// Angle in degrees where 12 o'clock (top) is 0 deg, clockwise 0..360
		let deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
		if (deg < 0) deg += 360;

		if (step === 'hour') {
			const sector = Math.round(deg / 30) % 12;
			const isInner = dist < (OUTER_RADIUS + INNER_RADIUS) / 2;
			const pickedHour = isInner ? INNER_HOURS[sector] : OUTER_HOURS[sector];
			updateHour(pickedHour, isRelease);
		} else {
			const minSector = Math.round(deg / 30) % 12;
			const pickedMinute = MINUTE_STOPS[minSector];
			updateMinute(pickedMinute, isRelease);
		}
	};

	// Hand coordinates for current selection
	const handCoords = useMemo(() => {
		if (step === 'hour') {
			const isInner = hour < 12;
			const sector = hour % 12;
			const rad = ((sector * 30 - 90) * Math.PI) / 180;
			const r = isInner ? INNER_RADIUS : OUTER_RADIUS;
			return {
				x: DIAL_CENTER + r * Math.cos(rad),
				y: DIAL_CENTER + r * Math.sin(rad),
			};
		}
		const rad = (((minute / 60) * 360 - 90) * Math.PI) / 180;
		return {
			x: DIAL_CENTER + OUTER_RADIUS * Math.cos(rad),
			y: DIAL_CENTER + OUTER_RADIUS * Math.sin(rad),
		};
	}, [step, hour, minute]);

	return (
		<View style={[styles.pickerContainer, { backgroundColor: theme.recessed, borderColor: theme.accentBorder }]}>
			{/* Digital Header with Uur / Minutentab */}
			<View style={styles.clockHeader}>
				<Text style={[styles.clockHeaderLabel, { color: theme.textMuted }]}>{label}</Text>
				<View style={styles.digitalDisplayRow}>
					<TouchableOpacity
						activeOpacity={0.8}
						onPress={() => {
							void Haptics.selectionAsync().catch(() => {});
							setStep('hour');
						}}
						style={[
							styles.digitalSegment,
							{
								backgroundColor: step === 'hour' ? theme.accent : theme.card,
								borderColor: step === 'hour' ? theme.accent : theme.border,
							},
						]}
					>
						<Text style={[styles.digitalSegmentText, { color: step === 'hour' ? '#090b09' : theme.text }]}>{String(hour).padStart(2, '0')}</Text>
					</TouchableOpacity>
					<Text style={[styles.digitalColon, { color: theme.text }]}>:</Text>
					<TouchableOpacity
						activeOpacity={0.8}
						onPress={() => {
							void Haptics.selectionAsync().catch(() => {});
							setStep('minute');
						}}
						style={[
							styles.digitalSegment,
							{
								backgroundColor: step === 'minute' ? theme.accent : theme.card,
								borderColor: step === 'minute' ? theme.accent : theme.border,
							},
						]}
					>
						<Text style={[styles.digitalSegmentText, { color: step === 'minute' ? '#090b09' : theme.text }]}>{String(minute).padStart(2, '0')}</Text>
					</TouchableOpacity>
				</View>
				<TouchableOpacity activeOpacity={0.8} onPress={onDone} style={[styles.donePill, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}>
					<Text style={[styles.donePillText, { color: theme.accent }]}>Klaar</Text>
				</TouchableOpacity>
			</View>

			{/* Interactive Analog Clock Dial */}
			<View style={styles.dialWrapper}>
				<View style={styles.dialTouchBox} onTouchStart={(e) => handleDialTouch(e, false)} onTouchMove={(e) => handleDialTouch(e, false)} onTouchEnd={(e) => handleDialTouch(e, true)}>
					<Svg width={DIAL_SIZE} height={DIAL_SIZE} viewBox={`0 0 ${DIAL_SIZE} ${DIAL_SIZE}`}>
						{/* Outer Clock Face Circle */}
						<Circle cx={DIAL_CENTER} cy={DIAL_CENTER} r={DIAL_CENTER - 4} fill={theme.card} stroke={theme.border} strokeWidth={1.5} />

						{/* Clock Hand Line + Center Pivot + Selection Bubble */}
						<Line x1={DIAL_CENTER} y1={DIAL_CENTER} x2={handCoords.x} y2={handCoords.y} stroke={theme.accent} strokeWidth={2.5} />
						<Circle cx={DIAL_CENTER} cy={DIAL_CENTER} r={4.5} fill={theme.accent} />
						<Circle cx={handCoords.x} cy={handCoords.y} r={16} fill={theme.accent} />
					</Svg>

					{step === 'hour' ? (
						<>
							{/* Outer 12..23 Hours Ring */}
							{OUTER_HOURS.map((h, i) => {
								const rad = ((i * 30 - 90) * Math.PI) / 180;
								const x = DIAL_CENTER + OUTER_RADIUS * Math.cos(rad);
								const y = DIAL_CENTER + OUTER_RADIUS * Math.sin(rad);
								const isSelected = hour === h;
								return (
									<View key={`out-${h}`} pointerEvents="none" style={[styles.dialLabelBubble, { left: x - 16, top: y - 16 }]}>
										<Text style={[styles.dialOuterText, { color: isSelected ? '#090b09' : theme.text }]}>{String(h).padStart(2, '0')}</Text>
									</View>
								);
							})}

							{/* Inner 00..11 Hours Ring */}
							{INNER_HOURS.map((h, i) => {
								const rad = ((i * 30 - 90) * Math.PI) / 180;
								const x = DIAL_CENTER + INNER_RADIUS * Math.cos(rad);
								const y = DIAL_CENTER + INNER_RADIUS * Math.sin(rad);
								const isSelected = hour === h;
								return (
									<View key={`in-${h}`} pointerEvents="none" style={[styles.dialLabelBubble, { left: x - 16, top: y - 16 }]}>
										<Text style={[styles.dialInnerText, { color: isSelected ? '#090b09' : theme.textMuted }]}>{String(h).padStart(2, '0')}</Text>
									</View>
								);
							})}
						</>
					) : (
						<>
							{/* 00..55 Minutes Ring */}
							{MINUTE_STOPS.map((m, i) => {
								const rad = ((i * 30 - 90) * Math.PI) / 180;
								const x = DIAL_CENTER + OUTER_RADIUS * Math.cos(rad);
								const y = DIAL_CENTER + OUTER_RADIUS * Math.sin(rad);
								const isSelected = minute === m;
								return (
									<View key={`min-${m}`} pointerEvents="none" style={[styles.dialLabelBubble, { left: x - 16, top: y - 16 }]}>
										<Text style={[styles.dialOuterText, { color: isSelected ? '#090b09' : theme.text }]}>{String(m).padStart(2, '0')}</Text>
									</View>
								);
							})}
						</>
					)}
				</View>
			</View>

			{/* Quick Presets Bar Below Dial */}
			{isEndTime && referenceStartValue ? (
				<View style={styles.quickRow}>
					{[
						{ label: '+30m', mins: 30 },
						{ label: '+1u', mins: 60 },
						{ label: '+1.5u', mins: 90 },
						{ label: '+2u', mins: 120 },
						{ label: '+3u', mins: 180 },
						{ label: '+4u', mins: 240 },
					].map((dur) => {
						const candidate = addMinutesToHHMM(referenceStartValue, dur.mins);
						const isCurrent = candidate === value;
						return (
							<TouchableOpacity
								key={dur.label}
								activeOpacity={0.8}
								onPress={() => {
									void Haptics.selectionAsync().catch(() => {});
									onChange(candidate);
									onDone?.();
								}}
								style={[
									styles.quickChip,
									{
										backgroundColor: isCurrent ? theme.accent : theme.card,
										borderColor: isCurrent ? theme.accent : theme.border,
									},
								]}
							>
								<Text style={[styles.quickChipText, { color: isCurrent ? '#090b09' : theme.text }]}>{dur.label}</Text>
							</TouchableOpacity>
						);
					})}
				</View>
			) : (
				<View style={styles.quickRow}>
					{['07:30', '08:00', '08:30', '09:00', '10:00', '13:00', '14:00', '15:00'].map((preset) => {
						const isCurrent = preset === value;
						return (
							<TouchableOpacity
								key={preset}
								activeOpacity={0.8}
								onPress={() => {
									void Haptics.selectionAsync().catch(() => {});
									onChange(preset);
									onDone?.();
								}}
								style={[
									styles.quickChip,
									{
										backgroundColor: isCurrent ? theme.accent : theme.card,
										borderColor: isCurrent ? theme.accent : theme.border,
									},
								]}
							>
								<Text style={[styles.quickChipText, { color: isCurrent ? '#090b09' : theme.text }]}>{preset}</Text>
							</TouchableOpacity>
						);
					})}
				</View>
			)}
		</View>
	);
}

const styles = StyleSheet.create({
	pickerContainer: {
		borderRadius: 18,
		borderWidth: 1,
		padding: 12,
		gap: 10,
	},
	quickRow: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 6,
		justifyContent: 'center',
	},
	quickChip: {
		paddingHorizontal: 10,
		paddingVertical: 6,
		borderRadius: 12,
		borderWidth: 1,
	},
	quickChipText: {
		fontSize: 11,
		fontWeight: '800',
	},
	monthHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 4,
	},
	monthNavBtn: {
		width: 32,
		height: 32,
		borderRadius: 10,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	monthTitle: {
		fontSize: 14,
		fontWeight: '800',
	},
	weekdayRow: {
		flexDirection: 'row',
	},
	weekdayCell: {
		width: '14.28%',
		alignItems: 'center',
		paddingVertical: 2,
	},
	weekdayText: {
		fontSize: 11,
		fontWeight: '700',
	},
	daysGrid: {
		flexDirection: 'row',
		flexWrap: 'wrap',
	},
	dayCell: {
		width: '14.28%',
		height: 36,
		borderRadius: 10,
		alignItems: 'center',
		justifyContent: 'center',
	},
	dayNumText: {
		fontSize: 13,
	},
	clockHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	clockHeaderLabel: {
		fontSize: 11,
		fontWeight: '800',
		letterSpacing: 0.7,
	},
	digitalDisplayRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 4,
	},
	digitalSegment: {
		paddingHorizontal: 12,
		paddingVertical: 6,
		borderRadius: 10,
		borderWidth: 1,
	},
	digitalSegmentText: {
		fontSize: 16,
		fontWeight: '900',
	},
	digitalColon: {
		fontSize: 16,
		fontWeight: '900',
	},
	donePill: {
		paddingHorizontal: 12,
		paddingVertical: 6,
		borderRadius: 12,
		borderWidth: 1,
	},
	donePillText: {
		fontSize: 12,
		fontWeight: '800',
	},
	dialWrapper: {
		alignItems: 'center',
		justifyContent: 'center',
		paddingVertical: 4,
	},
	dialTouchBox: {
		position: 'relative',
		width: DIAL_SIZE,
		height: DIAL_SIZE,
	},
	dialLabelBubble: {
		position: 'absolute',
		width: 32,
		height: 32,
		alignItems: 'center',
		justifyContent: 'center',
	},
	dialOuterText: {
		fontSize: 12,
		fontWeight: '800',
	},
	dialInnerText: {
		fontSize: 11,
		fontWeight: '700',
	},
});
