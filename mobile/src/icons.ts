/** @format */

import React from 'react';
import { Circle, G, Line, Path, Polygon, Polyline, Rect, Svg } from 'react-native-svg';
import { __iconNode as arrowDownNode } from 'lucide-react-native/dist/esm/icons/arrow-down.mjs';
import { __iconNode as arrowUpNode } from 'lucide-react-native/dist/esm/icons/arrow-up.mjs';
import { __iconNode as bookOpenNode } from 'lucide-react-native/dist/esm/icons/book-open.mjs';
import { __iconNode as briefcaseNode } from 'lucide-react-native/dist/esm/icons/briefcase.mjs';
import { __iconNode as calendarNode } from 'lucide-react-native/dist/esm/icons/calendar.mjs';
import { __iconNode as cameraNode } from 'lucide-react-native/dist/esm/icons/camera.mjs';
import { __iconNode as carNode } from 'lucide-react-native/dist/esm/icons/car.mjs';
import { __iconNode as checkNode } from 'lucide-react-native/dist/esm/icons/check.mjs';
import { __iconNode as chevronDownNode } from 'lucide-react-native/dist/esm/icons/chevron-down.mjs';
import { __iconNode as chevronLeftNode } from 'lucide-react-native/dist/esm/icons/chevron-left.mjs';
import { __iconNode as chevronRightNode } from 'lucide-react-native/dist/esm/icons/chevron-right.mjs';
import { __iconNode as chevronUpNode } from 'lucide-react-native/dist/esm/icons/chevron-up.mjs';
import { __iconNode as clipboardListNode } from 'lucide-react-native/dist/esm/icons/clipboard-list.mjs';
import { __iconNode as clockNode } from 'lucide-react-native/dist/esm/icons/clock.mjs';
import { __iconNode as downloadNode } from 'lucide-react-native/dist/esm/icons/download.mjs';
import { __iconNode as eraserNode } from 'lucide-react-native/dist/esm/icons/eraser.mjs';
import { __iconNode as externalLinkNode } from 'lucide-react-native/dist/esm/icons/external-link.mjs';
import { __iconNode as fileTextNode } from 'lucide-react-native/dist/esm/icons/file-text.mjs';
import { __iconNode as folderNode } from 'lucide-react-native/dist/esm/icons/folder.mjs';
import { __iconNode as gripVerticalNode } from 'lucide-react-native/dist/esm/icons/grip-vertical.mjs';
import { __iconNode as imageNode } from 'lucide-react-native/dist/esm/icons/image.mjs';
import { __iconNode as laptopNode } from 'lucide-react-native/dist/esm/icons/laptop.mjs';
import { __iconNode as layersNode } from 'lucide-react-native/dist/esm/icons/layers.mjs';
import { __iconNode as listChecksNode } from 'lucide-react-native/dist/esm/icons/list-checks.mjs';
import { __iconNode as lockNode } from 'lucide-react-native/dist/esm/icons/lock.mjs';
import { __iconNode as logOutNode } from 'lucide-react-native/dist/esm/icons/log-out.mjs';
import { __iconNode as mailNode } from 'lucide-react-native/dist/esm/icons/mail.mjs';
import { __iconNode as mapPinNode } from 'lucide-react-native/dist/esm/icons/map-pin.mjs';
import { __iconNode as moonNode } from 'lucide-react-native/dist/esm/icons/moon.mjs';
import { __iconNode as navigationNode } from 'lucide-react-native/dist/esm/icons/navigation.mjs';
import { __iconNode as packageNode } from 'lucide-react-native/dist/esm/icons/package.mjs';
import { __iconNode as pauseNode } from 'lucide-react-native/dist/esm/icons/pause.mjs';
import { __iconNode as penToolNode } from 'lucide-react-native/dist/esm/icons/pen-tool.mjs';
import { __iconNode as playNode } from 'lucide-react-native/dist/esm/icons/play.mjs';
import { __iconNode as plusNode } from 'lucide-react-native/dist/esm/icons/plus.mjs';
import { __iconNode as redo2Node } from 'lucide-react-native/dist/esm/icons/redo-2.mjs';
import { __iconNode as refreshCwNode } from 'lucide-react-native/dist/esm/icons/refresh-cw.mjs';
import { __iconNode as rotateCcwNode } from 'lucide-react-native/dist/esm/icons/rotate-ccw.mjs';
import { __iconNode as searchNode } from 'lucide-react-native/dist/esm/icons/search.mjs';
import { __iconNode as slashNode } from 'lucide-react-native/dist/esm/icons/slash.mjs';
import { __iconNode as squareNode } from 'lucide-react-native/dist/esm/icons/square.mjs';
import { __iconNode as sunNode } from 'lucide-react-native/dist/esm/icons/sun.mjs';
import { __iconNode as ticketNode } from 'lucide-react-native/dist/esm/icons/ticket.mjs';
import { __iconNode as trashNode } from 'lucide-react-native/dist/esm/icons/trash.mjs';
import { __iconNode as undo2Node } from 'lucide-react-native/dist/esm/icons/undo-2.mjs';
import { __iconNode as userNode } from 'lucide-react-native/dist/esm/icons/user.mjs';
import { __iconNode as xNode } from 'lucide-react-native/dist/esm/icons/x.mjs';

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

