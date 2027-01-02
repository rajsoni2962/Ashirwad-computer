'use client';

import html2canvas from 'html2canvas';
import { toCanvas as domToCanvas } from 'html-to-image';
import { jsPDF } from 'jspdf';

export interface InvoiceImageOptions {
  format?: 'png' | 'jpeg' | 'jpg';
  quality?: number; // 0.1 to 1.0 (defaults to 0.95 for JPEG)
  scale?: number; // Device pixel ratio scaling (defaults to 2.5 for crisp print quality)
  filename?: string;
}

/**
 * Generates a clean, sanitized filename for invoice image export.
 */
export function getSanitizedInvoiceImageFilename(
  invoiceNumber: string,
  format: 'png' | 'jpeg' | 'jpg' = 'png'
): string {
  const sanitized = (invoiceNumber || 'INV').replace(/[^a-zA-Z0-9_-]/g, '-');
  const ext = format.toLowerCase() === 'jpeg' ? 'jpg' : format.toLowerCase();
  return `Ashirwad_Technologies_${sanitized}.${ext}`;
}

/**
 * Generates a clean, sanitized filename for invoice PDF export.
 */
export function getSanitizedPreviewPdfFilename(invoiceNumber: string): string {
  const sanitized = (invoiceNumber || 'INV').replace(/[^a-zA-Z0-9_-]/g, '-');
  return `Ashirwad_Technologies_${sanitized}.pdf`;
}

const UNSUPPORTED_COLOR_FN_RE = /\b(?:oklch|oklab|lab|lch|color-mix)\(/i;

/**
 * Uses a tiny 1x1 2D canvas context to natively convert any modern CSS color
 * (including Tailwind v4 `oklch(...)` / `oklab(...)` / `color-mix(...)`)
 * into a standard `rgba(...)` string that html2canvas parses losslessly.
 */
function createCssColorResolver() {
  const cache = new Map<string, string>();
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  return (cssColor: string): string => {
    if (!cssColor || !UNSUPPORTED_COLOR_FN_RE.test(cssColor)) return cssColor;
    const cached = cache.get(cssColor);
    if (cached) return cached;
    if (!ctx) return cssColor;

    try {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = 'rgba(0, 0, 0, 0)';
      ctx.fillStyle = cssColor;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      const resolved =
        a === 255
          ? `rgb(${r}, ${g}, ${b})`
          : `rgba(${r}, ${g}, ${b}, ${+(a / 255).toFixed(4)})`;
      cache.set(cssColor, resolved);
      return resolved;
    } catch {
      return cssColor;
    }
  };
}

/**
 * Replaces modern CSS color functions (`oklch(...)`, `oklab(...)`, `lab(...)`, `lch(...)`,
 * and nested `color-mix(...)`) inside CSS text with standard resolved `rgb()` / `rgba()` values
 * so html2canvas never fails when parsing Tailwind v4 stylesheets in production builds.
 */
function sanitizeCssTextColors(
  cssText: string,
  resolveColor: (raw: string) => string
): string {
  if (!cssText || !UNSUPPORTED_COLOR_FN_RE.test(cssText)) return cssText;

  // Iteratively replace innermost unsupported color functions first (handles nested color-mix(in oklab, oklch(...), ...))
  let output = cssText;
  for (let pass = 0; pass < 4; pass++) {
    if (!UNSUPPORTED_COLOR_FN_RE.test(output)) break;
    const next = output.replace(
      /\b(?:oklch|oklab|lab|lch|color-mix)\([^()]*\)/gi,
      (match) => {
        const resolved = resolveColor(match);
        return UNSUPPORTED_COLOR_FN_RE.test(resolved) ? 'rgb(15, 23, 42)' : resolved;
      }
    );
    if (next === output) break;
    output = next;
  }
  return output;
}

/**
 * Ensures all web fonts and images inside the Preview DOM are completely loaded
 * before capturing so logos, QR codes, and signatures never appear blank.
 */
async function waitForPreviewAssets(element: HTMLElement): Promise<void> {
  try {
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      await document.fonts.ready;
    }
  } catch {}

  const imgs = Array.from(element.querySelectorAll('img'));
  await Promise.all(
    imgs.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete && img.naturalWidth > 0) {
            resolve();
            return;
          }
          const done = () => {
            img.removeEventListener('load', done);
            img.removeEventListener('error', done);
            resolve();
          };
          img.addEventListener('load', done);
          img.addEventListener('error', done);
          setTimeout(done, 3000);
        })
    )
  );
}

