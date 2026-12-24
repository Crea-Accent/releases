/** @format */

declare module 'react-native' {
	import * as React from 'react';

	export interface ViewStyle {
		display?: 'none' | 'flex';
		flex?: number;
		flexDirection?: 'row' | 'column' | 'row-reverse' | 'column-reverse';
		flexWrap?: 'wrap' | 'nowrap' | 'wrap-reverse';
		alignItems?: 'flex-start' | 'flex-end' | 'center' | 'stretch' | 'baseline';
		justifyContent?: 'flex-start' | 'flex-end' | 'center' | 'space-between' | 'space-around' | 'space-evenly';
		alignSelf?: 'auto' | 'flex-start' | 'flex-end' | 'center' | 'stretch';
		padding?: number;
		paddingHorizontal?: number;
		paddingVertical?: number;
		paddingTop?: number;
		paddingBottom?: number;
		paddingLeft?: number;
		paddingRight?: number;
		margin?: number;
		marginHorizontal?: number;
		marginVertical?: number;
		marginTop?: number;
		marginBottom?: number;
		marginLeft?: number;
		marginRight?: number;
		gap?: number;
		rowGap?: number;
		columnGap?: number;
		width?: number | string;
		height?: number | string;
		minWidth?: number | string;
		minHeight?: number | string;
		maxWidth?: number | string;
		maxHeight?: number | string;
		backgroundColor?: string;
		borderRadius?: number;
		borderTopLeftRadius?: number;
		borderTopRightRadius?: number;
		borderBottomLeftRadius?: number;
		borderBottomRightRadius?: number;
		borderWidth?: number;
		borderTopWidth?: number;
		borderBottomWidth?: number;
		borderLeftWidth?: number;
		borderRightWidth?: number;
		borderColor?: string;
		borderTopColor?: string;
		borderBottomColor?: string;
		borderLeftColor?: string;
		borderRightColor?: string;
		opacity?: number;
		overflow?: 'visible' | 'hidden' | 'scroll';
		position?: 'absolute' | 'relative';
		top?: number | string;
		bottom?: number | string;
		left?: number | string;
		right?: number | string;
		zIndex?: number;
		shadowColor?: string;
		shadowOffset?: { width: number; height: number };
		shadowOpacity?: number;
		shadowRadius?: number;
		elevation?: number;
		transform?: Array<Record<string, any>>;
	}

	export interface TextStyle extends ViewStyle {
		color?: string;
		fontSize?: number;
		fontWeight?: 'normal' | 'bold' | '100' | '200' | '300' | '400' | '500' | '600' | '700' | '800' | '900';
		fontFamily?: string;
		letterSpacing?: number;
		lineHeight?: number;
		textAlign?: 'auto' | 'left' | 'right' | 'center' | 'justify';
		textAlignVertical?: 'auto' | 'top' | 'bottom' | 'center';
		textTransform?: 'none' | 'uppercase' | 'lowercase' | 'capitalize';
		textDecorationLine?: 'none' | 'underline' | 'line-through' | 'underline line-through';
	}

	export type StyleProp<T> = T | ReadonlyArray<StyleProp<T>> | null | undefined | false;

	export interface GestureResponderEvent {
		nativeEvent: {
			pageX: number;
			pageY: number;
			locationX: number;
			locationY: number;
			touchType?: string;
			pointerType?: string;
		};
	}

