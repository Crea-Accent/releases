/** @format */

import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, View } from 'react-native';
import { Circle, G, Path, Rect, Svg, Text as SvgText } from 'react-native-svg';

export type MobileAgentAvatarState = 'idle' | 'thinking' | 'reading' | 'typing' | 'sleeping' | 'shy' | 'error' | 'offline';
export type MobileAgentAvatarSeason = 'none' | 'sinterklaas' | 'christmas' | 'halloween' | 'newyear' | 'valentine' | 'easter';

export interface MobileAgentAvatarProps {
	state?: MobileAgentAvatarState;
	size?: number;
	accentColor?: string;
	borderColor?: string;
	errorColor?: string;
	season?: MobileAgentAvatarSeason;
}

export function resolveMobileAgentSeason(date = new Date()): MobileAgentAvatarSeason {
	const month = date.getMonth();
	const day = date.getDate();
	if (month === 11 && day <= 6) return 'sinterklaas';
	if (month === 11) return 'christmas';
	if (month === 9 && day >= 20) return 'halloween';
	if (month === 0 && day <= 7) return 'newyear';
	if (month === 1 && day === 14) return 'valentine';
	if (month === 3 && day <= 7) return 'easter';
	return 'none';
}

export function resolveMobileAgentAvatarState(params: {
	serviceOnline?: boolean;
	geminiConfigured?: boolean;
	isStreaming?: boolean;
	isSleeping?: boolean;
	isShy?: boolean;
	messages?: Array<{ role?: string; content?: string; error?: boolean; toolCalls?: Array<{ running?: boolean }> }>;
}): MobileAgentAvatarState {
	const { serviceOnline = true, geminiConfigured = true, isStreaming = false, isSleeping = false, isShy = false, messages = [] } = params;
	if (!serviceOnline || !geminiConfigured) return 'offline';
	let latestAssistant: (typeof messages)[number] | undefined;
	for (let i = messages.length - 1; i >= 0; i--) {
		if (messages[i]?.role === 'assistant') {
			latestAssistant = messages[i];
			break;
		}
	}
	if (latestAssistant?.toolCalls?.some((tc) => tc.running)) return 'reading';
	if (latestAssistant?.error) return 'error';
	if (isShy) return 'shy';
	if (isStreaming) {
		return latestAssistant?.content && latestAssistant.content.trim().length > 0 ? 'typing' : 'thinking';
	}
	if (isSleeping) return 'sleeping';
	return 'idle';
}