/**
 * Captures the EXACT rendered Preview invoice DOM element (`#printable-invoice-document`)
 * into a high-resolution HTML Canvas without modifying the live Preview tab.
 *
 * Primary engine: `html-to-image` (SVG <foreignObject> rendered by the browser's own
 * native layout & font engine — guarantees pixel-exact text baseline, vertical centering,
 * flex/grid alignment, borders, logo, QR code, and signature matching the Preview tab).
 *
 * Fallback engine: `html2canvas` with Tailwind Preflight `img { display: block }` FontMetrics
 * baseline fix + Tailwind v4 `oklch()`/`oklab()`/`color-mix()` color sanitization.
 */
export async function captureInvoiceElementToCanvas(
  element: HTMLElement,
  options: { scale?: number } = {}
): Promise<HTMLCanvasElement> {
  const scale = options.scale !== undefined ? options.scale : 2.5;
  await waitForPreviewAssets(element);

  // 1. Primary: Browser-native <foreignObject> capture (100% identical to Chrome/Edge Preview)
  const cssW = element.offsetWidth || 794;
  const cssH = element.offsetHeight || 1123;
  const nativeStyle = {
    margin: '0',
    padding: '8mm 10mm',
    boxSizing: 'border-box',
    boxShadow: 'none',
    border: 'none',
    borderRadius: '0',
    transform: 'none',
    width: '210mm',
    maxWidth: '210mm',
    backgroundColor: '#ffffff',
  };

  for (const skipFonts of [false, true]) {
    try {
      const nativeCanvas = await domToCanvas(element, {
        pixelRatio: scale,
        backgroundColor: '#ffffff',
        width: cssW,
        height: cssH,
        cacheBust: false,
        skipFonts,
        style: nativeStyle,
      });
      if (nativeCanvas && nativeCanvas.width > 0 && nativeCanvas.height > 0) {
        return nativeCanvas;
      }
    } catch (nativeErr) {
      if (skipFonts) {
        console.warn('Browser-native invoice capture fell back to html2canvas:', nativeErr);
      }
    }
  }

  // 2. Fallback: html2canvas with FontMetrics baseline fix for Tailwind Preflight `img { display: block }`
  const resolveColor = createCssColorResolver();

  // Temporarily fix html2canvas FontMetrics probe <img> in document.body so Tailwind's global
  // `img { display: block }` never drops the 1×1 baseline probe onto a new line.
  const h2cFixStyle = document.createElement('style');
  h2cFixStyle.id = '__h2c_fontmetrics_baseline_fix';
  h2cFixStyle.textContent =
    'body > div[style*="visibility: hidden"] > img[width="1"][height="1"] { display: inline !important; vertical-align: baseline !important; }';
  document.head.appendChild(h2cFixStyle);

  // Snapshot resolved standard RGB colors from the live Preview DOM before cloning
  const liveNodes = [element, ...Array.from(element.querySelectorAll<HTMLElement>('*'))];
  const colorProps = [
    'color',
    'backgroundColor',
    'borderTopColor',
    'borderRightColor',
    'borderBottomColor',
    'borderLeftColor',
    'outlineColor',
    'textDecorationColor',
  ] as const;

  const resolvedColorSnapshots: Array<Record<string, string>> = liveNodes.map((node) => {
    const cs = window.getComputedStyle(node);
    const snap: Record<string, string> = {};
    for (const prop of colorProps) {
      const val = cs[prop];
      if (val && UNSUPPORTED_COLOR_FN_RE.test(val)) {
        snap[prop] = resolveColor(val);
      }
    }
    return snap;
  });

  try {
    return await html2canvas(element, {
      scale,
      useCORS: true,
      allowTaint: true,
      backgroundColor: '#ffffff',
      logging: false,
      windowWidth: 1200,
      onclone: (clonedDoc, clonedElement) => {
        // 1. Reset any responsive preview scaling / hidden offscreen opacity on ancestor wrappers
        let parent = clonedElement.parentElement;
        while (parent && parent !== clonedDoc.body) {
          parent.style.transform = 'none';
          parent.style.opacity = '1';
          parent.style.overflow = 'visible';
          parent.style.width = 'auto';
          parent.style.height = 'auto';
          parent = parent.parentElement;
        }

        // 2. Enforce exact unified A4 container dimensions & margins matching Preview and @media print
        clonedElement.style.margin = '0';
        clonedElement.style.padding = '8mm 10mm';
        clonedElement.style.boxSizing = 'border-box';
        clonedElement.style.boxShadow = 'none';
        clonedElement.style.border = 'none';
        clonedElement.style.borderRadius = '0';
        clonedElement.style.width = '210mm';
        clonedElement.style.maxWidth = '210mm';
        clonedElement.style.backgroundColor = '#ffffff';

        // Ensure table cells explicitly preserve vertical-align: middle inside html2canvas
        clonedElement.querySelectorAll<HTMLTableCellElement>('th, td').forEach((cell) => {
          cell.style.verticalAlign = 'middle';
        });

        // 3. Apply resolved standard rgb()/rgba() colors to every cloned node so html2canvas
        //    never fails on Tailwind v4 oklch() / color-mix() values
        const clonedNodes = [
          clonedElement,
          ...Array.from(clonedElement.querySelectorAll<HTMLElement>('*')),
        ];
        clonedNodes.forEach((clonedNode, i) => {
          const snap = resolvedColorSnapshots[i];
          if (!snap) return;
          for (const [prop, rgbVal] of Object.entries(snap)) {
            (clonedNode.style as any)[prop] = rgbVal;
          }
        });

        // 4. Sanitize both inline <style> tags AND linked Next.js Tailwind v4 stylesheets in clonedDoc
        //    so html2canvas never aborts on oklch() / oklab() / color-mix() in production builds
        try {
          const liveSheets = Array.from(document.styleSheets);
          const linkedTags = Array.from(
            clonedDoc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')
          );
          for (const linkTag of linkedTags) {
            const href = linkTag.href || linkTag.getAttribute('href') || '';
            const matchingSheet = liveSheets.find(
              (s) => s.href && (s.href === href || s.href.endsWith(href))
            );
            if (!matchingSheet) continue;
            try {
              const rulesText = Array.from(matchingSheet.cssRules || [])
                .map((r) => r.cssText)
                .join('\n');
              if (UNSUPPORTED_COLOR_FN_RE.test(rulesText)) {
                const replacementStyle = clonedDoc.createElement('style');
                replacementStyle.textContent = sanitizeCssTextColors(rulesText, resolveColor);
                linkTag.parentNode?.insertBefore(replacementStyle, linkTag);
                linkTag.remove();
              }
            } catch {
              // Skip cross-origin stylesheets that cannot be read
            }
          }
        } catch {}

        const styleTags = Array.from(clonedDoc.querySelectorAll('style'));
        for (const tag of styleTags) {
          if (tag.textContent && UNSUPPORTED_COLOR_FN_RE.test(tag.textContent)) {
            tag.textContent = sanitizeCssTextColors(tag.textContent, resolveColor);
          }
        }
      },
    });
  } finally {
    h2cFixStyle.remove();
  }
}

