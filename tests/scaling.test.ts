import { describe, expect, it } from 'vitest';
import {
  clampZoom,
  computeClipBox,
  computeFitZoom,
  MAX_ZOOM,
  MIN_ZOOM,
  rotateSize,
} from '../src/utils/scaling';

describe('clampZoom', () => {
  it('clamps to the 25%–100% range', () => {
    expect(clampZoom(0.1)).toBe(MIN_ZOOM);
    expect(clampZoom(0.5)).toBe(0.5);
    expect(clampZoom(1)).toBe(MAX_ZOOM);
    expect(clampZoom(2)).toBe(MAX_ZOOM);
    expect(clampZoom(-Infinity)).toBe(MIN_ZOOM);
  });

  it('falls back to 100% for non-finite values', () => {
    expect(clampZoom(Number.NaN)).toBe(1);
  });
});

describe('computeClipBox', () => {
  it('returns the device size at 100% zoom', () => {
    expect(computeClipBox({ width: 390, height: 844 }, 1)).toEqual({ width: 390, height: 844 });
  });

  it('scales the clipping box while the iframe keeps true device pixels', () => {
    expect(computeClipBox({ width: 390, height: 844 }, 0.5)).toEqual({ width: 195, height: 422 });
    expect(computeClipBox({ width: 390, height: 844 }, 0.47)).toEqual({ width: 183, height: 397 });
  });

  it('never returns an empty box', () => {
    expect(computeClipBox({ width: 0, height: 0 }, 0.5)).toEqual({ width: 1, height: 1 });
  });
});

describe('rotateSize', () => {
  it('swaps width and height', () => {
    expect(rotateSize({ width: 390, height: 844 })).toEqual({ width: 844, height: 390 });
  });

  it('is its own inverse', () => {
    expect(rotateSize(rotateSize({ width: 1280, height: 800 }))).toEqual({ width: 1280, height: 800 });
  });
});

describe('computeFitZoom', () => {
  const base = { gap: 16, cardChrome: 26 };

  it('returns 100% when everything already fits', () => {
    expect(computeFitZoom({ ...base, availableWidth: 1000, deviceWidths: [300, 400] })).toBe(1);
  });

  it('floors to a whole percent that fits', () => {
    // Only the devices scale: (500 − 16 (gap) − 26 × 2 (chrome)) / 700 = 0.617… → 0.61
    expect(computeFitZoom({ ...base, availableWidth: 500, deviceWidths: [300, 400] })).toBe(0.61);
  });

  it('really fits the default devices, including unscalable card headers', () => {
    const deviceWidths = [390, 768, 1440];
    for (const minCardWidth of [0, 426]) {
      for (let availableWidth = 1400; availableWidth < 2700; availableWidth += 7) {
        const zoom = computeFitZoom({ ...base, availableWidth, deviceWidths, minCardWidth });
        const used = deviceWidths.reduce((sum, w) => sum + Math.max(minCardWidth, Math.round(w * zoom) + 26), 32);
        expect(used).toBeLessThanOrEqual(availableWidth);
      }
    }
  });

  it('clamps at the minimum zoom', () => {
    expect(computeFitZoom({ ...base, availableWidth: 10, deviceWidths: [1440] })).toBe(MIN_ZOOM);
  });

  it('handles degenerate input', () => {
    expect(computeFitZoom({ ...base, availableWidth: 800, deviceWidths: [] })).toBe(1);
    expect(computeFitZoom({ ...base, availableWidth: 0, deviceWidths: [390] })).toBe(1);
  });
});
