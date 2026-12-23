/** @format */

import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { type MobileThemePalette } from '../theme';

function isTableRowLine(line: string): boolean {
	const t = line.trim();
	return t.startsWith('|') && t.endsWith('|') && t.length >= 3;
}

function isTableSeparatorLine(line: string): boolean {
	const t = line.trim();
	if (!isTableRowLine(t)) return false;
	const cells = t
		.slice(1, -1)
		.split('|')
		.map((c) => c.trim());
	return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

function parseTableCells(line: string): string[] {
	return line
		.trim()
		.slice(1, -1)
		.split('|')
		.map((c) => c.trim());
}

interface MobileMarkdownProps {
	content: string;
	theme: MobileThemePalette;
	textColor?: string;
}

function renderInlineSegments(text: string, theme: MobileThemePalette, baseColor: string, keyPrefix: string): React.ReactNode[] {
	const tokens: React.ReactNode[] = [];
	const regex = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[([^\]]+)\]\((https?:\/\/[^)]+)\))/g;
	let lastIndex = 0;
	let match: RegExpExecArray | null;
	let idx = 0;

	while ((match = regex.exec(text)) !== null) {
		if (match.index > lastIndex) {
			tokens.push(text.slice(lastIndex, match.index));
		}

		const full = match[0];
		if (full.startsWith('**') && full.endsWith('**')) {
			tokens.push(
				<Text key={`${keyPrefix}_b_${idx++}`} style={{ fontWeight: '700', color: baseColor }}>
					{renderInlineSegments(full.slice(2, -2), theme, baseColor, `${keyPrefix}_b_${idx}`)}
				</Text>
			);
		} else if (full.startsWith('*') && full.endsWith('*')) {
			tokens.push(
				<Text key={`${keyPrefix}_i_${idx++}`} style={{ color: baseColor }}>
					{renderInlineSegments(full.slice(1, -1), theme, baseColor, `${keyPrefix}_i_${idx}`)}
				</Text>
			);
		} else if (full.startsWith('`') && full.endsWith('`')) {
			tokens.push(
				<Text
					key={`${keyPrefix}_c_${idx++}`}
					style={{
						fontFamily: 'monospace',
						fontSize: 12,
						backgroundColor: theme.recessed,
						color: theme.text,
					}}
				>
					{` ${full.slice(1, -1)} `}
				</Text>
			);
		} else if (match[2] && match[3]) {
			tokens.push(
				<Text key={`${keyPrefix}_a_${idx++}`} style={{ color: theme.accent, textDecorationLine: 'underline', fontWeight: '600' }}>
					{match[2]}
				</Text>
			);
		}

		lastIndex = regex.lastIndex;
	}

	if (lastIndex < text.length) {
		tokens.push(text.slice(lastIndex));
	}

	return tokens.length > 0 ? tokens : [text];
}

