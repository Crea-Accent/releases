/** @format */

import path from 'path';
import { app, BrowserWindow, ipcMain, screen, session } from 'electron';
import { loadEnvDomain, resolveDesktopTargetUrl, type Metadata } from './metadata.js';

let spotlightWin: BrowserWindow | null = null;
let spotlightIpcRegistered = false;

export interface SpotlightItem {
	section: string;
	title: string;
	sub?: string;
	badge?: string;
	url: string;
}

function resolveApiBase(): string {
	return resolveDesktopTargetUrl('https://api.crea-accent.app', { isPackaged: app.isPackaged, domain: loadEnvDomain() }).replace(/\/+$/, '');
}

function resolveAppUrl(prodUrl: string): string {
	return resolveDesktopTargetUrl(prodUrl, { isPackaged: app.isPackaged, domain: loadEnvDomain() });
}

function createSpotlightWindow(preloadPath: string, pagesDir: string): BrowserWindow {
	const primary = screen.getPrimaryDisplay();
	const wa = primary.workArea;
	const width = 660;
	const height = 500;
	const x = Math.round(wa.x + (wa.width - width) / 2);
	const y = Math.round(wa.y + wa.height * 0.2);

	const bw = new BrowserWindow({
		width,
		height,
		x,
		y,
		frame: false,
		transparent: true,
		backgroundColor: '#00000000',
		resizable: false,
		movable: false,
		minimizable: false,
		maximizable: false,
		alwaysOnTop: true,
		skipTaskbar: true,
		show: false,
		hasShadow: false,
		webPreferences: {
			preload: preloadPath,
			contextIsolation: true,
			nodeIntegration: false,
			sandbox: false,
		},
	});

	bw.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
	void bw.loadFile(path.join(pagesDir, 'spotlight.html'));
	bw.on('blur', () => {
		if (!bw.isDestroyed() && bw.isVisible()) {
			bw.hide();
		}
	});
	bw.on('closed', () => {
		if (spotlightWin === bw) spotlightWin = null;
	});
	return bw;
}

export function toggleSpotlightLauncher(opts: { preloadPath: string; pagesDir: string }) {
	if (!spotlightWin || spotlightWin.isDestroyed()) {
		spotlightWin = createSpotlightWindow(opts.preloadPath, opts.pagesDir);
		spotlightWin.once('ready-to-show', () => {
			if (!spotlightWin || spotlightWin.isDestroyed()) return;
			spotlightWin.show();
			spotlightWin.focus();
			spotlightWin.webContents.send('spotlight:reset');
		});
		return;
	}

	if (spotlightWin.isVisible()) {
		spotlightWin.hide();
		return;
	}

	const primary = screen.getPrimaryDisplay();
	const wa = primary.workArea;
	const width = 660;
	const height = 500;
	const x = Math.round(wa.x + (wa.width - width) / 2);
	const y = Math.round(wa.y + wa.height * 0.2);
	spotlightWin.setBounds({ x, y, width, height });
	spotlightWin.show();
	spotlightWin.focus();
	spotlightWin.webContents.send('spotlight:reset');
}

