/** @format */

import { execFileSync } from 'child_process';
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';

export interface LocalRootStorageStats {
	totalBytes: number;
	freeBytes: number;
	usedBytes: number;
	usedPercent: number;
}

export interface LocalRootItem {
	id: string;
	label: string;
	path: string;
	online: boolean;
	group: 'pc';
	storage?: LocalRootStorageStats | null;
}

export interface LocalFileEntry {
	name: string;
	path: string;
	isDirectory: boolean;
	size: number;
	mtime: number;
	extension: string;
	mimeType?: string;
	previewKind?: 'image' | 'pdf' | 'text' | 'binary';
}

const BLOCKED_SEGMENTS = new Set(['c:\\windows', 'c:\\program files', 'c:\\program files (x86)', 'c:\\programdata', 'c:\\system volume information', '$recycle.bin']);
const HIDDEN_SYSTEM_NAMES = new Set(['$recycle.bin', 'system volume information']);
const TEXT_FILENAMES = new Set([
	'.env',
	'.gitignore',
	'.gitattributes',
	'.dockerignore',
	'.prettierrc',
	'.prettierignore',
	'.eslintignore',
	'.npmrc',
	'.nvmrc',
	'.editorconfig',
	'dockerfile',
	'makefile',
	'license',
	'readme',
]);
const TEXT_EXTS = new Set([
	'.txt',
	'.md',
	'.json',
	'.xml',
	'.trik',
	'.csv',
	'.log',
	'.ts',
	'.tsx',
	'.js',
	'.jsx',
	'.mjs',
	'.cjs',
	'.css',
	'.html',
	'.htm',
	'.yml',
	'.yaml',
	'.env',
	'.ini',
	'.cfg',
	'.conf',
	'.bat',
	'.ps1',
	'.sh',
	'.sql',
	'.zpl',
	'.gitignore',
]);
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.bmp', '.ico']);

const MIME_BY_EXT: Record<string, string> = {
	'.pdf': 'application/pdf',
	'.json': 'application/json; charset=utf-8',
	'.trik': 'application/xml; charset=utf-8',
	'.xml': 'application/xml; charset=utf-8',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.webp': 'image/webp',
	'.gif': 'image/gif',
	'.bmp': 'image/bmp',
	'.ico': 'image/x-icon',
	'.txt': 'text/plain; charset=utf-8',
	'.log': 'text/plain; charset=utf-8',
	'.env': 'text/plain; charset=utf-8',
	'.yml': 'text/yaml; charset=utf-8',
	'.yaml': 'text/yaml; charset=utf-8',
	'.md': 'text/markdown; charset=utf-8',
	'.csv': 'text/csv; charset=utf-8',
};

let driveLabelsCache: { at: number; map: Map<string, string> } = { at: 0, map: new Map() };

function getWindowsDriveLabels(): Map<string, string> {
	const now = Date.now();
	if (now - driveLabelsCache.at < 60_000 && driveLabelsCache.map.size > 0) {
		return driveLabelsCache.map;
	}
	const map = new Map<string, string>();
	try {
		const raw = execFileSync(
			'powershell.exe',
			['-NoProfile', '-Command', '[System.IO.DriveInfo]::GetDrives() | Where-Object { $_.IsReady } | Select-Object Name, VolumeLabel | ConvertTo-Json -Compress'],
			{ encoding: 'utf8', timeout: 3000, windowsHide: true }
		).trim();
		if (raw) {
			const parsed = JSON.parse(raw);
			const list = Array.isArray(parsed) ? parsed : [parsed];
			for (const item of list) {
				const name = String(item?.Name || '')
					.trim()
					.toUpperCase();
				const vol = String(item?.VolumeLabel || '').trim();
				if (name && vol) map.set(name, vol);
			}
		}
	} catch {}
	driveLabelsCache = { at: now, map };
	return map;
}

