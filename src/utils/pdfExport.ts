import { decodeShare } from './crypto';
import { siteUrl } from '../site';

/**
 * Minimal PDF 1.4 generator. No dependencies.
 * Produces one page per share with QR code image and text.
 */

interface QrImageData {
  readonly pixels: Uint8Array;
  readonly width: number;
  readonly height: number;
}

interface PdfObject {
  readonly header: string;
  readonly streamBytes?: Uint8Array;
}

const PAGE_WIDTH = 595; // A4
const PAGE_HEIGHT = 842;
const QR_SIZE = 200;
const MARGIN = 50;
const TEXT_WIDTH = PAGE_WIDTH - 2 * MARGIN;

// The page may be printed on A5 and folded in half. The fold runs across
// the middle of the page; the QR code sits in the lower half, clear of it.
const FOLD_Y = PAGE_HEIGHT / 2;
const FOLD_CLEARANCE = 20;

// Space between the QR code and the share text below it.
const QR_TEXT_GAP = 28;

// The share text ends at the bottom margin.
const SHARE_TEXT_BOTTOM = MARGIN;

// Share text sizes, largest first. The largest one that fits is used.
const SHARE_FONT_SIZES = [12, 11, 10, 9, 8, 7, 6, 5, 4];
const COURIER_ADVANCE = 0.6; // Courier glyph width, in units of font size
const LEADING_FACTOR = 1.3;

// ---------------------------------------------------------------------------
// QR rasterization
// ---------------------------------------------------------------------------

async function qrToRgb(shareData: string, size: number): Promise<QrImageData> {
  const container = document.createElement('div');
  container.style.position = 'absolute';
  container.style.left = '-9999px';
  container.style.top = '-9999px';
  document.body.appendChild(container);

  try {
    const React = await import('react');
    const ReactDOM = await import('react-dom/client');
    const { QRCodeSVG } = await import('../vendor/qrcode');

    const root = ReactDOM.createRoot(container);
    await new Promise<void>((resolve) => {
      root.render(
        React.createElement(QRCodeSVG, {
          value: shareData,
          size,
          level: 'M',
          includeMargin: true,
          bgColor: '#ffffff',
          fgColor: '#000000',
        }),
      );
      requestAnimationFrame(() => resolve());
    });

    await new Promise((r) => requestAnimationFrame(r));

    const svgElement = container.querySelector('svg');
    if (!svgElement) {
      throw new Error('QR SVG not rendered');
    }

    const svgString = new XMLSerializer().serializeToString(svgElement);
    root.unmount();

    return await rasterizeSvg(svgString, size);
  } finally {
    document.body.removeChild(container);
  }
}

async function rasterizeSvg(svgString: string, size: number): Promise<QrImageData> {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const img = new Image();
  const blob = new Blob([svgString], { type: 'image/svg+xml' });
  const url = URL.createObjectURL(blob);

  await new Promise<void>((resolve, reject) => {
    img.onload = () => {
      ctx.drawImage(img, 0, 0, size, size);
      URL.revokeObjectURL(url);
      resolve();
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to render QR code'));
    };
    img.src = url;
  });

  const imageData = ctx.getImageData(0, 0, size, size);
  const rgba = imageData.data;
  const rgb = new Uint8Array((rgba.length / 4) * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    rgb[j] = rgba[i];
    rgb[j + 1] = rgba[i + 1];
    rgb[j + 2] = rgba[i + 2];
  }

  return { pixels: rgb, width: size, height: size };
}

// ---------------------------------------------------------------------------
// PDF text helpers
// ---------------------------------------------------------------------------

// The fonts use WinAnsiEncoding (Windows-1252): one byte per character,
// covering ASCII, Latin-1 (ä, ö, ü, ß, é, ...) and a few more below.
// Bytes 0xA0-0xFF match Unicode U+00A0-U+00FF; 0x80-0x9F are these:
const WIN_ANSI_EXTRAS: Readonly<Record<string, number>> = {
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87,
  'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e,
  '\u2018': 0x91, '\u2019': 0x92, '\u201c': 0x93, '\u201d': 0x94, '•': 0x95,
  '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c,
  'ž': 0x9e, 'Ÿ': 0x9f,
};