	export interface ViewProps {
		ref?: React.Ref<any>;
		style?: StyleProp<ViewStyle>;
		pointerEvents?: 'box-none' | 'none' | 'box-only' | 'auto';
		onLayout?: (event: { nativeEvent: { layout: { x: number; y: number; width: number; height: number } } }) => void;
		onTouchStart?: (event: GestureResponderEvent) => void;
		onTouchMove?: (event: GestureResponderEvent) => void;
		onTouchEnd?: (event: GestureResponderEvent) => void;
		onTouchCancel?: (event: GestureResponderEvent) => void;
		onStartShouldSetResponder?: (event: GestureResponderEvent) => boolean;
		onMoveShouldSetResponder?: (event: GestureResponderEvent) => boolean;
		onResponderTerminationRequest?: (event: GestureResponderEvent) => boolean;
		onResponderGrant?: (event: GestureResponderEvent) => void;
		onResponderMove?: (event: GestureResponderEvent) => void;
		onResponderRelease?: (event: GestureResponderEvent) => void;
		onResponderTerminate?: (event: GestureResponderEvent) => void;
		children?: React.ReactNode;
	}

	export interface TextProps {
		style?: StyleProp<TextStyle>;
		numberOfLines?: number;
		children?: React.ReactNode;
	}

	export interface TouchableOpacityProps extends ViewProps {
		onPress?: () => void;
		onLongPress?: (event: GestureResponderEvent) => void;
		delayLongPress?: number;
		activeOpacity?: number;
		disabled?: boolean;
		accessibilityLabel?: string;
	}

	export interface TextInputProps {
		ref?: React.Ref<any>;
		style?: StyleProp<TextStyle>;
		value?: string;
		onChangeText?: (text: string) => void;
		placeholder?: string;
		placeholderTextColor?: string;
		autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
		autoCorrect?: boolean;
		autoFocus?: boolean;
		maxLength?: number;
		keyboardType?: 'default' | 'email-address' | 'numeric' | 'url';
		secureTextEntry?: boolean;
		multiline?: boolean;
		numberOfLines?: number;
		returnKeyType?: 'done' | 'go' | 'next' | 'search' | 'send' | string;
		onSubmitEditing?: () => void;
	}

	export interface ScrollViewProps extends ViewProps {
		ref?: React.Ref<any>;
		contentContainerStyle?: StyleProp<ViewStyle>;
		showsVerticalScrollIndicator?: boolean;
		showsHorizontalScrollIndicator?: boolean;
		horizontal?: boolean;
		scrollEnabled?: boolean;
		nestedScrollEnabled?: boolean;
		keyboardShouldPersistTaps?: 'always' | 'never' | 'handled' | boolean;
		scrollEventThrottle?: number;
		onScroll?: (event: {
			nativeEvent: {
				contentOffset: { x: number; y: number };
				layoutMeasurement: { width: number; height: number };
				contentSize: { width: number; height: number };
			};
		}) => void;
		refreshControl?: React.ReactElement;
	}

	export interface RefreshControlProps {
		refreshing: boolean;
		onRefresh: () => void;
		tintColor?: string;
		colors?: string[];
	}

	export interface SwitchProps {
		value?: boolean;
		onValueChange?: (value: boolean) => void;
		trackColor?: { false?: string; true?: string };
		thumbColor?: string;
		disabled?: boolean;
	}

	export interface ActivityIndicatorProps {
		size?: 'small' | 'large' | number;
		color?: string;
		style?: StyleProp<ViewStyle>;
	}

	export interface ModalProps {
		visible?: boolean;
		transparent?: boolean;
		animationType?: 'none' | 'slide' | 'fade';
		onRequestClose?: () => void;
		children?: React.ReactNode;
	}

	export interface ImageProps {
		source: { uri: string } | number;
		style?: StyleProp<ViewStyle>;
		resizeMode?: 'cover' | 'contain' | 'stretch' | 'repeat' | 'center';
	}

	export const Image: React.ComponentType<ImageProps>;
	export const View: React.ComponentType<ViewProps>;
	export const Text: React.ComponentType<TextProps>;
	export const TouchableOpacity: React.ComponentType<TouchableOpacityProps>;
	export const TextInput: React.ComponentType<TextInputProps>;
	export const ScrollView: React.ComponentType<ScrollViewProps>;
	export const RefreshControl: React.ComponentType<RefreshControlProps>;
	export const Switch: React.ComponentType<SwitchProps>;
	export const ActivityIndicator: React.ComponentType<ActivityIndicatorProps>;
	export const Modal: React.ComponentType<ModalProps>;
	export const SafeAreaView: React.ComponentType<ViewProps>;
	export const KeyboardAvoidingView: React.ComponentType<ViewProps & { behavior?: 'padding' | 'height' | 'position' }>;