export function MobileMarkdown({ content, theme, textColor }: MobileMarkdownProps) {
	const baseColor = textColor || theme.text;
	const lines = content.replace(/\r/g, '').split('\n');
	const blocks: React.ReactNode[] = [];

	let i = 0;
	while (i < lines.length) {
		const line = lines[i];

		if (line.trim().startsWith('```')) {
			const codeLines: string[] = [];
			i += 1;
			while (i < lines.length && !lines[i].trim().startsWith('```')) {
				codeLines.push(lines[i]);
				i += 1;
			}
			i += 1;
			blocks.push(
				<View key={`code_${i}`} style={[styles.codeBlock, { backgroundColor: theme.recessed, borderColor: theme.border }]}>
					<Text style={[styles.codeText, { color: theme.text }]}>{codeLines.join('\n')}</Text>
				</View>
			);
			continue;
		}

		if (i + 1 < lines.length && isTableRowLine(line) && isTableSeparatorLine(lines[i + 1])) {
			const headerCells = parseTableCells(line);
			const rows: string[][] = [];
			i += 2;
			while (i < lines.length && isTableRowLine(lines[i])) {
				rows.push(parseTableCells(lines[i]));
				i += 1;
			}
			const colCount = Math.max(headerCells.length, ...rows.map((r) => r.length));
			const colWidths = Array.from({ length: colCount }).map((_, cIdx) => {
				const longest = Math.max((headerCells[cIdx] || '').length, ...rows.map((r) => (r[cIdx] || '').length));
				return Math.min(200, Math.max(82, Math.round(longest * 7.2 + 22)));
			});
			blocks.push(
				<ScrollView key={`tbl_${i}`} horizontal showsHorizontalScrollIndicator={false} style={styles.tableScroll}>
					<View style={[styles.tableWrap, { borderColor: theme.border, backgroundColor: theme.recessed }]}>
						<View style={[styles.tableRow, { backgroundColor: theme.foreground, borderBottomColor: theme.border, borderBottomWidth: 1 }]}>
							{Array.from({ length: colCount }).map((_, cIdx) => (
								<View key={`th_${cIdx}`} style={[styles.tableCell, { width: colWidths[cIdx] }, cIdx > 0 && { borderLeftWidth: 1, borderLeftColor: theme.border }]}>
									<Text style={[styles.tableHeaderText, { color: baseColor }]}>{renderInlineSegments(headerCells[cIdx] || '', theme, baseColor, `th_${i}_${cIdx}`)}</Text>
								</View>
							))}
						</View>
						{rows.map((row, rIdx) => (
							<View key={`tr_${rIdx}`} style={[styles.tableRow, rIdx > 0 && { borderTopWidth: 1, borderTopColor: theme.border }]}>
								{Array.from({ length: colCount }).map((__, cIdx) => (
									<View key={`td_${cIdx}`} style={[styles.tableCell, { width: colWidths[cIdx] }, cIdx > 0 && { borderLeftWidth: 1, borderLeftColor: theme.border }]}>
										<Text style={[styles.tableCellText, { color: baseColor }]}>{renderInlineSegments(row[cIdx] || '', theme, baseColor, `td_${i}_${rIdx}_${cIdx}`)}</Text>
									</View>
								))}
							</View>
						))}
					</View>
				</ScrollView>
			);
			continue;
		}

		const trimmed = line.trim();
		if (!trimmed) {
			i += 1;
			continue;
		}

		if (/^[-*_]{3,}$/.test(trimmed)) {
			blocks.push(<View key={`hr_${i}`} style={[styles.hr, { backgroundColor: theme.border }]} />);
			i += 1;
			continue;
		}

		const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
		if (headingMatch) {
			const level = headingMatch[1].length;
			const fontSize = level === 1 ? 16 : level === 2 ? 15 : 14;
			blocks.push(
				<Text key={`h_${i}`} style={[styles.heading, { fontSize, color: baseColor }]}>
					{renderInlineSegments(headingMatch[2], theme, baseColor, `h_${i}`)}
				</Text>
			);
			i += 1;
			continue;
		}

		if (trimmed.startsWith('>')) {
			const quoteText = trimmed.replace(/^>\s?/, '');
			blocks.push(
				<View key={`q_${i}`} style={[styles.blockquote, { borderLeftColor: theme.accent, backgroundColor: theme.recessed }]}>
					<Text style={[styles.body, { color: theme.textMuted }]}>{renderInlineSegments(quoteText, theme, theme.textMuted, `q_${i}`)}</Text>
				</View>
			);
			i += 1;
			continue;
		}

		const bulletMatch = trimmed.match(/^[-*•]\s+(.+)$/);
		if (bulletMatch) {
			blocks.push(
				<View key={`ul_${i}`} style={styles.listRow}>
					<Text style={[styles.listMarker, { color: theme.accent }]}>•</Text>
					<Text style={[styles.body, styles.listText, { color: baseColor }]}>{renderInlineSegments(bulletMatch[1], theme, baseColor, `ul_${i}`)}</Text>
				</View>
			);
			i += 1;
			continue;
		}

		const orderedMatch = trimmed.match(/^(\d+\.)\s+(.+)$/);
		if (orderedMatch) {
			blocks.push(
				<View key={`ol_${i}`} style={styles.listRow}>
					<Text style={[styles.listMarker, { color: theme.accent, fontWeight: '700' }]}>{orderedMatch[1]}</Text>
					<Text style={[styles.body, styles.listText, { color: baseColor }]}>{renderInlineSegments(orderedMatch[2], theme, baseColor, `ol_${i}`)}</Text>
				</View>
			);
			i += 1;
			continue;
		}

		blocks.push(
			<Text key={`p_${i}`} style={[styles.body, { color: baseColor }]}>
				{renderInlineSegments(trimmed, theme, baseColor, `p_${i}`)}
			</Text>
		);
		i += 1;
	}

	return <View style={styles.root}>{blocks}</View>;
}

const styles = StyleSheet.create({
	root: { gap: 6 },
	body: { fontSize: 13.5, lineHeight: 20 },
	heading: { fontWeight: '700', lineHeight: 21, marginTop: 4 },
	codeBlock: { borderWidth: 1, borderRadius: 8, padding: 10, marginVertical: 2 },
	codeText: { fontFamily: 'monospace', fontSize: 11.5, lineHeight: 17 },
	blockquote: { borderLeftWidth: 3, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 6 },
	hr: { height: 1, marginVertical: 4, opacity: 0.4 },
	listRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, paddingLeft: 2 },
	listMarker: { fontSize: 13.5, lineHeight: 20 },
	listText: { flex: 1 },
	tableScroll: { marginVertical: 4 },
	tableWrap: { borderWidth: 1, borderRadius: 8, overflow: 'hidden' },
	tableRow: { flexDirection: 'row', alignItems: 'stretch' },
	tableCell: { paddingHorizontal: 9, paddingVertical: 6, justifyContent: 'center' },
	tableHeaderText: { fontSize: 12, fontWeight: '700', lineHeight: 17 },
	tableCellText: { fontSize: 12, lineHeight: 17 },
});
