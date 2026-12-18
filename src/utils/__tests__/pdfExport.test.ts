import { describe, it, expect } from 'vitest';
import { shareTextLayout, helveticaWidth, wrapTextToWidth } from '../pdfExport';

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

  it('counts characters outside printable ASCII as the widest glyph', () => {
    expect(helveticaWidth('ü', 10)).toBeCloseTo(10.15);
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