export function MobileAgentAvatar({ state = 'idle', size = 28, accentColor = '#a4b795', borderColor = '#4a5248', errorColor = '#ef4444', season }: MobileAgentAvatarProps) {
	const isOffline = state === 'offline';
	const isSleeping = state === 'sleeping' || isOffline;
	const isShy = state === 'shy';
	const isError = state === 'error';
	const isThinking = state === 'thinking';
	const isReading = state === 'reading';
	const isTyping = state === 'typing';

	const activeSeason = season ?? resolveMobileAgentSeason();
	const isSinterklaas = activeSeason === 'sinterklaas';
	const isChristmas = activeSeason === 'christmas';
	const isHalloween = activeSeason === 'halloween';
	const isNewYear = activeSeason === 'newyear';
	const isValentine = activeSeason === 'valentine';
	const isEaster = activeSeason === 'easter';

	const headFill = isHalloween ? '#e07a22' : accentColor;
	const eyeColor = isError ? errorColor : isOffline ? 'rgba(244, 243, 238, 0.7)' : isHalloween ? '#ffbe4d' : isValentine ? '#ff6b8b' : '#f4f3ee';

	const bounceAnim = useRef(new Animated.Value(0)).current;
	const tiltAnim = useRef(new Animated.Value(0)).current;
	const wakeAnim = useRef(new Animated.Value(0)).current;
	const prevStateRef = useRef<MobileAgentAvatarState>(state);
	const [isWakingUp, setIsWakingUp] = useState(false);

	useEffect(() => {
		const prev = prevStateRef.current;
		prevStateRef.current = state;
		if ((prev === 'error' || prev === 'offline' || prev === 'sleeping') && state !== 'error' && state !== 'offline' && state !== 'sleeping') {
			setIsWakingUp(true);
			(wakeAnim as any).setValue(0);
			Animated.timing(wakeAnim, {
				toValue: 1,
				duration: 620,
				easing: Easing.inOut(Easing.ease),
				useNativeDriver: true,
			}).start(() => setIsWakingUp(false));
		}
	}, [state, wakeAnim]);

	useEffect(() => {
		const dur = isTyping ? 260 : isThinking ? 650 : 1500;
		const bounceLoop = Animated.loop(
			Animated.sequence([
				Animated.timing(bounceAnim, { toValue: 1, duration: dur, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
				Animated.timing(bounceAnim, { toValue: 0, duration: dur, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
			])
		);
		bounceLoop.start();

		let tiltLoop: Animated.CompositeAnimation | null = null;
		if (isThinking || isShy || isReading) {
			const tiltDur = isShy ? 1100 : isReading ? 750 : 1200;
			tiltLoop = Animated.loop(
				Animated.sequence([
					Animated.timing(tiltAnim, { toValue: 1, duration: tiltDur, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
					Animated.timing(tiltAnim, { toValue: -1, duration: tiltDur * 2, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
					Animated.timing(tiltAnim, { toValue: 0, duration: tiltDur, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
				])
			);
			tiltLoop.start();
		} else {
			(tiltAnim as any).setValue(0);
		}

		return () => {
			bounceLoop.stop();
			tiltLoop?.stop();
		};
	}, [bounceAnim, tiltAnim, isThinking, isTyping, isShy, isReading]);

	const translateY = (bounceAnim as any).interpolate({
		inputRange: [0, 1],
		outputRange: [0, isTyping ? -2.2 : isThinking ? -1.4 : isSleeping ? -1.1 : -0.9],
	});

	const wakeTranslateX = (wakeAnim as any).interpolate({
		inputRange: [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1],
		outputRange: [0, -3.5, 3.5, -3, 3, -1.8, 1.8, 0],
	});

	const wakeRotate = (wakeAnim as any).interpolate({
		inputRange: [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1],
		outputRange: ['0deg', '-13deg', '13deg', '-10deg', '10deg', '-5deg', '5deg', '0deg'],
	});

	const swayRotate = (tiltAnim as any).interpolate({
		inputRange: [-1, 0, 1],
		outputRange: isShy ? ['-5deg', '0deg', '5deg'] : isReading ? ['-1.5deg', '0deg', '1.5deg'] : ['-3deg', '0deg', '3deg'],
	});

	return (
		<Animated.View
			style={{
				width: size,
				height: size,
				alignItems: 'center',
				justifyContent: 'center',
				transform: isWakingUp ? [{ translateX: wakeTranslateX }, { rotate: wakeRotate }] : [{ translateY }, { rotate: swayRotate }],
			}}
		>
			<View style={{ width: size, height: size }}>
				<Svg viewBox="0 0 36 36" width={size} height={size} fill="none">
					{/* Zzz when sleeping or offline */}
					{isSleeping && (
						<G>
							<SvgText x="24.5" y="10.5" fontSize="5" fontWeight="700" fill="#9ca3af">
								z
							</SvgText>
							<SvgText x="27.2" y="7.5" fontSize="6.5" fontWeight="700" fill="#9ca3af">
								Z
							</SvgText>
							<SvgText x="30" y="4.5" fontSize="7.5" fontWeight="700" fill="#9ca3af">
								Z
							</SvgText>
						</G>
					)}
					{/* Thought cloud when thinking */}
					{isThinking && (
						<G>
							<Circle cx="24.5" cy="9.2" r="1.15" fill="#f4f3ee" stroke="#141615" strokeWidth="0.9" />
							<Circle cx="26.5" cy="6.6" r="1.65" fill="#f4f3ee" stroke="#141615" strokeWidth="0.9" />
							<Path
								d="M23.5 5.4 C21.8 5.4 20.6 4.2 20.6 2.7 C20.6 1.3 21.6 0.2 22.9 0 C23.4 -1.6 24.9 -2.7 26.7 -2.7 C28.1 -2.7 29.4 -2 30.1 -0.9 C30.6 -1.1 31.1 -1.2 31.7 -1.2 C33.5 -1.2 35 0.2 35 2 C36.2 2.3 37 3.3 37 4.5 C37 5.9 35.8 7 34.3 7 L23.8 7 C22.5 7 21.6 6.3 21.4 5.4 Z"
								fill="#f4f3ee"
								stroke="#141615"
								strokeWidth="1.05"
								strokeLinejoin="round"
							/>
							<Circle cx="25.8" cy="2.4" r="1.05" fill="#141615" />
							<Circle cx="29.0" cy="2.4" r="1.05" fill="#141615" />
							<Circle cx="32.2" cy="2.4" r="1.05" fill="#141615" />
						</G>
					)}

					{/* Easter ears */}
					{isEaster && (
						<G>
							<Rect
								x="9.5"
								y="-2"
								width="4.5"
								height="11"
								rx="2.25"
								fill={accentColor}
								fillOpacity={isOffline ? 0.45 : 0.95}
								stroke={borderColor}
								strokeOpacity={0.2}
								strokeWidth="0.9"
							/>
							<Rect x="10.8" y="0" width="2" height="7" rx="1" fill="#f5b7c6" fillOpacity={0.75} />
							<Rect x="22" y="-2" width="4.5" height="11" rx="2.25" fill={accentColor} fillOpacity={isOffline ? 0.45 : 0.95} stroke={borderColor} strokeOpacity={0.2} strokeWidth="0.9" />
							<Rect x="23.2" y="0" width="2" height="7" rx="1" fill="#f5b7c6" fillOpacity={0.75} />
						</G>
					)}

					{/* Squircle head */}
					<Rect
						x="4"
						y="7.5"
						width="28"
						height="25.5"
						rx={isHalloween ? 10.5 : 8.5}
						fill={headFill}
						fillOpacity={isOffline ? 0.45 : 0.95}
						stroke={borderColor}
						strokeOpacity={0.22}
						strokeWidth="1"
					/>

					{/* Pumpkin details */}
					{isHalloween && (
						<G>
							<Path d="M16 7.5 C16 4.2 18.2 2.8 20 3.2 C19 4.8 18.6 6.2 18.8 7.5 Z" fill="#4f7c3c" />
							<Path d="M11.5 8.2 Q9.5 20.2 11.5 32.3" stroke="#b85912" strokeOpacity={0.45} strokeWidth="1" />
							<Path d="M24.5 8.2 Q26.5 20.2 24.5 32.3" stroke="#b85912" strokeOpacity={0.45} strokeWidth="1" />
						</G>
					)}

					{/* Dark visor */}
					<Rect x="7.5" y="13.5" width="21" height="12.5" rx="5.2" fill="#141615" />

					{/* Subtle scanning highlight when reading tools */}
					{isReading && <Rect x="15.5" y="15" width="5" height="9.5" rx="2" fill={accentColor} fillOpacity={0.25} />}

					{/* Pink blush cheeks when shy */}
					{isShy && (
						<G opacity={0.85}>
							<Rect x="8.6" y="20" width="4.2" height="2.2" rx="1.1" fill="#ff8fa3" />
							<Rect x="23.2" y="20" width="4.2" height="2.2" rx="1.1" fill="#ff8fa3" />
						</G>
					)}

					{/* Eyes */}
					{isError ? (
						<G stroke={eyeColor} strokeWidth="1.55" strokeLinecap="round">
							<Path d="M12.1 16.4 L15.3 19.6 M15.3 16.4 L12.1 19.6" />
							<Path d="M20.7 16.4 L23.9 19.6 M23.9 16.4 L20.7 19.6" />
						</G>
					) : isShy ? (
						<G>
							<Path d="M11.8 18.6 Q13.7 16.3 15.6 18.6" stroke={eyeColor} strokeWidth="1.65" strokeLinecap="round" />
							<Path d="M20.4 18.6 Q22.3 16.3 24.2 18.6" stroke={eyeColor} strokeWidth="1.65" strokeLinecap="round" />
						</G>
					) : isSleeping ? (
						<G>
							<Rect x="12.2" y="17.5" width="3.1" height="1.2" rx="0.6" fill={eyeColor} />
							<Rect x="20.7" y="17.5" width="3.1" height="1.2" rx="0.6" fill={eyeColor} />
						</G>
					) : (
						<G>
							<Rect x="12.2" y="15.8" width="3.1" height="4.3" rx="1.55" fill={eyeColor} />
							<Rect x="20.7" y="15.8" width="3.1" height="4.3" rx="1.55" fill={eyeColor} />
						</G>
					)}

					{/* Expressive mouth */}
					{isTyping ? (
						<Rect x="15.7" y="21.9" width="4.6" height="2.4" rx="1.2" fill={eyeColor} />
					) : isThinking ? (
						<Path d="M15.6 23.2 Q18 22.4 20.4 23.4" stroke={eyeColor} strokeWidth="1.4" strokeLinecap="round" />
					) : isReading ? (
						<Path d="M15.5 23.2 L20.5 23.2" stroke={eyeColor} strokeWidth="1.35" strokeLinecap="round" />
					) : isError ? (
						<Path d="M15 24 Q18 21.9 21 24" stroke={eyeColor} strokeWidth="1.45" strokeLinecap="round" />
					) : isSleeping ? (
						<Circle cx="18" cy="23.2" r="1.15" fill={eyeColor} />
					) : isShy ? (
						<Path d="M15.6 22.8 Q16.8 24.1 18 22.8 Q19.2 24.1 20.4 22.8" stroke="#ff8fa3" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
					) : isHalloween ? (
						<Path d="M14.2 22.4 L15.6 23.8 L17 22.4 L18 23.8 L19 22.4 L20.4 23.8 L21.8 22.4" stroke={eyeColor} strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
					) : (
						<Path d="M15.1 22.5 Q18 24.4 20.9 22.5" stroke={eyeColor} strokeWidth="1.4" strokeLinecap="round" />
					)}

					{/* Sinterklaas miter (Dec 1-6) */}
					{isSinterklaas && (
						<G>
							<Path d="M9.5 8.6 L11.2 1.2 L18 -2.8 L24.8 1.2 L26.5 8.6 Z" fill="#c92a2a" stroke="#e3b341" strokeWidth="1.05" strokeLinejoin="round" />
							<Path d="M18 -0.6 L18 6.4 M14.8 2.6 L21.2 2.6" stroke="#e3b341" strokeWidth="1.25" strokeLinecap="round" />
							<Rect x="9.3" y="6.8" width="17.4" height="2.2" rx="1" fill="#e3b341" />
						</G>
					)}

					{/* Santa hat (Dec 7-31) */}
					{isChristmas && (
						<G>
							<Path d="M7.2 9.4 C8.2 3.2 15.2 0.8 22.4 3.4 C25.2 4.4 27 6.2 27.6 8.2 L24.5 9.2 Z" fill="#d9383a" stroke="#141615" strokeWidth="0.7" strokeLinejoin="round" />
							<Rect x="6" y="6.6" width="21.5" height="3.6" rx="1.8" fill="#f4f3ee" stroke="#141615" strokeWidth="0.65" />
							<Circle cx="27.5" cy="8.3" r="2.2" fill="#f4f3ee" stroke="#141615" strokeWidth="0.65" />
						</G>
					)}

					{/* New Year party hat */}
					{isNewYear && (
						<G>
							<Path d="M12 8.2 L18 -0.8 L24 8.2 Z" fill="#1e2022" stroke="#e3b341" strokeWidth="0.9" strokeLinejoin="round" />
							<Circle cx="18" cy="-0.8" r="1.7" fill="#e3b341" />
							<Path d="M14.5 4.8 L21.5 4.8" stroke="#e3b341" strokeWidth="1" strokeLinecap="round" />
						</G>
					)}
				</Svg>
			</View>
		</Animated.View>
	);
}
