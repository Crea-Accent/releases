/** @format */

import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { type StockOverviewItem } from '../api';
import { MOBILE_WAREHOUSE_ELEMENTS } from '../warehouseMap';

interface MobileWarehouse3DViewProps {
	selectedRackId?: string | null;
	activeShelfLevel?: number | null;
	activeShelfSlot?: string;
	items?: StockOverviewItem[];
	isDark: boolean;
	height?: number;
}

export function MobileWarehouse3DView({ selectedRackId = null, activeShelfLevel = null, activeShelfSlot = '', items = [], isDark, height = 280 }: MobileWarehouse3DViewProps) {
	const payloadJson = useMemo(() => {
		const mappedItems = items
			.filter((it) => Boolean(it.rackId))
			.map((it) => ({
				barcode: it.barcode,
				title: it.title,
				rackId: it.rackId,
				shelfLevel: it.shelfLevel ?? 1,
				shelfSlot: it.shelfSlot || 'a',
				quantity: it.quantity,
				min: it.min,
				max: it.max,
				needsOrder: Boolean(it.needsOrder),
			}));

		return JSON.stringify({
			elements: MOBILE_WAREHOUSE_ELEMENTS,
			items: mappedItems,
			selectedRackId,
			activeShelfLevel,
			activeShelfSlot,
			isDark,
		}).replace(/</g, '\\u003c');
	}, [items, selectedRackId, activeShelfLevel, activeShelfSlot, isDark]);

	const html = useMemo(() => {
		return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<style>
  html, body, #app { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: ${isDark ? '#0b0f14' : '#f4f6f8'}; touch-action: none; }
</style>
<script type="importmap">
{
  "imports": {
    "three": "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js",
    "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/"
  }
}
</script>
</head>
<body>
<div id="app"></div>
<script type="module">
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const DATA = ${payloadJson};
const container = document.getElementById('app');
const scene = new THREE.Scene();
scene.background = new THREE.Color(DATA.isDark ? 0x0b0f14 : 0xf4f6f8);

const camera = new THREE.PerspectiveCamera(48, container.clientWidth / Math.max(1, container.clientHeight), 0.1, 100);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(container.clientWidth, container.clientHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
container.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI / 2 - 0.04;
controls.minDistance = 1.6;
controls.maxDistance = 24;

scene.add(new THREE.HemisphereLight(0xffffff, 0x475569, 0.95));
const dirLight = new THREE.DirectionalLight(0xffffff, 1.05);
dirLight.position.set(10, 18, 4);
scene.add(dirLight);

// Floor slab
const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(14, 18),
  new THREE.MeshStandardMaterial({ color: DATA.isDark ? 0x161b22 : 0xe2e8f0, roughness: 0.9 })
);
floor.rotation.x = -Math.PI / 2;
floor.position.set(1.8, 0, -7.0);
scene.add(floor);

const grid = new THREE.GridHelper(18, 36, 0x475569, 0x334155);
grid.position.set(1.8, 0.004, -7.0);
grid.material.opacity = 0.25;
grid.material.transparent = true;
scene.add(grid);

function makeLabel(text, bg = 'rgba(15,23,42,0.86)', fg = '#f8fafc') {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  ctx.font = '700 24px sans-serif';
  const m = ctx.measureText(text);
  c.width = Math.ceil(m.width + 24);
  c.height = 40;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(0, 0, c.width, c.height, 8);
  ctx.fill();
  ctx.font = '700 24px sans-serif';
  ctx.fillStyle = fg;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 12, 21);
  const tex = new THREE.CanvasTexture(c);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
  sp.scale.set((c.width / 40) * 0.34, 0.34, 1);
  return sp;
}

const elemMap = new Map();

for (const el of DATA.elements) {
  const h = el.height || (el.isCart ? 1.82 : 2.0);
  const w = el.width;
  const d = el.depth;
  const levels = el.levels || 4;
  const isSelected = el.id === DATA.selectedRackId;
  const isDimmed = Boolean(DATA.selectedRackId) && !isSelected;

  const grp = new THREE.Group();
  grp.position.set(el.x, el.y || 0, el.z);
  if (el.rotationY) grp.rotation.y = el.rotationY;

  const baseColor = el.isCart ? 0x64748b : el.id.startsWith('grijs') ? 0x475569 : 0xea580c;
  const frameMat = new THREE.MeshStandardMaterial({
    color: baseColor,
    roughness: 0.5,
    transparent: isDimmed,
    opacity: isDimmed ? 0.25 : 1,
  });

  // 4 uprights
  const postGeo = new THREE.BoxGeometry(0.035, h, 0.035);
  for (const px of [-w / 2 + 0.02, w / 2 - 0.02]) {
    for (const pz of [-d / 2 + 0.02, d / 2 - 0.02]) {
      const post = new THREE.Mesh(postGeo, frameMat);
      post.position.set(px, h / 2, pz);
      grp.add(post);
    }
  }

  // Shelves
  const shelfGeo = new THREE.BoxGeometry(w - 0.02, 0.025, d - 0.02);
  const shelfMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.6,
    transparent: isDimmed,
    opacity: isDimmed ? 0.22 : 1,
  });
  for (let lvl = 0; lvl < levels; lvl++) {
    const sy = 0.12 + (lvl / Math.max(1, levels - 1)) * (h - 0.24);
    const shelf = new THREE.Mesh(shelfGeo, shelfMat);
    shelf.position.set(0, sy, 0);
    grp.add(shelf);
  }

  scene.add(grp);
  elemMap.set(el.id, grp);

  if (isSelected) {
    scene.add(new THREE.BoxHelper(grp, 0xa4b795));
  }

  const lbl = makeLabel(el.code, isSelected ? 'rgba(164, 183, 149, 0.95)' : 'rgba(15, 23, 42, 0.8)', isSelected ? '#0f172a' : '#f8fafc');
  lbl.position.set(el.x, (el.y || 0) + h + 0.24, el.z);
  scene.add(lbl);
}

