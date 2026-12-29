/**
 * Viewport scaling + rotation math.
 * Pure numeric module — unit-testable without a browser.
 */

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 1;
export const DEFAULT_ZOOM = 1;

export interface Size {
  width: number;
  height: number;
}

export function clampZoom(zoom: number): number {
  if (Number.isNaN(zoom)) return DEFAULT_ZOOM;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/**
 * Clipping box for a scaled iframe: device size × zoom, rounded to whole pixels.
 * The iframe itself keeps exact device dimensions (see viewer device cards), so
 * CSS media queries evaluate against the true width — only the box is scaled.
 */
export function computeClipBox(size: Size, zoom: number): Size {
  const scale = clampZoom(zoom);
  return {
    width: Math.max(1, Math.round(size.width * scale)),
    height: Math.max(1, Math.round(size.height * scale)),
  };
}

/** Swap width/height (device rotate button). */
export function rotateSize(size: Size): Size {
  return { width: size.height, height: size.width };
}

export interface FitZoomParams {
  availableWidth: number;
  deviceWidths: number[];
  /** Gap between cards, px. */
  gap: number;
  /** Fixed horizontal chrome per card (padding + borders), px. */
  cardChrome: number;
  /** Narrowest a card can get (its header controls do not scale), px. */
  minCardWidth?: number;
}

/**
 * Largest whole-percent zoom (≤ 1) that fits every card side-by-side. Only the
 * device widths scale: gaps, card chrome and the header minimum stay fixed.
 * Returns MIN_ZOOM when even that does not fit.
 */
export function computeFitZoom(params: FitZoomParams): number {
  const { availableWidth, deviceWidths, gap, cardChrome, minCardWidth = 0 } = params;
  if (deviceWidths.length === 0 || !Number.isFinite(availableWidth) || availableWidth <= 0) {
    return MAX_ZOOM;
  }
  const gaps = gap * (deviceWidths.length - 1);
  for (let percent = Math.round(MAX_ZOOM * 100); percent > MIN_ZOOM * 100; percent--) {
    const zoom = percent / 100;
    const cards = deviceWidths.reduce(
      (sum, width) => sum + Math.max(minCardWidth, Math.round(Math.max(0, width) * zoom) + cardChrome),
      0,
    );
    if (cards + gaps <= availableWidth) return zoom;
  }
  return MIN_ZOOM;
}