	export const StyleSheet: {
		create<T extends Record<string, ViewStyle | TextStyle>>(styles: T): T;
		flatten<T>(style?: StyleProp<T>): T;
		hairlineWidth: number;
		absoluteFill: {
			position: 'absolute';
			left: number;
			right: number;
			top: number;
			bottom: number;
		};
	};

	export const NativeModules: Record<string, any>;

	export namespace Animated {
		export class Value {
			constructor(value: number);
		}
		export interface CompositeAnimation {
			start(callback?: (result: { finished: boolean }) => void): void;
			stop(): void;
		}
		export function timing(value: Value, config: { toValue: number; duration?: number; easing?: (value: number) => number; useNativeDriver?: boolean }): CompositeAnimation;
		export function sequence(animations: CompositeAnimation[]): CompositeAnimation;
		export function loop(animation: CompositeAnimation): CompositeAnimation;
		export interface ImageProps {
			source: { uri: string } | number;
			style?: StyleProp<ViewStyle>;
			resizeMode?: 'cover' | 'contain' | 'stretch' | 'repeat' | 'center';
		}

		export const Image: React.ComponentType<ImageProps>;
		export const View: React.ComponentType<ViewProps>;
	}

	export const Easing: {
		ease: (value: number) => number;
		inOut(easing: (value: number) => number): (value: number) => number;
	};

	export const Platform: {
		OS: 'ios' | 'android' | 'web' | 'windows' | 'macos';
		Version: string | number;
		select<T>(specifics: { ios?: T; android?: T; default?: T }): T | undefined;
	};

	export const Alert: {
		alert(title: string, message?: string, buttons?: Array<{ text?: string; onPress?: () => void; style?: 'default' | 'cancel' | 'destructive' }>): void;
	};

	export const Linking: {
		openURL(url: string): Promise<void>;
		canOpenURL(url: string): Promise<boolean>;
		getInitialURL(): Promise<string | null>;
		addEventListener(type: 'url', handler: (event: { url: string }) => void): { remove: () => void };
	};

	export const AppState: {
		currentState: 'active' | 'background' | 'inactive' | 'unknown';
		addEventListener(type: 'change', handler: (state: 'active' | 'background' | 'inactive' | 'unknown') => void): { remove: () => void };
	};

	export const Keyboard: {
		addListener(eventName: string, handler: (...args: any[]) => void): { remove: () => void };
		dismiss(): void;
	};

	export const BackHandler: {
		addEventListener(eventName: 'hardwareBackPress', handler: () => boolean): { remove: () => void };
	};

	export const Share: {
		share(content: { title?: string; message: string; url?: string }): Promise<{ action: string }>;
	};

	export const AppRegistry: {
		registerComponent(appKey: string, componentProvider: () => React.ComponentType<any>): void;
	};

	export function useColorScheme(): 'light' | 'dark' | null;
}

declare module 'react-native-webview' {
	import * as React from 'react';
	import { StyleProp, ViewStyle } from 'react-native';

	export interface WebViewMessageEvent {
		nativeEvent: {
			data: string;
			url?: string;
			title?: string;
			canGoBack?: boolean;
			canGoForward?: boolean;
		};
	}

	export interface WebViewNavigation {
		url: string;
		title: string;
		loading: boolean;
		canGoBack: boolean;
		canGoForward: boolean;
	}