function resolveSafeLocalPath(inputPath: string): { ok: true; resolved: string; root: string } | { ok: false; error: string } {
	const trimmed = String(inputPath || '').trim();
	if (!trimmed || !/^[a-zA-Z]:/.test(trimmed)) {
		return { ok: false, error: 'Not a local Windows drive path' };
	}
	const resolved = path.win32.resolve(trimmed.replace(/\//g, '\\'));
	const lower = resolved.toLowerCase();
	for (const blocked of BLOCKED_SEGMENTS) {
		if (lower === blocked || lower.startsWith(`${blocked}\\`) || lower.includes(`\\${blocked}\\`)) {
			return { ok: false, error: 'Access to Windows system directories is blocked' };
		}
	}
	const driveRoot = `${resolved.slice(0, 2).toUpperCase()}\\`;
	return { ok: true, resolved, root: driveRoot };
}

function getPreviewKind(fileName: string): 'image' | 'pdf' | 'text' | 'binary' {
	const base = path.basename(fileName).toLowerCase();
	const ext = path.extname(fileName).toLowerCase();
	if (IMAGE_EXTS.has(ext)) return 'image';
	if (ext === '.pdf') return 'pdf';
	if (TEXT_FILENAMES.has(base) || base.startsWith('.env.') || TEXT_EXTS.has(ext)) return 'text';
	return 'binary';
}

function getMimeType(fileName: string): string {
	const base = path.basename(fileName).toLowerCase();
	if (TEXT_FILENAMES.has(base) || base.startsWith('.env.')) return 'text/plain; charset=utf-8';
	const ext = path.extname(fileName).toLowerCase();
	return MIME_BY_EXT[ext] || 'application/octet-stream';
}

export function getLocalDriveRoots(): LocalRootItem[] {
	const labels = getWindowsDriveLabels();
	const roots: LocalRootItem[] = [];
	for (let code = 67; code <= 90; code++) {
		const drive = `${String.fromCharCode(code)}:\\`;
		try {
			if (!fs.existsSync(drive)) continue;
			let storage: LocalRootStorageStats | null = null;
			if (typeof fs.statfsSync === 'function') {
				const st = fs.statfsSync(drive);
				const totalBytes = Number(st.blocks) * Number(st.bsize);
				const freeBytes = Number(st.bavail) * Number(st.bsize);
				if (Number.isFinite(totalBytes) && totalBytes > 0) {
					const usedBytes = Math.max(0, totalBytes - freeBytes);
					storage = {
						totalBytes,
						freeBytes,
						usedBytes,
						usedPercent: Math.min(100, Math.max(0, Math.round((usedBytes / totalBytes) * 100))),
					};
				}
			}
			const vol = labels.get(drive.toUpperCase());
			const letter = drive.slice(0, 2).toUpperCase();
			roots.push({
				id: `local_${letter[0].toLowerCase()}`,
				label: vol ? `${letter} (${vol})` : drive,
				path: drive,
				online: true,
				group: 'pc',
				storage,
			});
		} catch {}
	}
	return roots;
}

export async function listLocalDirectory(targetPath: string) {
	const check = resolveSafeLocalPath(targetPath);
	if (!check.ok) return { error: true, message: check.error };
	try {
		const dirents = await fsp.readdir(check.resolved, { withFileTypes: true });
		const visible = dirents.filter((d) => !HIDDEN_SYSTEM_NAMES.has(d.name.toLowerCase()));
		const entries: LocalFileEntry[] = await Promise.all(
			visible.map(async (d) => {
				const fullPath = path.win32.join(check.resolved, d.name);
				let size = 0;
				let mtime = 0;
				try {
					const st = await fsp.stat(fullPath);
					size = d.isDirectory() ? 0 : st.size;
					mtime = st.mtimeMs;
				} catch {}
				const ext = d.isDirectory() ? '' : path.extname(d.name).toLowerCase();
				return {
					name: d.name,
					path: fullPath,
					isDirectory: d.isDirectory(),
					size,
					mtime,
					extension: ext,
					...(d.isDirectory() ? {} : { mimeType: getMimeType(d.name), previewKind: getPreviewKind(d.name) }),
				};
			})
		);
		entries.sort((a, b) => {
			if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
			return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
		});
		const parentPath = check.resolved.toLowerCase() === check.root.toLowerCase() ? '' : path.win32.dirname(check.resolved);
		return { path: check.resolved, root: check.root, parentPath, count: entries.length, entries };
	} catch (err: any) {
		return { error: true, message: err?.message || 'Unable to list local directory' };
	}
}

export async function readLocalFile(targetPath: string, encoding: 'utf8' | 'base64' = 'utf8') {
	const check = resolveSafeLocalPath(targetPath);
	if (!check.ok) return { error: true, message: check.error };
	try {
		const st = await fsp.stat(check.resolved);
		if (st.isDirectory()) return { error: true, message: 'Cannot read directory as file' };
		if (st.size > 15 * 1024 * 1024) return { error: true, message: 'File too large for preview (> 15 MB)' };
		const buf = await fsp.readFile(check.resolved);
		const name = path.win32.basename(check.resolved);
		return {
			name,
			path: check.resolved,
			size: st.size,
			mimeType: getMimeType(name),
			encoding,
			content: encoding === 'base64' ? buf.toString('base64') : buf.toString('utf8'),
		};
	} catch (err: any) {
		return { error: true, message: err?.message || 'Unable to read local file' };
	}
}

export async function writeLocalFile(targetPath: string, content: string, encoding: 'utf8' | 'base64' = 'utf8', overwrite = true) {
	const check = resolveSafeLocalPath(targetPath);
	if (!check.ok) return { error: true, message: check.error };
	try {
		if (!overwrite && fs.existsSync(check.resolved)) {
			return { error: true, message: 'File already exists' };
		}
		await fsp.mkdir(path.win32.dirname(check.resolved), { recursive: true });
		const buf = encoding === 'base64' ? Buffer.from(content, 'base64') : Buffer.from(content, 'utf8');
		await fsp.writeFile(check.resolved, buf);
		return { success: true, path: check.resolved };
	} catch (err: any) {
		return { error: true, message: err?.message || 'Unable to write local file' };
	}
}

export async function mkdirLocalPath(targetPath: string) {
	const check = resolveSafeLocalPath(targetPath);
	if (!check.ok) return { error: true, message: check.error };
	try {
		await fsp.mkdir(check.resolved, { recursive: true });
		return { success: true, path: check.resolved };
	} catch (err: any) {
		return { error: true, message: err?.message || 'Unable to create folder' };
	}
}

export async function renameLocalPath(from: string, to: string) {
	const c1 = resolveSafeLocalPath(from);
	const c2 = resolveSafeLocalPath(to);
	if (!c1.ok) return { error: true, message: c1.error };
	if (!c2.ok) return { error: true, message: c2.error };
	try {
		await fsp.rename(c1.resolved, c2.resolved);
		return { success: true, from: c1.resolved, to: c2.resolved };
	} catch (err: any) {
		return { error: true, message: err?.message || 'Unable to rename' };
	}
}

export async function copyLocalPath(from: string, to: string) {
	const c1 = resolveSafeLocalPath(from);
	const c2 = resolveSafeLocalPath(to);
	if (!c1.ok) return { error: true, message: c1.error };
	if (!c2.ok) return { error: true, message: c2.error };
	try {
		await fsp.cp(c1.resolved, c2.resolved, { recursive: true, force: true });
		return { success: true, from: c1.resolved, to: c2.resolved };
	} catch (err: any) {
		return { error: true, message: err?.message || 'Unable to copy' };
	}
}

export async function deleteLocalPath(targetPath: string) {
	const check = resolveSafeLocalPath(targetPath);
	if (!check.ok) return { error: true, message: check.error };
	if (check.resolved.toLowerCase() === check.root.toLowerCase()) {
		return { error: true, message: 'Cannot delete drive root' };
	}
	try {
		await fsp.rm(check.resolved, { recursive: true, force: true });
		return { success: true, path: check.resolved };
	} catch (err: any) {
		return { error: true, message: err?.message || 'Unable to delete' };
	}
}

export async function searchLocalFiles(baseDir: string, query: string, limit = 60, maxDepth = 4) {
	const q = String(query || '')
		.trim()
		.toLowerCase();
	if (!q) return { results: [] };
	const check = resolveSafeLocalPath(baseDir);
	if (!check.ok) return { results: [] };

	const results: LocalFileEntry[] = [];
	const walk = async (dir: string, depth: number) => {
		if (depth > maxDepth || results.length >= limit) return;
		let dirents: fs.Dirent[] = [];
		try {
			dirents = await fsp.readdir(dir, { withFileTypes: true });
		} catch {
			return;
		}
		for (const d of dirents) {
			if (results.length >= limit) break;
			if (HIDDEN_SYSTEM_NAMES.has(d.name.toLowerCase())) continue;
			const fullPath = path.win32.join(dir, d.name);
			if (d.name.toLowerCase().includes(q)) {
				let size = 0;
				let mtime = 0;
				try {
					const st = await fsp.stat(fullPath);
					size = d.isDirectory() ? 0 : st.size;
					mtime = st.mtimeMs;
				} catch {}
				const ext = d.isDirectory() ? '' : path.extname(d.name).toLowerCase();
				results.push({
					name: d.name,
					path: fullPath,
					isDirectory: d.isDirectory(),
					size,
					mtime,
					extension: ext,
					...(d.isDirectory() ? {} : { mimeType: getMimeType(d.name), previewKind: getPreviewKind(d.name) }),
				});
			}
			if (d.isDirectory()) {
				await walk(fullPath, depth + 1);
			}
		}
	};

	await walk(check.resolved, 0);
	return { results };
}