/** The WinAnsiEncoding byte for `char`, or undefined if it has none. */
function winAnsiCode(char: string): number | undefined {
  const code = char.codePointAt(0)!;
  if (code >= 0x20 && code <= 0x7e) return code;
  if (code >= 0xa0 && code <= 0xff) return code;
  return WIN_ANSI_EXTRAS[char];
}

/**
 * `str` as the inside of a PDF string literal for a WinAnsiEncoding font.
 * Text is first composed (NFC), so "u" plus a combining diaeresis becomes
 * "ü". Bytes above ASCII are written as octal escapes, so the content
 * stream stays ASCII. Characters the encoding lacks become "?".
 */
export function pdfString(str: string): string {
  let out = '';
  for (const char of str.normalize('NFC')) {
    const code = winAnsiCode(char);
    if (code === undefined) {
      out += '?';
    } else if (char === '\\' || char === '(' || char === ')') {
      out += `\\${char}`;
    } else if (code > 0x7e) {
      out += `\\${code.toString(8).padStart(3, '0')}`;
    } else {
      out += char;
    }
  }
  return out;
}

// Helvetica glyph widths (Adobe AFM, 1/1000 of the font size) for the
// printable ASCII characters 32 (space) to 126 (~), in WinAnsiEncoding.
// prettier-ignore
const HELVETICA_WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, // space to /
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, // 0 to ?
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, // @ to O
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, // P to _
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, // ` to o
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,      // p to ~
];
// A few wide characters common in German text.
const HELVETICA_EXTRA_WIDTHS: Readonly<Record<string, number>> = {
  'ß': 611, '€': 556, '„': 333, '\u201c': 333, '\u201d': 333, '–': 556, '—': 1000,
};
// Any other character is counted as wide as the widest glyph, so text
// never runs past its line.
const HELVETICA_UNKNOWN_WIDTH = 1015;

/**
 * Helvetica width of one character, in 1/1000 of the font size. An
 * accented letter (ä, é, ...) is as wide as its base letter.
 */
function helveticaCharWidth(char: string): number {
  const ascii = HELVETICA_WIDTHS[char.charCodeAt(0) - 32];
  if (ascii !== undefined) return ascii;
  const extra = HELVETICA_EXTRA_WIDTHS[char];
  if (extra !== undefined) return extra;
  const base = char.normalize('NFD')[0]!;
  if (base !== char) return HELVETICA_WIDTHS[base.charCodeAt(0) - 32] ?? HELVETICA_UNKNOWN_WIDTH;
  return HELVETICA_UNKNOWN_WIDTH;
}

/** Width of `text` set in Helvetica at `fontSize`, in points. */
export function helveticaWidth(text: string, fontSize: number): number {
  let units = 0;
  for (const char of text.normalize('NFC')) {
    units += helveticaCharWidth(char);
  }
  return (units * fontSize) / 1000;
}

/**
 * Splits `text` into lines no wider than `maxWidth` points in Helvetica at
 * `fontSize`. Breaks between words; a word too wide for a line on its own
 * is broken between characters.
 */
export function wrapTextToWidth(text: string, fontSize: number, maxWidth: number): readonly string[] {
  const fits = (line: string): boolean => helveticaWidth(line, fontSize) <= maxWidth;
  const lines: string[] = [];
  let current = '';

  for (const word of text.normalize('NFC').split(/\s+/).filter((w) => w.length > 0)) {
    const candidate = current.length === 0 ? word : `${current} ${word}`;
    if (fits(candidate)) {
      current = candidate;
      continue;
    }
    if (current.length > 0) {
      lines.push(current);
    }
    current = '';
    for (const char of word) {
      if (current.length > 0 && !fits(current + char)) {
        lines.push(current);
        current = '';
      }
      current += char;
    }
    // `current` now holds the end of the word; the next word may join it.
  }
  if (current.length > 0) {
    lines.push(current);
  }

  return lines;
}

interface ShareTextLayout {
  readonly fontSize: number;
  readonly leading: number;
  readonly charsPerLine: number;
}

/**
 * The largest share text size whose lines fit in `availableHeight`. Long
 * shares get smaller text; the smallest size is used if none fits.
 */
export function shareTextLayout(shareLength: number, availableHeight: number): ShareTextLayout {
  let layout: ShareTextLayout | undefined;
  for (const fontSize of SHARE_FONT_SIZES) {
    const leading = Math.round(fontSize * LEADING_FACTOR * 10) / 10;
    const charsPerLine = Math.floor(TEXT_WIDTH / (fontSize * COURIER_ADVANCE));
    const lineCount = Math.ceil(shareLength / charsPerLine);
    layout = { fontSize, leading, charsPerLine };
    if (fontSize + (lineCount - 1) * leading <= availableHeight) {
      return layout;
    }
  }
  return layout!;
}

