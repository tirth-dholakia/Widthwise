/**
 * Pure geometry, tiling, and filename utilities for PNG screenshot capture.
 * No browser APIs — fully unit-testable. See src/ui/capture.ts for the engine.
 */

import { clamp } from './sync';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Overlap of two rects; zero-sized when they do not touch. */
export function intersectRects(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y),
  };
}

/**
 * Crop rectangle for a DOM rect against a captured tab bitmap.
 *
 * 1. Intersects the rect (CSS px, viewport-relative) with the visible viewport.
 * 2. Multiplies by devicePixelRatio (captureVisibleTab bitmaps are DPR-scaled).
 * 3. Rounds to integer pixels and clamps within the bitmap's actual size
 *    (the capture can be smaller than viewport × dpr under OS scaling quirks).
 *
 * Returns null when the visible intersection has zero area.
 */
export function computeCropRect(
  rect: Rect,
  viewport: Size,
  dpr: number,
  bitmapSize: Size,
): CropRect | null {
  const scale = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const left = Math.max(0, rect.x);
  const top = Math.max(0, rect.y);
  const right = Math.min(rect.x + rect.width, viewport.width);
  const bottom = Math.min(rect.y + rect.height, viewport.height);
  const cssWidth = right - left;
  const cssHeight = bottom - top;
  if (!Number.isFinite(cssWidth) || !Number.isFinite(cssHeight) || cssWidth <= 0 || cssHeight <= 0) {
    return null;
  }

  const bitmapWidth = Math.max(0, Math.round(Number.isFinite(bitmapSize.width) ? bitmapSize.width : 0));
  const bitmapHeight = Math.max(0, Math.round(Number.isFinite(bitmapSize.height) ? bitmapSize.height : 0));

  const x = clamp(Math.round(left * scale), 0, bitmapWidth);
  const y = clamp(Math.round(top * scale), 0, bitmapHeight);
  const width = Math.min(Math.round(cssWidth * scale), bitmapWidth - x);
  const height = Math.min(Math.round(cssHeight * scale), bitmapHeight - y);
  if (width <= 0 || height <= 0) return null;
  return { x, y, width, height };
}

export interface CanvasTile {
  /** Scroll position for this stop. */
  scrollX: number;
  scrollY: number;
  /** Position of the tile's crop in the stitched canvas (CSS px). */
  drawX: number;
  drawY: number;
  /** Visible content size at this stop (CSS px). */
  width: number;
  height: number;
}

export interface TilePlan {
  tiles: CanvasTile[];
  /** True when the canvas exceeded the tile cap; the plan is then partial. */
  truncated: boolean;
}

export const MAX_CANVAS_TILES = 25;

/**
 * Ordered scroll stops covering a scrollable canvas (contentWidth × contentHeight)
 * with its visible area (viewportWidth × viewportHeight), in row-major order.
 *
 * Final column/row stops are clamped to the maximum scroll offset so partial
 * edge tiles align exactly with the content's bottom/right edge — the stitch
 * never has blank margins. Adjacent tiles may overlap after clamping; overlap
 * contains identical content, so compositing at each tile's scroll offset is
 * seamless.
 *
 * Capped at `maxTiles` with a `truncated` flag so the UI can warn gracefully
 * instead of freezing on gigantic canvases.
 */