function makeFabricSafeLucideIcon(node: Array<[string, Record<string, any>]>): React.FC<NativeLucideProps> {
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
export const Download = makeFabricSafeLucideIcon(downloadNode);
export const Eraser = makeFabricSafeLucideIcon(eraserNode);
export const ExternalLink = makeFabricSafeLucideIcon(externalLinkNode);
export const FileText = makeFabricSafeLucideIcon(fileTextNode);
export const Folder = makeFabricSafeLucideIcon(folderNode);
export const GripVertical = makeFabricSafeLucideIcon(gripVerticalNode);
export const ImageIcon = makeFabricSafeLucideIcon(imageNode);
export const Laptop = makeFabricSafeLucideIcon(laptopNode);
export const Layers = makeFabricSafeLucideIcon(layersNode);
export const ListChecks = makeFabricSafeLucideIcon(listChecksNode);
export const Lock = makeFabricSafeLucideIcon(lockNode);
export const LogOut = makeFabricSafeLucideIcon(logOutNode);
export const Mail = makeFabricSafeLucideIcon(mailNode);
export const MapPin = makeFabricSafeLucideIcon(mapPinNode);
export const Moon = makeFabricSafeLucideIcon(moonNode);
export const Navigation = makeFabricSafeLucideIcon(navigationNode);
export const Package = makeFabricSafeLucideIcon(packageNode);
export const Pause = makeFabricSafeLucideIcon(pauseNode);
export const PenTool = makeFabricSafeLucideIcon(penToolNode);
export const Play = makeFabricSafeLucideIcon(playNode);
export const Plus = makeFabricSafeLucideIcon(plusNode);
export const Redo2 = makeFabricSafeLucideIcon(redo2Node);
export const RefreshCw = makeFabricSafeLucideIcon(refreshCwNode);
export const RotateCcw = makeFabricSafeLucideIcon(rotateCcwNode);
export const Search = makeFabricSafeLucideIcon(searchNode);
export const Slash = makeFabricSafeLucideIcon(slashNode);
export const Square = makeFabricSafeLucideIcon(squareNode);
export const Sun = makeFabricSafeLucideIcon(sunNode);
export const Ticket = makeFabricSafeLucideIcon(ticketNode);
export const Trash2 = makeFabricSafeLucideIcon(trashNode);
export const Undo2 = makeFabricSafeLucideIcon(undo2Node);
export const User = makeFabricSafeLucideIcon(userNode);
export const X = makeFabricSafeLucideIcon(xNode);
