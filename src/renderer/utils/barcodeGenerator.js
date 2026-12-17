import { formatPKR } from './formatPKR';
/**
 * Code128B Barcode Generator — Pure JavaScript
 * Generates SVG strings for Code128B barcodes from text input.
 * Used for product barcode labels in BATSOS.
 */

// Code128B encoding patterns (each = 6 alternating bar/space widths)
const CODE128B_PATTERNS = [
  '212222','222122','222221','121223','121322','131222','122213','122312','132212','221213',
  '221312','231212','112232','122132','122231','113222','123122','123221','223211','221132',
  '221231','213212','223112','312131','311222','321122','321221','312212','322112','322211',
  '212123','212321','232121','111323','131123','131321','112313','132113','132311','211313',
  '231113','231311','112133','112331','132131','113123','113321','133121','313121','211331',
  '231131','213113','213311','213131','311123','311321','331121','312113','312311','332111',
  '314111','221411','431111','111224','111422','121124','121421','141122','141221','112214',
  '112412','122114','122411','142112','142211','241211','221114','413111','241112','134111',
  '111242','121142','121241','114212','124112','124211','411212','421112','421211','212141',
  '214121','412121','111143','111341','131141','114113','114311','411113','411311','113141',
  '114131','311141','411131','211412','211214','211232','2331112',
];

const START_B = 104;
const STOP = 106;

/**
 * Encode a text string to Code128B
 * @param {string} text - ASCII text to encode
 * @returns {number[]} Array of code values
 */
function encodeCode128B(text) {
  const codes = [START_B];
  for (let i = 0; i < text.length; i++) {
    const charCode = text.charCodeAt(i);
    if (charCode < 32 || charCode > 126) {
      codes.push(0); // Replace unsupported chars with space
    } else {
      codes.push(charCode - 32);
    }
  }
  
  // Calculate checksum
  let checksum = codes[0]; // Start code
  for (let i = 1; i < codes.length; i++) {
    checksum += codes[i] * i;
  }
  checksum = checksum % 103;
  codes.push(checksum);
  codes.push(STOP);
  
  return codes;
}

/**
 * Generate SVG string for a Code128B barcode
 * @param {string} text - Text to encode
 * @param {object} options - Rendering options
 * @param {number} [options.width=280] - SVG width
 * @param {number} [options.height=80] - Bar height
 * @param {number} [options.moduleWidth=2] - Width of narrowest bar
 * @param {boolean} [options.showText=true] - Show text below barcode
 * @param {string} [options.fontSize='12px'] - Font size for text
 * @returns {string} SVG markup string
 */
export function generateBarcodeSVG(text, options = {}) {
  if (!text || text.length === 0) return '';
  
  const {
    height = 80,
    moduleWidth = 2,
    showText = true,
    fontSize = '12px',
  } = options;

  const codes = encodeCode128B(text);
  
  // Build the bar pattern string
  let pattern = '';
  codes.forEach(code => {
    pattern += CODE128B_PATTERNS[code] || '';
  });
  
  // Calculate total width
  let totalModules = 0;
  for (const ch of pattern) {
    totalModules += parseInt(ch);
  }
  // Use integer pixel widths to avoid subpixel anti-aliasing when printing
  const mq = Math.max(1, moduleWidth);
  const quietZone = Math.round(10 * mq);
  const totalWidth = Math.round(totalModules * mq + quietZone * 2);
  const textHeight = showText ? 20 : 0;
  const svgHeight = height + textHeight + 10;
  
  // Build SVG bars
  let bars = '';
  let x = quietZone;
  let isBar = true;

  for (const ch of pattern) {
    const w = Math.round(parseInt(ch) * mq);
    if (isBar) {
      // round positions to integers to prevent blurry thin bars on print
      bars += `<rect x="${Math.round(x)}" y="5" width="${w}" height="${height}" fill="#000" stroke="none"/>`;
    }
    x += w;
    isBar = !isBar;
  }
  
  // Add text
  let textEl = '';
  if (showText) {
    textEl = `<text x="${totalWidth / 2}" y="${height + 18}" text-anchor="middle" 
      font-family="'JetBrains Mono', 'Courier New', monospace" font-size="${fontSize}" 
      fill="#000" letter-spacing="2" shape-rendering="crispEdges">${escapeXml(text)}</text>`;
  }
  
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="${svgHeight}" viewBox="0 0 ${totalWidth} ${svgHeight}" shape-rendering="crispEdges">
    <rect width="100%" height="100%" fill="#fff"/>
    ${bars}
    ${textEl}
  </svg>`;
}

/**
 * Generate a printable barcode label HTML for a product variant
 * @param {object} params
 * @param {string} params.productName - Product name
 * @param {string} params.variantDesc - e.g. "M / Black"
 * @param {string} params.barcode - Barcode string
 * @param {number} params.price - Price in paisa
 * @param {string} params.sku - Product SKU
 * @returns {string} Full HTML document for printing
 */
export function generateBarcodeLabelHTML({ productName, variantDesc, barcode, price, sku }) {
  const svg = generateBarcodeSVG(barcode, { height: 40, moduleWidth: 1, fontSize: '10px' });
  const priceFormatted = formatPKR(price);
  
  const showVariant = variantDesc && variantDesc !== productName;

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    @page { margin: 0; size: 50mm 30mm; }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { 
      font-family: 'Arial', sans-serif; 
      width: 50mm; height: 30mm; 
      display: flex; flex-direction: column; 
      align-items: center; justify-content: center;
      padding: 2mm;
    }
    .name { font-size: 7.5px; font-weight: bold; text-align: center; margin-bottom: 1mm; max-width: 46mm; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .variant { font-size: 6.5px; color: #555; margin-bottom: 1mm; max-width: 46mm; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .barcode-svg { max-width: 48mm; display: flex; justify-content: center; overflow: hidden; }
    .barcode-svg svg { shape-rendering: crispEdges; }
    .price { font-size: 11px; font-weight: bold; margin-top: 1mm; }
    .sku { font-size: 5.5px; color: #888; max-width: 46mm; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  </style>
</head>
<body>
  <div class="name">${escapeXml(productName)}</div>
  ${showVariant ? `<div class="variant">${escapeXml(variantDesc)}</div>` : ''}
  <div class="barcode-svg">${svg}</div>
  <div class="price">${priceFormatted}</div>
  <div class="sku">${escapeXml(sku)}</div>
</body>
</html>`;
}

/**
 * Normalize barcode strings for comparison/storage.
 * - Removes non-alphanumeric characters
 * - Converts to upper-case
 * @param {string} s
 * @returns {string}
 */
export function normalizeBarcode(s) {
  if (s === null || s === undefined) return '';
  return String(s).replace(/[^0-9A-Za-z]/g, '').toUpperCase();
}

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