// Render 3D article fill-level bars
const elemById = new Map(DATA.elements.map((e) => [e.id, e]));
function addArticleFill(el, shelfLevel, shelfSlot, color, fillRatio, labelText) {
  const levels = el.levels || 4;
  const h = el.height || (el.isCart ? 1.82 : 2.0);
  const lvlIdx = Math.min(levels - 1, Math.max(0, (shelfLevel || 1) - 1));
  const sy = 0.12 + (lvlIdx / Math.max(1, levels - 1)) * (h - 0.24);
  const slotChar = (shelfSlot || 'a').toLowerCase().charCodeAt(0) - 97;
  const slotIdx = Math.min(7, Math.max(0, Number.isFinite(slotChar) ? slotChar : 0));
  const alongX = el.width >= el.depth;
  const longLen = Math.max(el.width, el.depth);
  const shortLen = Math.min(el.width, el.depth);
  const usableLong = Math.max(0.18, longLen - 0.14);
  const offset = -usableLong / 2 + ((slotIdx + 0.5) / 8) * usableLong;
  const boxLong = Math.min(0.16, usableLong / 8.2);
  const boxShort = shortLen * 0.96;
  const maxBoxH = Math.min(0.17, Math.max(0.1, (h - 0.24) / Math.max(1, levels) - 0.04));

  const containerGrp = new THREE.Group();
  containerGrp.position.set(el.x, el.y || 0, el.z);
  if (el.rotationY) containerGrp.rotation.y = el.rotationY;

  const lx = alongX ? offset : 0;
  const lz = alongX ? 0 : offset;
  const bw = alongX ? boxLong : boxShort;
  const bd = alongX ? boxShort : boxLong;

  const fillH = maxBoxH * Math.max(0.18, Math.min(1, fillRatio));
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(bw * 0.94, fillH, bd * 0.96),
    new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.45, roughness: 0.35 })
  );
  mesh.position.set(lx, sy + 0.015 + fillH / 2, lz);
  containerGrp.add(mesh);

  if (labelText) {
    const sp = makeLabel(labelText, 'rgba(15, 23, 42, 0.92)', '#f8fafc');
    sp.position.set(lx, sy + maxBoxH + 0.14, lz);
    sp.scale.multiplyScalar(0.68);
    containerGrp.add(sp);
  }
  scene.add(containerGrp);
}

for (const it of DATA.items) {
  const el = elemById.get(it.rackId);
  if (!el) continue;
  const cap = it.max && it.max > 0 ? it.max : it.min && it.min > 0 ? it.min : 1;
  const ratio = it.quantity <= 0 ? 0.18 : Math.min(1, it.quantity / cap);
  const ok = it.quantity > 0 && !it.needsOrder && (it.min === undefined || it.quantity >= it.min);
  const color = it.quantity <= 0 ? 0xef4444 : ok ? 0x22c55e : 0xf59e0b;
  const label = el.id === DATA.selectedRackId ? el.code + (it.shelfLevel || '') + (it.shelfSlot || '') + ' (' + it.quantity + '/' + cap + ')' : '';
  addArticleFill(el, it.shelfLevel, it.shelfSlot, color, ratio, label);
}

// Focus camera on selected rack if set, otherwise overview
const selectedEl = DATA.selectedRackId ? elemById.get(DATA.selectedRackId) : null;
if (selectedEl) {
  controls.target.set(selectedEl.x, 1.0, selectedEl.z);
  camera.position.set(selectedEl.x - 2.6, 2.8, selectedEl.z + 2.8);
} else {
  controls.target.set(2.0, 0.5, -6.2);
  camera.position.set(9.5, 11.5, 2.5);
}
controls.update();

window.addEventListener('resize', () => {
  camera.aspect = container.clientWidth / Math.max(1, container.clientHeight);
  camera.updateProjectionMatrix();
  renderer.setSize(container.clientWidth, container.clientHeight);
});

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}
animate();
</script>
</body>
</html>`;
	}, [payloadJson, isDark]);

	return (
		<View style={[styles.wrap, { height }]}>
			<WebView source={{ html }} javaScriptEnabled domStorageEnabled style={styles.webview} />
		</View>
	);
}

const styles = StyleSheet.create({
	wrap: {
		width: '100%',
		borderRadius: 12,
		overflow: 'hidden',
	},
	webview: {
		flex: 1,
		backgroundColor: 'transparent',
	},
});