/**
 * Exports the EXACT rendered Preview DOM element (`#printable-invoice-document`) directly
 * into a crisp A4 portrait PDF (`210 × 297 mm`).
 * Zero alternate template or secondary invoice reconstruction is used.
 */
export async function generateInvoicePdfFromPreviewElement(
  element: HTMLElement,
  invoiceNumber: string,
  options: { scale?: number } = {}
): Promise<{ doc: jsPDF; blob: Blob; file: File; filename: string; arrayBuffer: ArrayBuffer }> {
  const canvas = await captureInvoiceElementToCanvas(element, {
    scale: options.scale !== undefined ? options.scale : 2.5,
  });

  const A4_WIDTH_MM = 210;
  const A4_HEIGHT_MM = 297;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const imgWidthMm = A4_WIDTH_MM;
  const imgHeightMm = (canvas.height * imgWidthMm) / canvas.width;

  if (imgHeightMm <= A4_HEIGHT_MM) {
    // Fits cleanly on ONE single A4 portrait page at exact 100% width
    const imgData = canvas.toDataURL('image/png', 1.0);
    doc.addImage(imgData, 'PNG', 0, 0, imgWidthMm, imgHeightMm, undefined, 'FAST');
  } else if (imgHeightMm <= A4_HEIGHT_MM * 1.08) {
    // Within ~8% of single-page height: scale proportionally to fit cleanly on ONE A4 page
    // without creating a nearly blank trailing page 2
    const fitRatio = A4_HEIGHT_MM / imgHeightMm;
    const drawW = imgWidthMm * fitRatio;
    const drawH = A4_HEIGHT_MM;
    const offsetX = (A4_WIDTH_MM - drawW) / 2;
    const imgData = canvas.toDataURL('image/png', 1.0);
    doc.addImage(imgData, 'PNG', offsetX, 0, drawW, drawH, undefined, 'FAST');
  } else {
    // Multi-page invoice (e.g. 20+ items): slice canvas cleanly into exact A4 portrait pages
    const pageHeightPx = Math.floor((canvas.width * A4_HEIGHT_MM) / A4_WIDTH_MM);
    let offsetY = 0;
    let pageIndex = 0;

    while (offsetY < canvas.height) {
      const sliceH = Math.min(pageHeightPx, canvas.height - offsetY);
      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = canvas.width;
      pageCanvas.height = sliceH;
      const pCtx = pageCanvas.getContext('2d');
      if (pCtx) {
        pCtx.fillStyle = '#ffffff';
        pCtx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
        pCtx.drawImage(canvas, 0, offsetY, canvas.width, sliceH, 0, 0, canvas.width, sliceH);
      }

      if (pageIndex > 0) doc.addPage();
      const sliceHeightMm = (sliceH * A4_WIDTH_MM) / canvas.width;
      const pageData = pageCanvas.toDataURL('image/png', 1.0);
      doc.addImage(pageData, 'PNG', 0, 0, A4_WIDTH_MM, sliceHeightMm, undefined, 'FAST');

      offsetY += sliceH;
      pageIndex += 1;
    }
  }

  const filename = getSanitizedPreviewPdfFilename(invoiceNumber);
  const arrayBuffer = doc.output('arraybuffer');
  const blob = doc.output('blob');
  const file = new File([blob], filename, { type: 'application/pdf' });

  return { doc, blob, file, filename, arrayBuffer };
}