export function planCanvasTiles(
  contentWidth: number,
  contentHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  maxTiles: number = MAX_CANVAS_TILES,
): TilePlan {
  const contentW = Math.max(0, Math.floor(contentWidth));
  const contentH = Math.max(0, Math.floor(contentHeight));
  const viewW = Math.max(1, Math.floor(viewportWidth));
  const viewH = Math.max(1, Math.floor(viewportHeight));
  if (contentW <= 0 || contentH <= 0) return { tiles: [], truncated: false };

  const columns = Math.max(1, Math.ceil(contentW / viewW));
  const rows = Math.max(1, Math.ceil(contentH / viewH));
  const maxScrollX = Math.max(0, contentW - viewW);
  const maxScrollY = Math.max(0, contentH - viewH);
  const cap = Math.max(1, Math.floor(maxTiles));

  const tiles: CanvasTile[] = [];
  outer: for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      if (tiles.length >= cap) break outer;
      const scrollX = Math.min(column * viewW, maxScrollX);
      const scrollY = Math.min(row * viewH, maxScrollY);
      tiles.push({
        scrollX,
        scrollY,
        drawX: scrollX,
        drawY: scrollY,
        width: Math.min(viewW, contentW - scrollX),
        height: Math.min(viewH, contentH - scrollY),
      });
    }
  }
  return { tiles, truncated: columns * rows > cap };
}

export interface PageTile {
  /** Scroll position of the page for this photo. */
  scrollY: number;
  /** Part of the device viewport to photograph, CSS px. */
  panX: number;
  panY: number;
  width: number;
  height: number;
}

/**
 * Photos that cover a whole page, taken through a window that may be smaller
 * than the device. The page scrolls as far as it can; what is left below the
 * window at the end is reached by panning across the device viewport.
 */
export function planPageTiles(params: { pageHeight: number; device: Size; window: Size }): PageTile[] {
  const { pageHeight, device, window } = params;
  const stepX = Math.max(1, Math.min(device.width, Math.floor(window.width)));
  const stepY = Math.max(1, Math.min(device.height, Math.floor(window.height)));
  const maxScrollY = Math.max(0, pageHeight - device.height);
  const tiles: PageTile[] = [];
  for (let y = 0; y < pageHeight; y += stepY) {
    const scrollY = Math.min(y, maxScrollY);
    for (let x = 0; x < device.width; x += stepX) {
      tiles.push({
        scrollY,
        panX: x,
        panY: y - scrollY,
        width: Math.min(stepX, device.width - x),
        height: Math.min(stepY, pageHeight - y),
      });
    }
  }
  return tiles;
}

export type ScreenshotScope = 'device' | 'page' | 'canvas';

export interface ScreenshotFilenameParams {
  url: string;
  scope: ScreenshotScope;
  deviceName?: string;
  width?: number;
  height?: number;
  now: Date;
}

/** Lowercase, filesystem-safe: keep letters/digits/dots, collapse the rest into single hyphens. */
function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, '-')
    .replace(/[-.]{2,}/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');
}

function hostSlug(url: string): string {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    return slugify(parsed.port ? `${parsed.hostname}-${parsed.port}` : parsed.hostname);
  } catch {
    return '';
  }
}

/** Local-time timestamp used in download filenames: `YYYYMMDD-HHmmss`. */
export function formatTimestamp(now: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return (
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  );
}

/**
 * Filesystem-safe lowercase PNG filenames:
 * - device: `widthwise-<host>-<device-slug>-<W>x<H>-<YYYYMMDD-HHmmss>.png`
 * - page: `widthwise-<host>-<device-slug>-<W>w-full-page-<YYYYMMDD-HHmmss>.png`
 * - canvas: `widthwise-<host>-canvas-<YYYYMMDD-HHmmss>.png`
 * Falls back to `blank` (no URL) / `device` (no usable name).
 */
export function buildScreenshotFilename(params: ScreenshotFilenameParams): string {
  const host = hostSlug(params.url) || 'blank';
  const timestamp = formatTimestamp(params.now);
  if (params.scope === 'canvas') {
    return `widthwise-${host}-canvas-${timestamp}.png`;
  }
  const device = slugify(params.deviceName ?? '') || 'device';
  const width = Math.max(0, Math.round(params.width ?? 0));
  if (params.scope === 'page') return `widthwise-${host}-${device}-${width}w-full-page-${timestamp}.png`;
  const height = Math.max(0, Math.round(params.height ?? 0));
  return `widthwise-${host}-${device}-${width}x${height}-${timestamp}.png`;
}
