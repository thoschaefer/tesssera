import { describe, it, expect } from 'vitest';
import { shareTextLayout, helveticaWidth, wrapTextToWidth, pdfString, formatDate } from '../pdfExport';

describe('shareTextLayout', () => {
  it('uses 12pt for a short share', () => {
    expect(shareTextLayout(120, 87).fontSize).toBe(12);
  });

  it('uses smaller text when the share does not fit at 12pt', () => {
    const layout = shareTextLayout(1000, 87);
    expect(layout.fontSize).toBeLessThan(12);
    const lineCount = Math.ceil(1000 / layout.charsPerLine);
    expect(layout.fontSize + (lineCount - 1) * layout.leading).toBeLessThanOrEqual(87);
  });

  it('falls back to the smallest size when nothing fits', () => {
    expect(shareTextLayout(100000, 87).fontSize).toBe(4);
  });
});

describe('helveticaWidth', () => {
  it('measures glyph widths from the font metrics', () => {
    // W = 944, i = 222, space = 278 (1/1000 of the font size)
    expect(helveticaWidth('W i', 10)).toBeCloseTo(14.44);
  });

  it('counts an accented letter as wide as its base letter', () => {
    expect(helveticaWidth('ü', 10)).toBeCloseTo(helveticaWidth('u', 10));
    expect(helveticaWidth('Ö', 10)).toBeCloseTo(helveticaWidth('O', 10));
  });

  it('counts characters it has no width for as the widest glyph', () => {
    expect(helveticaWidth('漢', 10)).toBeCloseTo(10.15);
  });
});

describe('wrapTextToWidth', () => {
  it('breaks between words and keeps every line within the width', () => {
    const text = 'WWWWW MMMMM Backup of the family password manager master key. '.repeat(4).trim();
    const lines = wrapTextToWidth(text, 12, 200);
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) {
      expect(helveticaWidth(line, 12)).toBeLessThanOrEqual(200);
    }
    expect(lines.join(' ')).toBe(text);
  });

  it('breaks a word wider than the line between characters', () => {
    const word = 'W'.repeat(50);
    const lines = wrapTextToWidth(word, 12, 100);
    expect(lines.join('')).toBe(word);
    for (const line of lines) {
      expect(helveticaWidth(line, 12)).toBeLessThanOrEqual(100);
    }
  });

  it('returns no lines for blank text', () => {
    expect(wrapTextToWidth('   ', 12, 100)).toEqual([]);
  });
});

describe('pdfString', () => {
  it('writes German umlauts and ß as WinAnsi octal escapes', () => {
    expect(pdfString('Äpfel, Öl, Übung, ä ö ü ß')).toBe(
      '\\304pfel, \\326l, \\334bung, \\344 \\366 \\374 \\337',
    );
  });

  it('composes a base letter and combining diaeresis into one umlaut', () => {
    expect(pdfString('u\u0308')).toBe('\\374');
  });

  it('writes German quotes and the euro sign from the 0x80-0x9F range', () => {
    expect(pdfString('\u201eHallo\u201c 5 \u20ac')).toBe('\\204Hallo\\223 5 \\200');
  });

  it('escapes backslashes and parentheses', () => {
    expect(pdfString('a\\b (c)')).toBe('a\\\\b \\(c\\)');
  });

  it('replaces characters the encoding lacks with a question mark', () => {
    expect(pdfString('漢 \u{1F600}')).toBe('? ?');
  });
});

describe('formatDate', () => {
  it('writes the local date as YYYY-MM-DD with zero padding', () => {
    expect(formatDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(formatDate(new Date(2026, 11, 18))).toBe('2026-12-18');
  });
});