	export interface WebViewProps {
		source: { uri: string } | { html: string };
		style?: StyleProp<ViewStyle>;
		userAgent?: string;
		applicationNameForUserAgent?: string;
		injectedJavaScriptBeforeContentLoaded?: string;
		injectedJavaScript?: string;
		onMessage?: (event: WebViewMessageEvent) => void;
		onNavigationStateChange?: (event: WebViewNavigation) => void;
		onLoadStart?: () => void;
		onLoadEnd?: () => void;
		onError?: (event: { nativeEvent: { description?: string; code?: number } }) => void;
		pullToRefreshEnabled?: boolean;
		allowsBackForwardNavigationGestures?: boolean;
		sharedCookiesEnabled?: boolean;
		thirdPartyCookiesEnabled?: boolean;
		domStorageEnabled?: boolean;
		javaScriptEnabled?: boolean;
		startInLoadingState?: boolean;
		renderLoading?: () => React.ReactElement;
	}

	export class WebView extends React.Component<WebViewProps> {
		reload(): void;
		goBack(): void;
		goForward(): void;
		injectJavaScript(script: string): void;
		postMessage(message: string): void;
	}

	export default WebView;
}

declare module 'react-native-safe-area-context' {
	import * as React from 'react';
	import { ViewProps } from 'react-native';

	export const SafeAreaProvider: React.ComponentType<{ children?: React.ReactNode }>;
	export const SafeAreaView: React.ComponentType<ViewProps & { edges?: Array<'top' | 'right' | 'bottom' | 'left'> }>;
	export function useSafeAreaInsets(): { top: number; right: number; bottom: number; left: number };
}

declare module 'expo-status-bar' {
	import * as React from 'react';
	export const StatusBar: React.ComponentType<{ style?: 'auto' | 'inverted' | 'light' | 'dark'; backgroundColor?: string }>;
}

declare module 'expo-local-authentication' {
	export function hasHardwareAsync(): Promise<boolean>;
	export function isEnrolledAsync(): Promise<boolean>;
	export function authenticateAsync(options?: { promptMessage?: string; cancelLabel?: string; disableDeviceFallback?: boolean }): Promise<{ success: boolean; error?: string }>;
}