/** `date` as YYYY-MM-DD in the local time zone: the same in every language. */
export function formatDate(date: Date): string {
  const year = String(date.getFullYear());
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// ---------------------------------------------------------------------------
// PDF languages
// ---------------------------------------------------------------------------

export type PdfLanguage = 'en' | 'de';

export const PDF_LANGUAGE_NAMES: Readonly<Record<PdfLanguage, string>> = {
  en: 'English',
  de: 'Deutsch',
};

interface PdfTexts {
  readonly shareOf: (index: number, total: number) => string;
  readonly requires: (threshold: number) => string;
  readonly instructions: (othersNeeded: number) => string;
}

/** The fixed text on a share page. The description is printed as typed. */
export const PDF_TEXTS: Readonly<Record<PdfLanguage, PdfTexts>> = {
  en: {
    shareOf: (index, total) => `Share ${index} of ${total}`,
    requires: (threshold) => `Requires ${threshold} shares to recover`,
    instructions: (othersNeeded) =>
      `This is a piece of a TESSSERA document. Combine it with ${othersNeeded} other ${othersNeeded === 1 ? 'part' : 'parts'} to reveal the secret.`,
  },
  de: {
    shareOf: (index, total) => `Teil ${index} von ${total}`,
    requires: (threshold) => `Zur Wiederherstellung sind ${threshold} Teile nötig`,
    instructions: (othersNeeded) =>
      `Dies ist ein Teil eines TESSSERA-Dokuments. Kombinieren Sie ihn mit ${othersNeeded === 1 ? 'einem weiteren Teil' : `${othersNeeded} weiteren Teilen`}, um das Geheimnis wiederherzustellen.`,
  },
};

/** German for a German browser, English otherwise. */
export function defaultPdfLanguage(browserLanguage: string): PdfLanguage {
  return browserLanguage.toLowerCase().startsWith('de') ? 'de' : 'en';
}

export interface SharePdfOptions {
  readonly description?: string;
  /** Language of the fixed text; English if not given. */
  readonly language?: PdfLanguage;
  /** Date printed in the header; today if not given. */
  readonly date?: Date;
}

// ---------------------------------------------------------------------------
// PDF page content stream
// ---------------------------------------------------------------------------

function buildPageContentStream(
  share: string,
  meta: { readonly index: number; readonly total: number; readonly threshold: number },
  imageRef: string,
  description: string | undefined,
  language: PdfLanguage,
  date: Date,
): Uint8Array {
  const texts = PDF_TEXTS[language];
  let y = PAGE_HEIGHT - MARGIN;
  let stream = '';

  // --- TESSSERA header ---
  y -= 22;
  stream += 'BT\n';
  stream += `/F1 22 Tf\n`;
  stream += `${MARGIN} ${y} Td\n`;
  stream += `(${pdfString('TESSSERA')}) Tj\n`;
  stream += 'ET\n';

  // --- Date, right-aligned on the title line ---
  const dateText = formatDate(date);
  const dateX = PAGE_WIDTH - MARGIN - helveticaWidth(dateText, 12);
  stream += 'BT\n';
  stream += `/F1 12 Tf\n`;
  stream += `${dateX} ${y} Td\n`;
  stream += `(${pdfString(dateText)}) Tj\n`;
  stream += 'ET\n';

  // --- Share X of Y ---
  y -= 22;
  stream += 'BT\n';
  stream += `/F1 15 Tf\n`;
  stream += `${MARGIN} ${y} Td\n`;
  stream += `(${pdfString(texts.shareOf(meta.index, meta.total))}) Tj\n`;
  stream += 'ET\n';

  // --- Requires N shares ---
  y -= 19;
  stream += 'BT\n';
  stream += `/F1 12 Tf\n`;
  stream += `${MARGIN} ${y} Td\n`;
  stream += `(${pdfString(texts.requires(meta.threshold))}) Tj\n`;
  stream += 'ET\n';

  // --- Separator line ---
  y -= 12;
  stream += `${MARGIN} ${y} m ${PAGE_WIDTH - MARGIN} ${y} l 0.5 w S\n`;

  // --- Description (multi-line, word-wrapped) ---
  if (description) {
    const descLines = wrapTextToWidth(description, 12, TEXT_WIDTH);
    y -= 20 - 17; // first baseline 20 below the separator, then 17 apart
    stream += 'BT\n';
    stream += `/F1 12 Tf\n`;
    for (const line of descLines) {
      y -= 17;
      stream += `1 0 0 1 ${MARGIN} ${y} Tm\n`;
      stream += `(${pdfString(line)}) Tj\n`;
    }
    stream += 'ET\n';

    // --- Separator line under the description ---
    y -= 9;
    stream += `${MARGIN} ${y} m ${PAGE_WIDTH - MARGIN} ${y} l 0.5 w S\n`;
  }

  // --- Instructional text ---
  const instructionLines = wrapTextToWidth(
    texts.instructions(meta.threshold - 1),
    11,
    TEXT_WIDTH,
  );
  y -= 20;
  stream += 'BT\n';
  stream += `/F1 11 Tf\n`;
  stream += `${MARGIN} ${y} Td\n`;
  for (const line of instructionLines) {
    stream += `(${pdfString(line)}) Tj\n`;
    stream += '0 -16 Td\n';
    y -= 16;
  }
  stream += 'ET\n';

  // --- URL ---
  y -= 4;
  stream += 'BT\n';
  stream += `/F2 11 Tf\n`;
  stream += `${MARGIN} ${y} Td\n`;
  stream += `(${pdfString(siteUrl())}) Tj\n`;
  stream += 'ET\n';

  // --- Separator line ---
  y -= 16;
  stream += `${MARGIN} ${y} m ${PAGE_WIDTH - MARGIN} ${y} l 0.5 w S\n`;

  // --- QR Code (centered, in the lower half, clear of the fold) ---
  const qrTop = FOLD_Y - FOLD_CLEARANCE;
  const qrBottom = qrTop - QR_SIZE;
  const qrX = (PAGE_WIDTH - QR_SIZE) / 2;
  stream += `q\n${QR_SIZE} 0 0 ${QR_SIZE} ${qrX} ${qrBottom} cm\n/${imageRef} Do\nQ\n`;

  // --- Share text (monospace, as large as fits below the QR code) ---
  const textTop = qrBottom - QR_TEXT_GAP;
  const layout = shareTextLayout(share.length, textTop - SHARE_TEXT_BOTTOM);
  const shareLines: readonly string[] = Array.from(
    { length: Math.ceil(share.length / layout.charsPerLine) },
    (_, j) => share.slice(j * layout.charsPerLine, (j + 1) * layout.charsPerLine),
  );
  const textX = (PAGE_WIDTH - layout.charsPerLine * COURIER_ADVANCE * layout.fontSize) / 2;

  stream += 'BT\n';
  stream += `/F2 ${layout.fontSize} Tf\n`;
  stream += `${textX} ${textTop - layout.fontSize} Td\n`;
  for (const line of shareLines) {
    stream += `(${pdfString(line)}) Tj\n`;
    stream += `0 -${layout.leading} Td\n`;
  }
  stream += 'ET\n';

  return new TextEncoder().encode(stream);
}

// ---------------------------------------------------------------------------
// PDF serializer
// ---------------------------------------------------------------------------

function serializePdf(objects: readonly PdfObject[]): Uint8Array {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let byteOffset = 0;

  function writeStr(s: string): void {
    const bytes = encoder.encode(s);
    chunks.push(bytes);
    byteOffset += bytes.length;
  }

  writeStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  const objectOffsets: number[] = [];

  for (let i = 0; i < objects.length; i++) {
    objectOffsets.push(byteOffset);
    const obj = objects[i];
    writeStr(`${i + 1} 0 obj\n${obj.header}\n`);
    if (obj.streamBytes) {
      writeStr('stream\n');
      chunks.push(obj.streamBytes);
      byteOffset += obj.streamBytes.length;
      writeStr('\nendstream\n');
    }
    writeStr('endobj\n');
  }

  const xrefOffset = byteOffset;
  writeStr(`xref\n0 ${objects.length + 1}\n`);
  writeStr('0000000000 65535 f \n');
  for (const offset of objectOffsets) {
    writeStr(`${String(offset).padStart(10, '0')} 00000 n \n`);
  }

  writeStr(`trailer\n<<\n/Size ${objects.length + 1}\n/Root 1 0 R\n>>\n`);
  writeStr(`startxref\n${xrefOffset}\n%%EOF\n`);

  const totalSize = chunks.reduce((sum, c) => sum + c.length, 0);
  const pdfBytes = new Uint8Array(totalSize);
  let pos = 0;
  for (const chunk of chunks) {
    pdfBytes.set(chunk, pos);
    pos += chunk.length;
  }

  return pdfBytes;
}

// ---------------------------------------------------------------------------
// Single-share PDF builder
// ---------------------------------------------------------------------------

export async function buildSingleSharePDF(
  share: string,
  index: number,
  threshold: number,
  total: number,
  options: SharePdfOptions = {},
): Promise<Uint8Array> {
  const qrImage = await qrToRgb(share, QR_SIZE);
  const meta = { index, total, threshold };

  const objects: PdfObject[] = [];

  function addObject(header: string, streamBytes?: Uint8Array): number {
    objects.push({ header, streamBytes });
    return objects.length;
  }

  addObject('<<\n/Type /Catalog\n/Pages 2 0 R\n>>');
  addObject('');
  const pagesObjIdx = 1;

  const imgObjNum = addObject(
    `<<\n/Type /XObject\n/Subtype /Image\n/Width ${QR_SIZE}\n/Height ${QR_SIZE}\n/ColorSpace /DeviceRGB\n/BitsPerComponent 8\n/Length ${qrImage.pixels.length}\n>>`,
    qrImage.pixels,
  );

  const streamBytes = buildPageContentStream(
    share,
    meta,
    'Im0',
    options.description,
    options.language ?? 'en',
    options.date ?? new Date(),
  );
  const contentObjNum = addObject(
    `<<\n/Length ${streamBytes.length}\n>>`,
    streamBytes,
  );

  const font1ObjNum = addObject(
    '<<\n/Type /Font\n/Subtype /Type1\n/BaseFont /Helvetica\n/Encoding /WinAnsiEncoding\n>>',
  );
  const font2ObjNum = addObject(
    '<<\n/Type /Font\n/Subtype /Type1\n/BaseFont /Courier\n/Encoding /WinAnsiEncoding\n>>',
  );

  const resourcesObjNum = addObject(
    `<<\n/Font <<\n/F1 ${font1ObjNum} 0 R\n/F2 ${font2ObjNum} 0 R\n>>\n/XObject <<\n/Im0 ${imgObjNum} 0 R\n>>\n>>`,
  );

  const pageObjNum = addObject(
    `<<\n/Type /Page\n/Parent 2 0 R\n/MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}]\n/Contents ${contentObjNum} 0 R\n/Resources ${resourcesObjNum} 0 R\n>>`,
  );

  objects[pagesObjIdx] = {
    header: `<<\n/Type /Pages\n/Kids [${pageObjNum} 0 R]\n/Count 1\n>>`,
  };

  return serializePdf(objects);
}

// ---------------------------------------------------------------------------
// Download helpers
// ---------------------------------------------------------------------------

export function triggerDownload(bytes: Uint8Array | string, filename: string, mimeType: string): void {
  const part: BlobPart = typeof bytes === 'string'
    ? bytes
    : new Uint8Array(bytes);
  const blob = new Blob([part], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * A downloaded share's file name. The description stays out of it: file
 * names show up in folder listings, download histories, backups and
 * synced folders, where the description would say what the share is for.
 */
export function getShareFilename(index: number, total: number, ext: string): string {
  return `tesssera-share-${index}-of-${total}.${ext}`;
}

export async function exportSingleSharePDF(
  share: string,
  index: number,
  threshold: number,
  total: number,
  options: SharePdfOptions = {},
): Promise<void> {
  const pdfBytes = await buildSingleSharePDF(share, index, threshold, total, options);
  triggerDownload(pdfBytes, getShareFilename(index, total, 'pdf'), 'application/pdf');
}

export async function exportAllSharesPDF(
  shares: readonly string[],
  threshold: number,
  total: number,
  options: SharePdfOptions = {},
): Promise<void> {
  // One date for all shares, even across midnight.
  const sameDate = { ...options, date: options.date ?? new Date() };
  for (const shareStr of shares) {
    const meta = decodeShare(shareStr);
    await exportSingleSharePDF(shareStr, meta.index, threshold, total, sameDate);
  }
}
