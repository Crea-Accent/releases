/** @format */

import React from 'react';
import { Circle, G, Line, Path, Polygon, Polyline, Rect, Svg } from 'react-native-svg';
import { __iconNode as arrowDownNode } from 'lucide-react-native/icons/arrow-down';
import { __iconNode as arrowUpNode } from 'lucide-react-native/icons/arrow-up';
import { __iconNode as bookOpenNode } from 'lucide-react-native/icons/book-open';
import { __iconNode as briefcaseNode } from 'lucide-react-native/icons/briefcase';
import { __iconNode as calendarNode } from 'lucide-react-native/icons/calendar';
import { __iconNode as cameraNode } from 'lucide-react-native/icons/camera';
import { __iconNode as carNode } from 'lucide-react-native/icons/car';
import { __iconNode as checkNode } from 'lucide-react-native/icons/check';
import { __iconNode as chevronDownNode } from 'lucide-react-native/icons/chevron-down';
import { __iconNode as chevronLeftNode } from 'lucide-react-native/icons/chevron-left';
import { __iconNode as chevronRightNode } from 'lucide-react-native/icons/chevron-right';
import { __iconNode as chevronUpNode } from 'lucide-react-native/icons/chevron-up';
import { __iconNode as clipboardListNode } from 'lucide-react-native/icons/clipboard-list';
import { __iconNode as clockNode } from 'lucide-react-native/icons/clock';
import { __iconNode as codeNode } from 'lucide-react-native/icons/code';
import { __iconNode as copyNode } from 'lucide-react-native/icons/copy';
import { __iconNode as cpuNode } from 'lucide-react-native/icons/cpu';
import { __iconNode as downloadNode } from 'lucide-react-native/icons/download';
import { __iconNode as eraserNode } from 'lucide-react-native/icons/eraser';
import { __iconNode as externalLinkNode } from 'lucide-react-native/icons/external-link';
import { __iconNode as eyeNode } from 'lucide-react-native/icons/eye';
import { __iconNode as eyeOffNode } from 'lucide-react-native/icons/eye-off';
import { __iconNode as fileTextNode } from 'lucide-react-native/icons/file-text';
import { __iconNode as folderNode } from 'lucide-react-native/icons/folder';
import { __iconNode as gripVerticalNode } from 'lucide-react-native/icons/grip-vertical';
import { __iconNode as imageNode } from 'lucide-react-native/icons/image';
import { __iconNode as keyRoundNode } from 'lucide-react-native/icons/key-round';
import { __iconNode as laptopNode } from 'lucide-react-native/icons/laptop';
import { __iconNode as layersNode } from 'lucide-react-native/icons/layers';
import { __iconNode as listChecksNode } from 'lucide-react-native/icons/list-checks';
import { __iconNode as lockNode } from 'lucide-react-native/icons/lock';
import { __iconNode as logOutNode } from 'lucide-react-native/icons/log-out';
import { __iconNode as mailNode } from 'lucide-react-native/icons/mail';
import { __iconNode as mapPinNode } from 'lucide-react-native/icons/map-pin';
import { __iconNode as minusNode } from 'lucide-react-native/icons/minus';
import { __iconNode as moonNode } from 'lucide-react-native/icons/moon';
import { __iconNode as navigationNode } from 'lucide-react-native/icons/navigation';
import { __iconNode as packageNode } from 'lucide-react-native/icons/package';
import { __iconNode as pauseNode } from 'lucide-react-native/icons/pause';
import { __iconNode as penToolNode } from 'lucide-react-native/icons/pen-tool';
import { __iconNode as phoneNode } from 'lucide-react-native/icons/phone';
import { __iconNode as playNode } from 'lucide-react-native/icons/play';
import { __iconNode as plusNode } from 'lucide-react-native/icons/plus';
import { __iconNode as qrCodeNode } from 'lucide-react-native/icons/qr-code';
import { __iconNode as redo2Node } from 'lucide-react-native/icons/redo-2';
import { __iconNode as refreshCwNode } from 'lucide-react-native/icons/refresh-cw';
import { __iconNode as rotateCcwNode } from 'lucide-react-native/icons/rotate-ccw';
import { __iconNode as saveNode } from 'lucide-react-native/icons/save';
import { __iconNode as scanLineNode } from 'lucide-react-native/icons/scan-line';
import { __iconNode as searchNode } from 'lucide-react-native/icons/search';
import { __iconNode as sendNode } from 'lucide-react-native/icons/send';
import { __iconNode as shieldCheckNode } from 'lucide-react-native/icons/shield-check';
import { __iconNode as slashNode } from 'lucide-react-native/icons/slash';
import { __iconNode as smartphoneNode } from 'lucide-react-native/icons/smartphone';
import { __iconNode as sparklesNode } from 'lucide-react-native/icons/sparkles';
import { __iconNode as squareNode } from 'lucide-react-native/icons/square';
import { __iconNode as sunNode } from 'lucide-react-native/icons/sun';
import { __iconNode as ticketNode } from 'lucide-react-native/icons/ticket';
import { __iconNode as trashNode } from 'lucide-react-native/icons/trash';
import { __iconNode as undo2Node } from 'lucide-react-native/icons/undo-2';
import { __iconNode as userNode } from 'lucide-react-native/icons/user';
import { __iconNode as xNode } from 'lucide-react-native/icons/x';

export interface NativeLucideProps {
	size?: number;
	color?: string;
	strokeWidth?: number;
}