declare module 'expo-notifications' {
	export const DEFAULT_ACTION_IDENTIFIER: string;
	export function getPermissionsAsync(): Promise<{ status: 'granted' | 'denied' | 'undetermined'; granted?: boolean; ios?: { status?: number } }>;
	export function requestPermissionsAsync(options?: Record<string, any>): Promise<{ status: 'granted' | 'denied' | 'undetermined'; granted?: boolean; ios?: { status?: number } }>;
	export function setNotificationHandler(
		handler: null | {
			handleNotification: (notification: any) => Promise<{
				shouldShowAlert?: boolean;
				shouldShowBanner: boolean;
				shouldShowList: boolean;
				shouldPlaySound: boolean;
				shouldSetBadge: boolean;
				priority?: string;
			}>;
		}
	): void;
	export function setNotificationCategoryAsync(
		identifier: string,
		actions: Array<{
			identifier: string;
			buttonTitle: string;
			options?: {
				isDestructive?: boolean;
				isAuthenticationRequired?: boolean;
				opensAppToForeground?: boolean;
			};
		}>,
		options?: Record<string, any>
	): Promise<any>;
	export function scheduleNotificationAsync(request: {
		identifier?: string;
		content: {
			title?: string;
			body?: string;
			subtitle?: string;
			data?: Record<string, any>;
			sound?: boolean | string;
			sticky?: boolean;
			autoDismiss?: boolean;
			categoryIdentifier?: string;
			color?: string;
			priority?: string;
			interruptionLevel?: string;
		};
		trigger: null | { type?: string; channelId?: string; seconds?: number; hour?: number; minute?: number; repeats?: boolean };
	}): Promise<string>;
	export function dismissNotificationAsync(notificationIdentifier: string): Promise<void>;
	export function cancelScheduledNotificationAsync(identifier: string): Promise<void>;
	export function addNotificationResponseReceivedListener(
		listener: (response: {
			actionIdentifier: string;
			notification: {
				request: {
					identifier: string;
					content: {
						title?: string | null;
						body?: string | null;
						data?: Record<string, any>;
						categoryIdentifier?: string | null;
					};
				};
			};
		}) => void
	): { remove: () => void };
	export function getLastNotificationResponse(): {
		actionIdentifier: string;
		notification: {
			request: {
				identifier: string;
				content: {
					title?: string | null;
					body?: string | null;
					data?: Record<string, any>;
					categoryIdentifier?: string | null;
				};
			};
		};
	} | null;
	export function clearLastNotificationResponse(): void;
	export function setBadgeCountAsync(count: number): Promise<boolean>;
	export function deleteNotificationChannelAsync(channelId: string): Promise<void>;
	export function setNotificationChannelAsync(
		channelId: string,
		channel: {
			name: string;
			importance: number;
			lockscreenVisibility?: number;
			showBadge?: boolean;
			vibrationPattern?: number[];
			lightColor?: string;
			sound?: string | null;
			enableVibrate?: boolean;
		}
	): Promise<any>;
	export const AndroidImportance: {
		DEFAULT: number;
		HIGH: number;
		MAX: number;
		LOW: number;
	};
	export const AndroidNotificationPriority: {
		MIN: string;
		LOW: string;
		DEFAULT: string;
		HIGH: string;
		MAX: string;
	};
	export const AndroidNotificationVisibility: {
		UNKNOWN: number;
		PUBLIC: number;
		PRIVATE: number;
		SECRET: number;
	};
	export const IosAuthorizationStatus: {
		NOT_DETERMINED: number;
		DENIED: number;
		AUTHORIZED: number;
		PROVISIONAL: number;
		EPHEMERAL: number;
	};
	export const SchedulableTriggerInputTypes: {
		CALENDAR: string;
		DAILY: string;
		WEEKLY: string;
		MONTHLY: string;
		YEARLY: string;
		DATE: string;
		TIME_INTERVAL: string;
	};
}

declare module 'expo-haptics' {
	export enum ImpactFeedbackStyle {
		Light = 'light',
		Medium = 'medium',
		Heavy = 'heavy',
	}
	export enum NotificationFeedbackType {
		Success = 'success',
		Warning = 'warning',
		Error = 'error',
	}
	export function impactAsync(style?: ImpactFeedbackStyle): Promise<void>;
	export function notificationAsync(type?: NotificationFeedbackType): Promise<void>;
	export function selectionAsync(): Promise<void>;
}

declare module 'expo-clipboard' {
	export function setStringAsync(text: string): Promise<boolean>;
	export function getStringAsync(): Promise<string>;
}

declare module '@react-native-async-storage/async-storage' {
	const AsyncStorage: {
		getItem(key: string): Promise<string | null>;
		setItem(key: string, value: string): Promise<void>;
		removeItem(key: string): Promise<void>;
	};
	export default AsyncStorage;
}

declare module 'react-native-svg' {
	import * as React from 'react';
	export const Svg: React.ComponentType<any>;
	export const Path: React.ComponentType<any>;
	export const Rect: React.ComponentType<any>;
	export const Circle: React.ComponentType<any>;
	export const Line: React.ComponentType<any>;
	export const Polyline: React.ComponentType<any>;
	export const Polygon: React.ComponentType<any>;
	export const G: React.ComponentType<any>;
	export const Image: React.ComponentType<any>;
	export const Text: React.ComponentType<any>;
	export default Svg;
}

declare module 'lucide-react-native/icons/*' {
	import * as React from 'react';
	export interface LucideIconProps {
		size?: number | string;
		color?: string;
		strokeWidth?: number | string;
		absoluteStrokeWidth?: boolean;
	}
	export const __iconNode: Array<[string, Record<string, any>]>;
	const Icon: React.ComponentType<LucideIconProps>;
	export default Icon;
}
