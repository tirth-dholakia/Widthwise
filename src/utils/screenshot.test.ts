import { describe, expect, it } from 'vitest';
import {
  intersectRects,
  planPageTiles, buildScreenshotFilename, computeCropRect, planCanvasTiles } from './screenshot';

describe('computeCropRect', () => {
  const viewport = { width: 1000, height: 800 };
  const bitmap = { width: 1000, height: 800 };

  it('crops a fully visible rect at 1× DPR', () => {
    expect(computeCropRect({ x: 0, y: 0, width: 100, height: 50 }, viewport, 1, bitmap)).toEqual({
      x: 0,
      y: 0,
      width: 100,
      height: 50,
    });
  });

  it('scales crops by 2× DPR', () => {
    expect(
      computeCropRect({ x: 10, y: 20, width: 30, height: 40 }, viewport, 2, { width: 2000, height: 1600 }),
    ).toEqual({ x: 20, y: 40, width: 60, height: 80 });
  });

  it('clips rects that extend past the viewport edges', () => {
    expect(
      computeCropRect({ x: -10, y: -20, width: 100, height: 120 }, viewport, 1, bitmap),
    ).toEqual({ x: 0, y: 0, width: 90, height: 100 });
    // bottom overhang only
    expect(computeCropRect({ x: 0, y: 700, width: 100, height: 500 }, viewport, 1, bitmap)).toEqual({
      x: 0,
      y: 700,
      width: 100,
      height: 100,
    });
  });

  it('clamps crops to the actual bitmap size', () => {
    // captured bitmap smaller than viewport × dpr (OS scaling quirks)
    expect(
      computeCropRect({ x: 0, y: 0, width: 1000, height: 800 }, viewport, 2, { width: 1200, height: 900 }),
    ).toEqual({ x: 0, y: 0, width: 1200, height: 900 });
  });

  it('returns null for zero-area or fully off-bitmap rects', () => {
    expect(computeCropRect({ x: 0, y: 0, width: 0, height: 50 }, viewport, 1, bitmap)).toBeNull();
    expect(computeCropRect({ x: 0, y: 0, width: 100, height: -5 }, viewport, 1, bitmap)).toBeNull();
    expect(computeCropRect({ x: 2000, y: 0, width: 100, height: 50 }, viewport, 1, bitmap)).toBeNull();
    // visible sliver starts beyond the bitmap's right edge
    expect(computeCropRect({ x: 900, y: 0, width: 200, height: 50 }, viewport, 1, { width: 500, height: 500 })).toBeNull();
  });

  it('treats a non-positive DPR as 1×', () => {
    expect(computeCropRect({ x: 10, y: 10, width: 20, height: 10 }, viewport, 0, bitmap)).toEqual({
      x: 10,
      y: 10,
      width: 20,
      height: 10,
    });
  });
});

describe('planCanvasTiles', () => {
  it('returns a single tile when the content fits the viewport', () => {
    expect(planCanvasTiles(800, 600, 1000, 800)).toEqual({
      truncated: false,
      tiles: [{ scrollX: 0, scrollY: 0, drawX: 0, drawY: 0, width: 800, height: 600 }],
    });
  });

  it('tiles horizontal-only Row layouts with the final tile right-aligned', () => {
    const plan = planCanvasTiles(2500, 800, 1000, 800);
    expect(plan.truncated).toBe(false);
    expect(plan.tiles).toEqual([
      { scrollX: 0, scrollY: 0, drawX: 0, drawY: 0, width: 1000, height: 800 },
      { scrollX: 1000, scrollY: 0, drawX: 1000, drawY: 0, width: 1000, height: 800 },
      { scrollX: 1500, scrollY: 0, drawX: 1500, drawY: 0, width: 1000, height: 800 },
    ]);
  });

  it('tiles 2D Wrap grids row-major with edge-aligned final tiles', () => {
    const plan = planCanvasTiles(1200, 2200, 1000, 1000);
    expect(plan.truncated).toBe(false);
    expect(plan.tiles).toHaveLength(6);
    expect(plan.tiles[0]).toEqual({ scrollX: 0, scrollY: 0, drawX: 0, drawY: 0, width: 1000, height: 1000 });
    // final column clamped to maxScrollX = 200
    expect(plan.tiles[1]).toEqual({ scrollX: 200, scrollY: 0, drawX: 200, drawY: 0, width: 1000, height: 1000 });
    expect(plan.tiles[2]).toEqual({ scrollX: 0, scrollY: 1000, drawX: 0, drawY: 1000, width: 1000, height: 1000 });
    // last tile: right- and bottom-aligned
    expect(plan.tiles[5]).toEqual({ scrollX: 200, scrollY: 1200, drawX: 200, drawY: 1200, width: 1000, height: 1000 });
  });

  it('handles exact multiples without drift', () => {
    expect(planCanvasTiles(2000, 1000, 1000, 1000).tiles).toEqual([
      { scrollX: 0, scrollY: 0, drawX: 0, drawY: 0, width: 1000, height: 1000 },
      { scrollX: 1000, scrollY: 0, drawX: 1000, drawY: 0, width: 1000, height: 1000 },
    ]);
  });

  it('caps the tile count and flags truncation', () => {
    const plan = planCanvasTiles(10000, 3000, 1000, 1000); // 10 × 3 = 30 > 25
    expect(plan.truncated).toBe(true);
    expect(plan.tiles).toHaveLength(25);
    expect(plan.tiles[0]).toEqual({ scrollX: 0, scrollY: 0, drawX: 0, drawY: 0, width: 1000, height: 1000 });
    // 25 tiles row-major → row 2, column 4
    expect(plan.tiles[24]).toEqual({
      scrollX: 4000,
      scrollY: 2000,
      drawX: 4000,
      drawY: 2000,
      width: 1000,
      height: 1000,
    });
  });

  it('supports custom caps and empty canvases', () => {
    const capped = planCanvasTiles(2500, 800, 1000, 800, 2);
    expect(capped.truncated).toBe(true);
    expect(capped.tiles).toHaveLength(2);
    expect(planCanvasTiles(0, 0, 1000, 800).tiles).toEqual([]);
    expect(planCanvasTiles(-5, 100, 1000, 800).tiles).toEqual([]);
  });
});