/**
 * Generates an image Blob and DataURL from an invoice DOM element.
 */
export async function generateInvoiceImageBlob(
  element: HTMLElement,
  options: InvoiceImageOptions = {}
): Promise<{ blob: Blob; dataUrl: string; filename: string; mimeType: string }> {
  const canvas = await captureInvoiceElementToCanvas(element, { scale: options.scale || 2.5 });
  const rawFormat = (options.format || 'png').toLowerCase();
  const isJpeg = rawFormat === 'jpeg' || rawFormat === 'jpg';
  const mimeType = isJpeg ? 'image/jpeg' : 'image/png';
  const quality = options.quality !== undefined ? options.quality : 0.95;
  const ext = isJpeg ? 'jpg' : 'png';

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to generate image blob from invoice canvas'));
          return;
        }
        const dataUrl = canvas.toDataURL(mimeType, quality);
        const filename =
          options.filename || `Ashirwad_Technologies_Invoice.${ext}`;
        resolve({ blob, dataUrl, filename, mimeType });
      },
      mimeType,
      quality
    );
  });
}

/**
 * Triggers a direct browser download for an image Blob.
 */
export function downloadImageBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 1000);
}

/**
 * High-level helper: Captures invoice element and triggers instant browser download.
 */
export async function downloadInvoiceImage(
  element: HTMLElement,
  invoiceNumber: string,
  format: 'png' | 'jpeg' | 'jpg' = 'png'
): Promise<string> {
  const filename = getSanitizedInvoiceImageFilename(invoiceNumber, format);
  const { blob } = await generateInvoiceImageBlob(element, { format, filename });
  downloadImageBlob(blob, filename);
  return filename;
}

/**
 * Opens the high-resolution invoice image in a new browser tab for viewing or mobile saving.
 */
export async function viewInvoiceImageInNewTab(
  element: HTMLElement,
  format: 'png' | 'jpeg' | 'jpg' = 'png'
): Promise<void> {
  const { blob } = await generateInvoiceImageBlob(element, { format });
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 120000);
}

/**
 * Copies the invoice image to the system clipboard (allowing instant Ctrl+V into WhatsApp, Email, etc.).
 */
export async function copyInvoiceImageToClipboard(element: HTMLElement): Promise<boolean> {
  try {
    const canvas = await captureInvoiceElementToCanvas(element, { scale: 2.5 });
    return new Promise((resolve) => {
      canvas.toBlob(async (blob) => {
        if (!blob) {
          resolve(false);
          return;
        }
        try {
          if (typeof navigator !== 'undefined' && navigator.clipboard && typeof ClipboardItem !== 'undefined') {
            await navigator.clipboard.write([
              new ClipboardItem({ 'image/png': blob }),
            ]);
            resolve(true);
          } else {
            resolve(false);
          }
        } catch (e) {
          console.warn('Clipboard write error:', e);
          resolve(false);
        }
      }, 'image/png');
    });
  } catch (e) {
    console.error('Failed to copy invoice image to clipboard:', e);
    return false;
  }
}

/**
 * Converts a Blob to a File object for use with the Web Share API.
 */
export function blobToFile(blob: Blob, filename: string, mimeType?: string): File {
  return new File([blob], filename, { type: mimeType || blob.type || 'image/png' });
}
