/** @format */

import React, { useMemo } from 'react';
import { Modal, SafeAreaView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { X } from '../icons';
import { type MobileThemePalette } from '../theme';

export interface SketchBackgroundImage {
	dataUri: string;
	width: number;
	height: number;
	pdfPtWidth?: number;
	pdfPtHeight?: number;
	label?: string;
}

interface PdfRasterizerModalProps {
	visible: boolean;
	theme: MobileThemePalette;
	hasExistingBackground: boolean;
	onClose: () => void;
	onClearBackground: () => void;
	onSelectPage: (bg: SketchBackgroundImage) => void;
}

export function PdfRasterizerModal({ visible, theme, hasExistingBackground, onClose, onClearBackground, onSelectPage }: PdfRasterizerModalProps) {
	const htmlSource = useMemo(() => {
		const isDark = theme.mode === 'dark';
		const bg = isDark ? '#09090b' : '#ffffff';
		const card = isDark ? '#18181b' : '#f4f4f5';
		const text = isDark ? '#f4f4f5' : '#111827';
		const muted = isDark ? '#a1a1aa' : '#6b7280';
		const border = isDark ? '#27272a' : '#e4e4e7';
		const accent = theme.accent;
		const accentText = theme.accentOnPrimary;

		return `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>
<style>
  * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, sans-serif; }
  body { margin: 0; padding: 16px; background: ${bg}; color: ${text}; display: flex; flex-direction: column; gap: 12px; min-height: 100vh; }
  .card { background: ${card}; border: 1px solid ${border}; border-radius: 12px; padding: 14px; display: flex; flex-direction: column; gap: 10px; }
  .btn { border: 1px solid ${border}; background: ${bg}; color: ${text}; border-radius: 9px; padding: 10px 14px; font-size: 13px; font-weight: 700; cursor: pointer; text-align: center; }
  .btn-primary { background: ${accent}; color: ${accentText}; border-color: ${accent}; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .muted { font-size: 12px; color: ${muted}; }
  #previewWrap { flex: 1; display: flex; align-items: center; justify-content: center; overflow: auto; min-height: 240px; }
  canvas { max-width: 100%; max-height: 55vh; border: 1px solid ${border}; border-radius: 8px; background: #ffffff; }
  input[type="file"] { display: none; }
</style>
</head>
<body>
  <div class="card">
    <label class="btn btn-primary" for="fileInput">Kies PDF of afbeelding</label>
    <input id="fileInput" type="file" accept="application/pdf,image/*" />
    <div id="status" class="muted">Selecteer een grondplan, schema (PDF) of afbeelding om als achtergrond op het tekencanvas te leggen.</div>
  </div>

  <div id="controls" class="card" style="display:none;">
    <div class="row">
      <button class="btn" id="prevBtn" type="button">Vorige</button>
      <span id="pageLabel" style="font-size:13px;font-weight:700;">Pagina 1 / 1</span>
      <button class="btn" id="nextBtn" type="button">Volgende</button>
    </div>
    <div id="previewWrap"><canvas id="pdfCanvas"></canvas></div>
    <button class="btn btn-primary" id="useBtn" type="button">Gebruik op tekencanvas</button>
  </div>

  <script>
    if (window.pdfjsLib) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    }
    var pdfDoc = null;
    var currentPage = 1;
    var currentFileName = '';
    var currentPdfPtW = 0;
    var currentPdfPtH = 0;
    var canvas = document.getElementById('pdfCanvas');
    var ctx = canvas.getContext('2d');
    var statusEl = document.getElementById('status');
    var controlsEl = document.getElementById('controls');
    var pageLabelEl = document.getElementById('pageLabel');

    function renderPdfPage(num) {
      if (!pdfDoc) return;
      statusEl.textContent = 'Pagina ' + num + ' laden in hoge resolutie...';
      pdfDoc.getPage(num).then(function(page) {
        var baseVp = page.getViewport({ scale: 1 });
        currentPdfPtW = baseVp.width;
        currentPdfPtH = baseVp.height;
        var baseMax = Math.max(1, Math.max(baseVp.width, baseVp.height));
        var targetScale = Math.min(4.0, Math.max(2.0, 3200 / baseMax));
        // Clamp to safe mobile WebView canvas pixel budget (~10M px)
        var estPixels = (baseVp.width * targetScale) * (baseVp.height * targetScale);
        if (estPixels > 10000000) {
          targetScale = Math.sqrt(10000000 / Math.max(1, baseVp.width * baseVp.height));
        }
        var vp = page.getViewport({ scale: targetScale });
        canvas.width = Math.round(vp.width);
        canvas.height = Math.round(vp.height);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        page.render({ canvasContext: ctx, viewport: vp }).promise.then(function() {
          pageLabelEl.textContent = 'Pagina ' + num + ' / ' + pdfDoc.numPages;
          statusEl.textContent = currentFileName + ' (' + canvas.width + '×' + canvas.height + ')';
        });
      }).catch(function(err) {
        statusEl.textContent = 'Fout bij renderen: ' + (err && err.message ? err.message : 'onbekend');
      });
    }

    document.getElementById('fileInput').addEventListener('change', function(e) {
      var file = e.target.files && e.target.files[0];
      if (!file) return;
      currentFileName = file.name || 'bestand';
      if (file.type && file.type.indexOf('image/') === 0) {
        var imgReader = new FileReader();
        imgReader.onload = function(ev) {
          var img = new Image();
          img.onload = function() {
            var maxDim = 3200;
            var scale = Math.min(1, maxDim / Math.max(img.width, img.height));
            canvas.width = Math.round(img.width * scale);
            canvas.height = Math.round(img.height * scale);
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            pdfDoc = null;
            currentPdfPtW = 0;
            currentPdfPtH = 0;
            controlsEl.style.display = 'flex';
            pageLabelEl.textContent = 'Afbeelding';
            statusEl.textContent = currentFileName;
          };
          img.src = ev.target.result;
        };
        imgReader.readAsDataURL(file);
        return;
      }

      if (!window.pdfjsLib) {
        statusEl.textContent = 'PDF-engine kon niet geladen worden (controleer internet).';
        return;
      }

      statusEl.textContent = 'PDF inlezen...';
      var reader = new FileReader();
      reader.onload = function(ev) {
        var typed = new Uint8Array(ev.target.result);
        pdfjsLib.getDocument({ data: typed }).promise.then(function(doc) {
          pdfDoc = doc;
          currentPage = 1;
          controlsEl.style.display = 'flex';
          renderPdfPage(currentPage);
        }).catch(function(err) {
          statusEl.textContent = 'PDF openen mislukt: ' + (err && err.message ? err.message : 'onbekend');
        });
      };
      reader.readAsArrayBuffer(file);
    });

    document.getElementById('prevBtn').addEventListener('click', function() {
      if (pdfDoc && currentPage > 1) {
        currentPage -= 1;
        renderPdfPage(currentPage);
      }
    });
    document.getElementById('nextBtn').addEventListener('click', function() {
      if (pdfDoc && currentPage < pdfDoc.numPages) {
        currentPage += 1;
        renderPdfPage(currentPage);
      }
    });
    document.getElementById('useBtn').addEventListener('click', function() {
      var dataUri = canvas.toDataURL('image/png');
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'pdf_page',
        dataUri: dataUri,
        width: canvas.width,
        height: canvas.height,
        pdfPtWidth: currentPdfPtW || undefined,
        pdfPtHeight: currentPdfPtH || undefined,
        fileName: currentFileName
      }));
    });
  </script>
</body>
</html>`;
	}, [theme]);

	return (
		<Modal visible={visible} animationType="slide" onRequestClose={onClose}>
			<SafeAreaView style={[styles.root, { backgroundColor: theme.background }]}>
				<View style={[styles.header, { borderBottomColor: theme.border, backgroundColor: theme.foreground }]}>
					<Text style={[styles.title, { color: theme.text }]}>PDF / Plan inladen</Text>
					<View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
						{hasExistingBackground && (
							<TouchableOpacity
								activeOpacity={0.8}
								onPress={() => {
									onClearBackground();
									onClose();
								}}
								style={[styles.clearBtn, { backgroundColor: theme.card, borderColor: theme.border }]}
							>
								<Text style={{ fontSize: 12, fontWeight: '700', color: theme.accentRed }}>Achtergrond wissen</Text>
							</TouchableOpacity>
						)}
						<TouchableOpacity activeOpacity={0.8} onPress={onClose} style={[styles.closeBtn, { backgroundColor: theme.card, borderColor: theme.border }]}>
							<X size={16} color={theme.text} strokeWidth={2.2} />
						</TouchableOpacity>
					</View>
				</View>

				<WebView
					source={{ html: htmlSource }}
					style={{ flex: 1, backgroundColor: theme.background }}
					onMessage={(event) => {
						try {
							const msg = JSON.parse(event.nativeEvent.data);
							if (msg?.type === 'pdf_page' && msg?.dataUri) {
								onSelectPage({
									dataUri: String(msg.dataUri),
									width: Number(msg.width) || 1000,
									height: Number(msg.height) || 1400,
									pdfPtWidth: Number(msg.pdfPtWidth) > 0 ? Number(msg.pdfPtWidth) : undefined,
									pdfPtHeight: Number(msg.pdfPtHeight) > 0 ? Number(msg.pdfPtHeight) : undefined,
									label: msg.fileName ? String(msg.fileName) : undefined,
								});
								onClose();
							}
						} catch {}
					}}
				/>
			</SafeAreaView>
		</Modal>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	header: {
		paddingHorizontal: 14,
		paddingVertical: 12,
		borderBottomWidth: 1,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	title: { fontSize: 15, fontWeight: '800' },
	clearBtn: {
		height: 32,
		paddingHorizontal: 10,
		borderRadius: 8,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	closeBtn: {
		width: 32,
		height: 32,
		borderRadius: 8,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
});
