// Builds the Tawaslo sticker (90 × 130 mm, same design as the site's "Make sticker files") in the browser,
// plus a plain QR image. Print-shop PDFs (CMYK, mirrored, white/cut layers) still come from GitHub Actions.
import TPL from './sticker-template.js';
import { create as qrCreate } from './qrcode.min.js';
import { displayCode } from './rules.js';

function qrRuns(text) {
  const q = qrCreate(text, { errorCorrectionLevel: 'H' });
  const n = q.modules.size;
  const runs = [];
  for (let y = 0; y < n; y++) {
    let x = 0;
    while (x < n) {
      if (q.modules.get(y, x)) { const s = x; while (x < n && q.modules.get(y, x)) x++; runs.push([s, y, x - s]); } else x++;
    }
  }
  return { n, runs };
}
const runsPath = (runs, ox, oy, m) => runs.map(([x, y, l]) => `M${(ox + x * m).toFixed(4)} ${(oy + y * m).toFixed(4)}h${(l * m).toFixed(4)}v${m.toFixed(4)}h${(-l * m).toFixed(4)}z`).join('');

/** Sticker SVG as seen from outside the car (proof orientation), with 2 mm bleed and a pink cut line. */
export function stickerSvg(url, code, { cutLine = true, trim = false } = {}) {
  const { W, H, bleed: b, panel: p, quiet } = TPL;
  const { n, runs } = qrRuns(url);
  const mod = p.size / (n + 2 * quiet);
  const qr = `<path fill="${TPL.qrColor}" d="${runsPath(runs, p.x + quiet * mod, p.y + quiet * mod, mod)}"/>`;
  // Serial label (e.g. "7KQ2 M9XH 4D"), right-aligned, from pre-outlined Manrope glyphs.
  const label = displayCode(code);
  const total = [...label].reduce((w, ch) => w + (TPL.glyphs[ch]?.w || 0), 0);
  let pen = TPL.serial.x - total;
  const glyphs = [...label].map((ch) => {
    const g = TPL.glyphs[ch]; if (!g) return '';
    const s = `<g transform="translate(${pen.toFixed(3)} ${TPL.serial.base.toFixed(3)})">${g.svg}</g>`;
    pen += g.w; return s;
  }).join('');
  const cut = cutLine ? `<rect x="0" y="0" width="${W}" height="${H}" rx="${TPL.corner}" fill="none" stroke="#E6007E" stroke-width="0.15"/>` : '';
  return `<?xml version="1.0" encoding="UTF-8"?>
${trim ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">` : `<svg xmlns="http://www.w3.org/2000/svg" width="${W + 2 * b}mm" height="${H + 2 * b}mm" viewBox="${-b} ${-b} ${W + 2 * b} ${H + 2 * b}">`}
<title>Tawaslo sticker ${label}</title>
${TPL.art}${qr}<g fill="${TPL.serial.fill}">${glyphs}</g>${cut}
</svg>`;
}

/** Plain QR code SVG (black on white, 4-module quiet zone). */
export function qrSvg(url, sizePx = 1024) {
  const { n, runs } = qrRuns(url);
  const t = n + 8;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${sizePx}" height="${sizePx}" viewBox="0 0 ${t} ${t}" shape-rendering="crispEdges"><rect width="${t}" height="${t}" fill="#fff"/><path fill="#111" d="${runsPath(runs, 4, 4, 1)}"/></svg>`;
}

/** Renders an SVG string to a PNG Blob. */
export async function svgToPng(svg, widthPx, heightPx) {
  const blob = new Blob([svg], { type: 'image/svg+xml' });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'sync';
    await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error('image')); img.src = url; });
    const c = document.createElement('canvas');
    c.width = widthPx; c.height = heightPx;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, widthPx, heightPx);
    ctx.drawImage(img, 0, 0, widthPx, heightPx);
    return await new Promise((ok) => c.toBlob(ok, 'image/png'));
  } finally { URL.revokeObjectURL(url); }
}

/** Sticker PNG at 300 dpi (with bleed): 94 × 134 mm → 1110 × 1583 px. */
export function stickerPng(url, code) {
  const { W, H, bleed: b } = TPL;
  const px = (mm) => Math.round((mm / 25.4) * 300);
  return svgToPng(stickerSvg(url, code, { cutLine: false }), px(W + 2 * b), px(H + 2 * b));
}

export function download(name, data, type) {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
