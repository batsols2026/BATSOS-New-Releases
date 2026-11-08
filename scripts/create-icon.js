/**
 * Generates build/icon.png (512×512) and build/icon.ico (256×256 embedded PNG).
 * Pure Node.js — no external dependencies.
 */
const zlib = require('zlib');
const fs   = require('fs');
const path = require('path');

// ── CRC32 ──────────────────────────────────────────────────────
const CRC_TABLE = (() => {
  const t = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t.push(c >>> 0);
  }
  return t;
})();
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function pngChunk(type, data) {
  const t   = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}

// ── Draw icon at given size S ──────────────────────────────────
function drawIcon(S) {
  const R = new Uint8Array(S * S);
  const G = new Uint8Array(S * S);
  const B = new Uint8Array(S * S);

  const set = (x, y, r, g, b) => {
    if (x < 0 || x >= S || y < 0 || y >= S) return;
    const i = y * S + x;
    R[i] = r; G[i] = g; B[i] = b;
  };

  const fillRect = (x, y, w, h, r, g, b) => {
    for (let py = y; py < y + h; py++)
      for (let px = x; px < x + w; px++)
        set(px, py, r, g, b);
  };

  const fillEllipse = (cx, cy, rx, ry, r, g, b, xMin = -Infinity) => {
    for (let py = Math.round(cy - ry); py <= Math.round(cy + ry); py++)
      for (let px = Math.round(cx - rx); px <= Math.round(cx + rx); px++) {
        if (px < xMin) continue;
        if (((px-cx)/rx)**2 + ((py-cy)/ry)**2 <= 1) set(px, py, r, g, b);
      }
  };

  const fillRoundedRect = (x, y, w, h, rad, r, g, b) => {
    fillRect(x + rad, y, w - 2*rad, h, r, g, b);
    fillRect(x, y + rad, w, h - 2*rad, r, g, b);
    fillEllipse(x+rad,     y+rad,     rad, rad, r, g, b);
    fillEllipse(x+w-rad-1, y+rad,     rad, rad, r, g, b);
    fillEllipse(x+rad,     y+h-rad-1, rad, rad, r, g, b);
    fillEllipse(x+w-rad-1, y+h-rad-1, rad, rad, r, g, b);
  };

  // Scale all values proportionally to S
  const p = (v) => Math.round(v * S / 512);

  // Background: deep navy
  fillRect(0, 0, S, S, 10, 14, 30);

  // Outer card shadow (darker indigo)
  fillRoundedRect(p(30), p(30), S - p(60), S - p(60), p(72), 55, 48, 163);

  // Main card (indigo-600)
  fillRoundedRect(p(40), p(40), S - p(80), S - p(80), p(68), 79, 70, 229);

  // Inner highlight (indigo-500, slightly brighter top-left)
  fillRoundedRect(p(52), p(52), p(200), p(200), p(50), 99, 91, 255);

  // ── Letter B in white ──
  const W = [255, 255, 255];
  const bLeft = p(150);
  const bTop  = p(108);
  const bHt   = p(296);
  const tk    = p(42);
  const armW  = p(120);

  // Vertical bar
  fillRect(bLeft, bTop, tk, bHt, ...W);
  // Top arm
  fillRect(bLeft, bTop, armW, tk, ...W);
  // Middle arm
  fillRect(bLeft, bTop + Math.round(bHt/2) - Math.round(tk/2), armW, tk, ...W);
  // Bottom arm
  fillRect(bLeft, bTop + bHt - tk, armW + p(16), tk, ...W);

  // Top bump (right half of ellipse)
  fillEllipse(bLeft + armW, bTop + Math.round(bHt*0.25), p(80), Math.round(bHt*0.25), ...W, bLeft + armW - p(4));
  // Bottom bump (slightly wider)
  fillEllipse(bLeft + armW + p(16), bTop + Math.round(bHt*0.75), p(96), Math.round(bHt*0.25), ...W, bLeft + armW - p(4));

  // ── Encode to PNG ──
  const rows = [];
  for (let y = 0; y < S; y++) {
    const row = Buffer.alloc(1 + S * 3);
    row[0] = 0;
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      row[1 + x*3]   = R[i];
      row[1 + x*3+1] = G[i];
      row[1 + x*3+2] = B[i];
    }
    rows.push(row);
  }

  const raw  = Buffer.concat(rows);
  const comp = zlib.deflateSync(raw, { level: 9 });

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4);
  ihdr[8] = 8; ihdr[9] = 2;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', comp),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ── Wrap a PNG buffer in an ICO container ─────────────────────
// Windows supports PNG-inside-ICO since Vista+
function pngToIco(pngBuf) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: 1 = ICO
  header.writeUInt16LE(1, 4); // count: 1 image

  const dir = Buffer.alloc(16);
  dir[0] = 0;   // width  (0 = 256)
  dir[1] = 0;   // height (0 = 256)
  dir[2] = 0;   // color count
  dir[3] = 0;   // reserved
  dir.writeUInt16LE(1,  4); // planes
  dir.writeUInt16LE(32, 6); // bits per pixel
  dir.writeUInt32LE(pngBuf.length, 8);  // size of image data
  dir.writeUInt32LE(22, 12);            // offset: 6 header + 16 dir

  return Buffer.concat([header, dir, pngBuf]);
}

// ── Output ────────────────────────────────────────────────────
const outDir = path.join(__dirname, '..', 'build');
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

const png512 = drawIcon(512);
const png256 = drawIcon(256);
const ico    = pngToIco(png256);

fs.writeFileSync(path.join(outDir, 'icon.png'), png512);
fs.writeFileSync(path.join(outDir, 'icon.ico'), ico);

console.log(`[icon] icon.png  ${(png512.length / 1024).toFixed(1)} KB`);
console.log(`[icon] icon.ico  ${(ico.length   / 1024).toFixed(1)} KB`);