describe('buildScreenshotFilename', () => {
  const now = new Date(2026, 10, 30, 9, 5, 3); // 2026-11-30 09:05:03 local time

  it('builds per-device filenames from standard URLs', () => {
    expect(
      buildScreenshotFilename({
        url: 'https://example.com/some/path?x=1',
        scope: 'device',
        deviceName: 'Mobile',
        width: 390,
        height: 844,
        now,
      }),
    ).toBe('widthwise-example.com-mobile-390x844-20261130-090503.png');
  });

  it('keeps the port for localhost URLs', () => {
    expect(
      buildScreenshotFilename({
        url: 'http://localhost:3000/app',
        scope: 'device',
        deviceName: 'Tablet',
        width: 768,
        height: 1024,
        now,
      }),
    ).toBe('widthwise-localhost-3000-tablet-768x1024-20261130-090503.png');
  });

  it('strips unsafe characters from device names', () => {
    expect(
      buildScreenshotFilename({
        url: 'https://example.com/',
        scope: 'device',
        deviceName: 'My -- Device!!',
        width: 100,
        height: 200,
        now,
      }),
    ).toBe('widthwise-example.com-my-device-100x200-20261130-090503.png');
    expect(
      buildScreenshotFilename({
        url: 'https://example.com/',
        scope: 'device',
        deviceName: '   ',
        width: 100,
        height: 200,
        now,
      }),
    ).toBe('widthwise-example.com-device-100x200-20261130-090503.png');
  });

  it('falls back to blank when no URL is loaded', () => {
    expect(buildScreenshotFilename({ url: '', scope: 'canvas', now })).toBe(
      'widthwise-blank-canvas-20261130-090503.png',
    );
    expect(
      buildScreenshotFilename({
        url: 'not a url',
        scope: 'device',
        deviceName: 'Mobile',
        width: 390,
        height: 844,
        now,
      }),
    ).toBe('widthwise-blank-mobile-390x844-20261130-090503.png');
  });

  it('builds canvas filenames without device parts', () => {
    expect(
      buildScreenshotFilename({
        url: 'https://example.com/',
        scope: 'canvas',
        deviceName: 'Mobile',
        width: 390,
        height: 844,
        now,
      }),
    ).toBe('widthwise-example.com-canvas-20261130-090503.png');
  });

  it('zero-pads the timestamp', () => {
    expect(
      buildScreenshotFilename({ url: 'https://example.com/', scope: 'canvas', now: new Date(2026, 0, 2, 3, 4, 5) }),
    ).toBe('widthwise-example.com-canvas-20260102-030405.png');
  });
});

describe('intersectRects', () => {
  const canvas = { x: 0, y: 48, width: 1400, height: 752 };

  it('cuts off the part of a device scrolled under the topbar', () => {
    expect(intersectRects({ x: 28, y: -56, width: 390, height: 844 }, canvas)).toEqual({
      x: 28,
      y: 48,
      width: 390,
      height: 740,
    });
  });

  it('is empty when the rects do not touch', () => {
    const empty = intersectRects({ x: 0, y: -900, width: 390, height: 844 }, canvas);
    expect(empty.height).toBe(0);
  });
});

describe('planPageTiles', () => {
  const phone = { width: 390, height: 844 };

  it('covers every pixel of the page exactly once', () => {
    for (const window of [{ width: 1484, height: 764 }, { width: 300, height: 500 }, { width: 2000, height: 2000 }]) {
      for (const pageHeight of [844, 900, 1688, 5000]) {
        const tiles = planPageTiles({ pageHeight, device: phone, window });
        const area = tiles.reduce((sum, { width, height }) => sum + width * height, 0);
        expect(area).toBe(phone.width * pageHeight);
        for (const { scrollY, panX, panY, width, height } of tiles) {
          expect(scrollY).toBeLessThanOrEqual(pageHeight - phone.height);
          expect(panX + width).toBeLessThanOrEqual(phone.width);
          expect(panY + height).toBeLessThanOrEqual(phone.height);
          expect(width).toBeLessThanOrEqual(window.width);
          expect(height).toBeLessThanOrEqual(window.height);
        }
      }
    }
  });

  it('names full-page files after the device', () => {
    const now = new Date(2026, 10, 30, 9, 5, 3);
    expect(
      buildScreenshotFilename({ url: 'https://example.com/', scope: 'page', deviceName: 'My Phone', width: 390, now }),
    ).toBe('widthwise-example.com-my-phone-390w-full-page-20261130-090503.png');
  });
});
