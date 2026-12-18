import { describe, it, expect } from 'vitest';
import { shareTextLayout } from '../pdfExport';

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