export function registerSpotlightIpc(opts: { getMeta: () => Metadata; getWin: () => BrowserWindow | undefined; onOpenTargetUrl: (url: string) => void }) {
	if (spotlightIpcRegistered) return;
	spotlightIpcRegistered = true;

	ipcMain.on('spotlight:close', () => {
		if (spotlightWin && !spotlightWin.isDestroyed()) {
			spotlightWin.hide();
		}
	});

	ipcMain.on('spotlight:resize', () => {
		// Viewport is already sized dynamically in CSS within the transparent overlay window
	});

	ipcMain.on('spotlight:navigate', (_ev, rawUrl: string) => {
		if (spotlightWin && !spotlightWin.isDestroyed()) {
			spotlightWin.hide();
		}
		const target = resolveAppUrl(String(rawUrl || 'https://app.crea-accent.app'));
		opts.onOpenTargetUrl(target);
	});

	ipcMain.handle('spotlight:search', async (_ev, rawQuery: string): Promise<SpotlightItem[]> => {
		const q = String(rawQuery || '').trim();
		if (q.length < 2) return [];
		const apiBase = resolveApiBase();
		const netSession = opts.getWin()?.webContents.session || session.defaultSession;
		const doFetch = (url: string) =>
			netSession
				.fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5000) })
				.then((r) => (r.ok ? r.json() : null))
				.catch(() => null);

		const now = new Date();
		const calStart = new Date(now.getTime() - 30 * 86400_000).toISOString();
		const calEnd = new Date(now.getTime() + 120 * 86400_000).toISOString();

		const [dosRes, ordRes, stkRes, guiRes, calRes] = await Promise.all([
			doFetch(`${apiBase}/secure/dossiers?excludeStandalone=1&search=${encodeURIComponent(q)}&limit=5`),
			doFetch(`${apiBase}/secure/stock/cafca-orders?search=${encodeURIComponent(q)}&limit=5`),
			doFetch(`${apiBase}/secure/stock?search=${encodeURIComponent(q)}`),
			doFetch(`${apiBase}/secure/guidelines`),
			doFetch(`${apiBase}/secure/calendar/events?start=${encodeURIComponent(calStart)}&end=${encodeURIComponent(calEnd)}`),
		]);

		const results: SpotlightItem[] = [];
		const ql = q.toLowerCase();

		const dossiers = Array.isArray(dosRes?.dossiers) ? dosRes.dossiers : Array.isArray(dosRes?.data) ? dosRes.data : [];
		for (const d of dossiers.slice(0, 5)) {
			results.push({
				section: 'Dossiers & Projecten',
				title: d.name || d.dossierCode || d.id,
				sub: [d.dossierCode, d.clientName, d.address].filter(Boolean).join(' · '),
				badge: 'Dossier',
				url: `https://app.crea-accent.app/dossiers/${encodeURIComponent(d.id)}`,
			});
			if (Array.isArray(d.projects)) {
				for (const p of d.projects) {
					if (`${p.projectCode || ''} ${p.name || ''} ${p.subdossierLabel || ''}`.toLowerCase().includes(ql)) {
						results.push({
							section: 'Dossiers & Projecten',
							title: `${p.projectCode || p.subdossierLabel || ''} · ${p.name || ''}`.trim(),
							sub: `${d.dossierCode} · ${d.name}`,
							badge: 'Project',
							url: `https://app.crea-accent.app/dossiers/${encodeURIComponent(d.id)}?project=${encodeURIComponent(p.id)}`,
						});
					}
				}
			}
		}

		const calEvents = Array.isArray(calRes?.events) ? calRes.events : Array.isArray(calRes?.data) ? calRes.data : [];
		const matchedCal = calEvents.filter((ev: any) =>
			`${ev?.subject || ''} ${ev?.location || ''} ${ev?.ownerName || ''} ${ev?.werkbon?.werkbonCode || ''} ${ev?.werkbon?.clientName || ''}`.toLowerCase().includes(ql)
		);
		for (const ev of matchedCal.filter((e: any) => e?.eventType === 'werkbon' || e?.werkbon?.isWerkbon).slice(0, 4)) {
			const code = ev?.werkbon?.werkbonCode || 'Werkbon';
			const dateStr = ev?.startAt ? new Date(ev.startAt).toLocaleDateString('nl-BE') : '';
			results.push({
				section: 'Werkbonnen',
				title: `${code} · ${ev.subject || ev?.werkbon?.clientName || 'Werkbon'}`,
				sub: [ev.ownerName, dateStr, ev.location].filter(Boolean).join(' · '),
				badge: ev?.werkbon?.status || 'WB',
				url: 'https://app.crea-accent.app/werkbonnen',
			});
		}
		for (const ev of matchedCal.filter((e: any) => e?.eventType !== 'werkbon' && !e?.werkbon?.isWerkbon).slice(0, 4)) {
			const dt = ev?.startAt ? new Date(ev.startAt) : null;
			const dateStr = dt && !Number.isNaN(dt.getTime()) ? dt.toLocaleDateString('nl-BE', { day: '2-digit', month: '2-digit' }) : '';
			const timeStr = dt && !Number.isNaN(dt.getTime()) && !ev.isAllDay ? dt.toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' }) : 'Hele dag';
			results.push({
				section: 'Agenda',
				title: ev.subject || 'Afspraak',
				sub: [dateStr, timeStr, ev.ownerName, ev.location].filter(Boolean).join(' · '),
				badge: ev.eventType || 'Agenda',
				url: 'https://app.crea-accent.app/planning',
			});
		}

		const orders = Array.isArray(ordRes?.orders) ? ordRes.orders : [];
		for (const o of orders.slice(0, 4)) {
			results.push({
				section: 'Cafca Bestelbonnen',
				title: `${o.id} · ${o.supplierName || 'Cafca'}`,
				sub: [o.projectId, o.projectName, o.ref].filter(Boolean).join(' · '),
				badge: 'Bon',
				url: `https://stock.crea-accent.app?order=${encodeURIComponent(o.id)}`,
			});
		}

		const stockItems = Array.isArray(stkRes?.items) ? stkRes.items : Array.isArray(stkRes?.data) ? stkRes.data : [];
		for (const it of stockItems.filter((x: any) => `${x?.title || ''} ${x?.barcode || ''}`.toLowerCase().includes(ql)).slice(0, 4)) {
			results.push({
				section: 'Stock',
				title: it.title || it.barcode,
				sub: [it.barcode, typeof it.quantity === 'number' ? `${it.quantity} stuks` : '', it.locationName].filter(Boolean).join(' · '),
				badge: 'Stock',
				url: `https://stock.crea-accent.app?q=${encodeURIComponent(it.barcode || it.title || '')}`,
			});
		}

		const guidelines = Array.isArray(guiRes?.guidelines) ? guiRes.guidelines : Array.isArray(guiRes?.items) ? guiRes.items : [];
		for (const g of guidelines.filter((x: any) => `${x?.title || ''} ${x?.category || ''}`.toLowerCase().includes(ql)).slice(0, 4)) {
			results.push({
				section: 'Richtlijnen',
				title: g.title || g.fileName,
				sub: [g.category, g.version].filter(Boolean).join(' · '),
				badge: 'PDF',
				url: 'https://app.crea-accent.app/guidelines',
			});
		}

		return results;
	});

	ipcMain.on('spotlight:summon-ai', (_ev, rawPrompt: string) => {
		const prompt = String(rawPrompt || '').trim();
		if (spotlightWin && !spotlightWin.isDestroyed()) {
			spotlightWin.hide();
		}
		if (!prompt) return;
		const mainWin = opts.getWin();
		if (mainWin && !mainWin.isDestroyed()) {
			if (mainWin.isMinimized()) mainWin.restore();
			mainWin.show();
			mainWin.focus();
			void mainWin.webContents.executeJavaScript(`window.dispatchEvent(new CustomEvent('crea:spotlight-ai', { detail: ${JSON.stringify({ prompt })} }));`).catch(() => {});
		} else {
			opts.onOpenTargetUrl(resolveAppUrl('https://app.crea-accent.app'));
		}
	});

	ipcMain.on(
		'spotlight:summon-agenda',
		(
			_ev,
			input: {
				subject: string;
				eventType?: 'algemeen' | 'taak' | 'werkbon';
				startAt?: string;
				endAt?: string;
				isAllDay?: boolean;
				hasSpecificTime?: boolean;
				location?: string;
				dossierCode?: string;
				projectId?: string;
			}
		) => {
			if (spotlightWin && !spotlightWin.isDestroyed()) {
				spotlightWin.hide();
			}
			const mainWin = opts.getWin();
			const currentUrl = mainWin && !mainWin.isDestroyed() ? mainWin.webContents.getURL() : '';
			const isOnPlanning = /\/planning(\?|$|#)/i.test(currentUrl);
			if (isOnPlanning && mainWin && !mainWin.isDestroyed()) {
				if (mainWin.isMinimized()) mainWin.restore();
				mainWin.show();
				mainWin.focus();
				void mainWin.webContents.executeJavaScript(`window.dispatchEvent(new CustomEvent('crea:spotlight-agenda', { detail: ${JSON.stringify(input || {})} }));`).catch(() => {});
				return;
			}
			const params = new URLSearchParams({ spotlightNew: '1' });
			if (input?.subject) params.set('subject', input.subject);
			if (input?.eventType) params.set('eventType', input.eventType);
			if (input?.startAt) params.set('startAt', input.startAt);
			if (input?.endAt) params.set('endAt', input.endAt);
			if (input?.isAllDay) params.set('isAllDay', '1');
			if (input?.location) params.set('location', input.location);
			if (input?.dossierCode) params.set('dossierCode', input.dossierCode);
			if (input?.projectId) params.set('projectId', input.projectId);
			opts.onOpenTargetUrl(resolveAppUrl(`https://app.crea-accent.app/planning?${params.toString()}`));
		}
	);
}