const TAG_MAP: Record<string, React.ComponentType<any>> = {
	path: Path,
	rect: Rect,
	circle: Circle,
	line: Line,
	polyline: Polyline,
	polygon: Polygon,
	g: G,
};

function makeFabricSafeLucideIcon(node: ReadonlyArray<readonly [string, Record<string, any>, ...any[]]>): React.FC<NativeLucideProps> {
	return function LucideNativeIcon({ size = 16, color = '#a4b795', strokeWidth = 2 }: NativeLucideProps) {
		return React.createElement(
			Svg,
			{
				width: size,
				height: size,
				viewBox: '0 0 24 24',
				fill: 'none',
			},
			node.map(([tag, attrs], idx) => {
				const Comp = TAG_MAP[tag] || Path;
				const { key, ...restAttrs } = attrs || {};
				return React.createElement(Comp, {
					key: key || String(idx),
					fill: 'none',
					stroke: color,
					strokeWidth,
					strokeLinecap: 'round',
					strokeLinejoin: 'round',
					...restAttrs,
				});
			})
		);
	};
}

export const ArrowDown = makeFabricSafeLucideIcon(arrowDownNode);
export const ArrowUp = makeFabricSafeLucideIcon(arrowUpNode);
export const BookOpen = makeFabricSafeLucideIcon(bookOpenNode);
export const Briefcase = makeFabricSafeLucideIcon(briefcaseNode);
export const Calendar = makeFabricSafeLucideIcon(calendarNode);
export const Camera = makeFabricSafeLucideIcon(cameraNode);
export const Car = makeFabricSafeLucideIcon(carNode);
export const Check = makeFabricSafeLucideIcon(checkNode);
export const ChevronDown = makeFabricSafeLucideIcon(chevronDownNode);
export const ChevronLeft = makeFabricSafeLucideIcon(chevronLeftNode);
export const ChevronRight = makeFabricSafeLucideIcon(chevronRightNode);
export const ChevronUp = makeFabricSafeLucideIcon(chevronUpNode);
export const ClipboardList = makeFabricSafeLucideIcon(clipboardListNode);
export const Clock = makeFabricSafeLucideIcon(clockNode);
export const Code = makeFabricSafeLucideIcon(codeNode);
export const Copy = makeFabricSafeLucideIcon(copyNode);
export const Cpu = makeFabricSafeLucideIcon(cpuNode);
export const Download = makeFabricSafeLucideIcon(downloadNode);
export const Eraser = makeFabricSafeLucideIcon(eraserNode);
export const ExternalLink = makeFabricSafeLucideIcon(externalLinkNode);
export const Eye = makeFabricSafeLucideIcon(eyeNode);
export const EyeOff = makeFabricSafeLucideIcon(eyeOffNode);
export const FileText = makeFabricSafeLucideIcon(fileTextNode);
export const Folder = makeFabricSafeLucideIcon(folderNode);
export const GripVertical = makeFabricSafeLucideIcon(gripVerticalNode);
export const ImageIcon = makeFabricSafeLucideIcon(imageNode);
export const KeyRound = makeFabricSafeLucideIcon(keyRoundNode);
export const Laptop = makeFabricSafeLucideIcon(laptopNode);
export const Layers = makeFabricSafeLucideIcon(layersNode);
export const ListChecks = makeFabricSafeLucideIcon(listChecksNode);
export const Lock = makeFabricSafeLucideIcon(lockNode);
export const LogOut = makeFabricSafeLucideIcon(logOutNode);
export const Mail = makeFabricSafeLucideIcon(mailNode);
export const MapPin = makeFabricSafeLucideIcon(mapPinNode);
export const Minus = makeFabricSafeLucideIcon(minusNode);
export const Moon = makeFabricSafeLucideIcon(moonNode);
export const Navigation = makeFabricSafeLucideIcon(navigationNode);
export const Package = makeFabricSafeLucideIcon(packageNode);
export const Pause = makeFabricSafeLucideIcon(pauseNode);
export const PenTool = makeFabricSafeLucideIcon(penToolNode);
export const Phone = makeFabricSafeLucideIcon(phoneNode);
export const Play = makeFabricSafeLucideIcon(playNode);
export const Plus = makeFabricSafeLucideIcon(plusNode);
export const QrCode = makeFabricSafeLucideIcon(qrCodeNode);
export const Redo2 = makeFabricSafeLucideIcon(redo2Node);
export const RefreshCw = makeFabricSafeLucideIcon(refreshCwNode);
export const RotateCcw = makeFabricSafeLucideIcon(rotateCcwNode);
export const Save = makeFabricSafeLucideIcon(saveNode);
export const ScanLine = makeFabricSafeLucideIcon(scanLineNode);
export const Search = makeFabricSafeLucideIcon(searchNode);
export const Send = makeFabricSafeLucideIcon(sendNode);
export const ShieldCheck = makeFabricSafeLucideIcon(shieldCheckNode);
export const Slash = makeFabricSafeLucideIcon(slashNode);
export const Smartphone = makeFabricSafeLucideIcon(smartphoneNode);
export const Sparkles = makeFabricSafeLucideIcon(sparklesNode);
export const Square = makeFabricSafeLucideIcon(squareNode);
export const Sun = makeFabricSafeLucideIcon(sunNode);
export const Ticket = makeFabricSafeLucideIcon(ticketNode);
export const Trash2 = makeFabricSafeLucideIcon(trashNode);
export const Undo2 = makeFabricSafeLucideIcon(undo2Node);
export const User = makeFabricSafeLucideIcon(userNode);
export const X = makeFabricSafeLucideIcon(xNode);
