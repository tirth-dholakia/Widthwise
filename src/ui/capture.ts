/**
 * Capture & stitching engine for PNG screenshots (per-device + full canvas).
 *
 * MV3 notes:
 * - Cross-origin iframe contents cannot be read directly, so pixels come from
 *   the background worker via `browser.tabs.captureVisibleTab` — no
 *   DOM-to-canvas libraries, no SVG foreignObject, no chrome.debugger.
 * - Chrome throttles captureVisibleTab to 2 calls/second
 *   (MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND): multi-tile captures space
 *   calls at least MIN_CAPTURE_INTERVAL_MS apart, so a stitch is never
 *   rejected mid-way.
 * - Captured bitmaps are scaled by the viewer's devicePixelRatio; all crop
 *   rectangles are DPR-scaled and clamped via computeCropRect.
 * - A re-entrancy lock guarantees only one capture runs at a time.
 */

import type { CaptureVisibleTabResponse } from '../types/messages';
import { CAPTURE_VISIBLE_TAB } from '../types/messages';
import {
  buildScreenshotFilename,
  computeCropRect,
  intersectRects,
  planCanvasTiles,
  planPageTiles,
  type CropRect,
  type Rect,
  type Size,
} from '../utils/screenshot';

/** Chrome quota: MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND = 2 → ≥550 ms between calls. */
export const MIN_CAPTURE_INTERVAL_MS = 550;

/** Chrome caps canvas dimensions; refuse to build anything larger. */
export const MAX_STITCHED_EDGE_PX = 16384;

export interface CaptureFeedbackHooks {
  onProgress?(message: string): void;
  onWarning?(message: string): void;
  /** Called around every captureVisibleTab call so UI feedback (e.g. toasts) can be hidden from the captured pixels. */
  onSuspendFeedback?(): void;
  onResumeFeedback?(): void;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Wait two animation frames so the just-scrolled content is actually painted. */
function waitForPaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => resolve());
    });
  });
}

function decodeImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Failed to decode the captured screenshot.'));
    image.src = dataUrl;
  });
}

async function requestCaptureDataUrl(): Promise<string> {
  const response = (await browser.runtime.sendMessage({
    type: CAPTURE_VISIBLE_TAB,
  })) as CaptureVisibleTabResponse | undefined;
  if (!response?.ok) {
    throw new Error(response?.error ?? 'The screen capture request failed.');
  }
  return response.dataUrl;
}

/** The full window: what captureVisibleTab captures and what DOM rects are relative to. */
function windowViewport(): Size {
  return { width: window.innerWidth, height: window.innerHeight };
}

/** Visible client area of the scrolling canvas (scrollbars and topbar excluded). */
function canvasClientRect(canvasEl: HTMLElement): Rect {
  const { x, y } = canvasEl.getBoundingClientRect();
  return { x, y, width: canvasEl.clientWidth, height: canvasEl.clientHeight };
}

let lastCaptureAt = Number.NEGATIVE_INFINITY;

/** One capture of the visible tab: within Chrome's quota, without our own toasts in it. */
async function captureTab(hooks: CaptureFeedbackHooks): Promise<HTMLImageElement> {
  const elapsed = performance.now() - lastCaptureAt;
  if (elapsed < MIN_CAPTURE_INTERVAL_MS) await delay(MIN_CAPTURE_INTERVAL_MS - elapsed);
  hooks.onSuspendFeedback?.();
  try {
    return await decodeImage(await requestCaptureDataUrl());
  } finally {
    lastCaptureAt = performance.now();
    hooks.onResumeFeedback?.();
  }
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('PNG export failed.'));
    }, 'image/png');
  });
}

function drawCrop(image: HTMLImageElement, crop: CropRect, target: HTMLCanvasElement): void {
  const context = target.getContext('2d');
  if (!context) throw new Error('Offscreen canvas 2D context is unavailable.');
  context.drawImage(
    image,
    crop.x,
    crop.y,
    crop.width,
    crop.height,
    0,
    0,
    crop.width,
    crop.height,
  );
}

export function downloadBlob(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 5000);
}

export type ScreenshotOutputMode = 'download' | 'clipboard';

async function copyBlobToClipboard(blob: Blob): Promise<void> {
  // Works in focused chrome-extension:// pages without a clipboardWrite permission.
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
}

/**
 * Deliver the finished PNG: download it, or write it to the system clipboard.
 * Clipboard failures never pass silently — they surface as a clear error that
 * points at the download action.
 */
async function finishCapture(blob: Blob, filename: string, mode: ScreenshotOutputMode): Promise<string> {
  if (mode === 'clipboard') {
    try {
      await copyBlobToClipboard(blob);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`Clipboard write failed (${detail}). Use the download action instead.`);
    }
    return filename;
  }
  downloadBlob(blob, filename);
  return filename;
}

// ── Re-entrancy lock ────────────────────────────────────────────────────────

let captureInUse = false;

export function isCaptureInUse(): boolean {
  return captureInUse;
}

async function runExclusive<T>(task: () => Promise<T>): Promise<T> {
  if (captureInUse) throw new Error('A capture is already in progress.');
  captureInUse = true;
  try {
    return await task();
  } finally {
    captureInUse = false;
  }
}

// ── Per-device capture ──────────────────────────────────────────────────────

export interface CaptureDeviceOptions extends CaptureFeedbackHooks {
  /** The device card's iframe clip container (the rendered page viewport). */
  clipElement: HTMLElement;
  /** The scrollable canvas; anything outside its client area is hidden page chrome. */
  canvasEl: HTMLElement;
  url: string;
  deviceName: string;
  width: number;
  height: number;
  /** Where the PNG goes: browser download or system clipboard. */
  mode: ScreenshotOutputMode;
}

/**
 * Capture one device viewport and download it as a PNG.
 * Resolves with the generated filename.
 */
export async function captureDeviceFrame(options: CaptureDeviceOptions): Promise<string> {
  return runExclusive(async () => {
    const { clipElement, canvasEl } = options;
    clipElement.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    await waitForPaint();

    const image = await captureTab(options);
    // A tall device can be scrolled partly under the topbar; keep only the part
    // that is really visible inside the canvas.
    const rect = intersectRects(clipElement.getBoundingClientRect(), canvasClientRect(canvasEl));
    const dpr = window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
    const crop = computeCropRect(
      rect,
      windowViewport(),
      dpr,
      { width: image.naturalWidth, height: image.naturalHeight },
    );
    if (!crop) throw new Error('The device viewport is not visible on screen.');

    const target = document.createElement('canvas');
    target.width = crop.width;
    target.height = crop.height;
    drawCrop(image, crop, target);
    const blob = await canvasToBlob(target);
    const filename = buildScreenshotFilename({
      url: options.url,
      scope: 'device',
      deviceName: options.deviceName,
      width: options.width,
      height: options.height,
      now: new Date(),
    });
    await finishCapture(blob, filename, options.mode);
    return filename;
  });
}

// ── Full-page capture ───────────────────────────────────────────────────────

/** Fills the window with one device frame, so any part of it can be photographed. */
export interface CaptureStage {
  /** Put this point of the device viewport in the window's top-left corner. */
  pan(x: number, y: number): void;
  end(): void;
}

export interface CapturePageOptions extends CaptureFeedbackHooks {
  openStage(): CaptureStage;
  /** Prepare the page; resolves with its height, at most `maxHeight`. */
  start(maxHeight: number): Promise<number>;
  /** Resolves with the scroll position reached. */
  scrollTo(y: number, isFirst: boolean, isLast: boolean): Promise<number>;
  signal: AbortSignal;
  url: string;
  deviceName: string;
  width: number;
  height: number;
  mode: ScreenshotOutputMode;
}

/** Capture a device's whole page, at 100% zoom. `cutOffAt` is set when the page was too long for one image. */
export async function captureFullPage(options: CapturePageOptions): Promise<{ filename: string; cutOffAt: number | null }> {
  return runExclusive(async () => {
    const { signal, width, height } = options;
    const dpr = window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
    const maxHeight = Math.floor(MAX_STITCHED_EDGE_PX / dpr);
    const stage = options.openStage();
    const stitched = document.createElement('canvas');
    let cutOffAt: number | null = null;
    try {
      const pageHeight = await options.start(maxHeight);
      signal.throwIfAborted();
      if (pageHeight >= maxHeight) cutOffAt = maxHeight;
      stitched.width = Math.round(width * dpr);
      stitched.height = Math.round(pageHeight * dpr);
      const context = stitched.getContext('2d');
      if (!context) throw new Error('Offscreen canvas 2D context is unavailable.');

      const tiles = planPageTiles({ pageHeight, device: { width, height }, window: windowViewport() });
      const lastScrollY = tiles.at(-1)?.scrollY ?? 0;
      let requestedY = -1;
      let scrollY = 0;
      for (const [index, tile] of tiles.entries()) {
        options.onProgress?.(`Capturing page, ${index + 1} of ${tiles.length}. Esc stops.`);
        if (tile.scrollY !== requestedY) {
          requestedY = tile.scrollY;
          scrollY = await options.scrollTo(requestedY, requestedY === 0, requestedY === lastScrollY);
        }
        stage.pan(tile.panX, tile.panY);
        await waitForPaint();
        const image = await captureTab(options);
        signal.throwIfAborted();
        const crop = computeCropRect({ x: 0, y: 0, width: tile.width, height: tile.height }, windowViewport(), dpr, {
          width: image.naturalWidth,
          height: image.naturalHeight,
        });
        if (!crop) throw new Error('The page is not visible on screen.');
        context.drawImage(
          image,
          crop.x,
          crop.y,
          crop.width,
          crop.height,
          Math.round(tile.panX * dpr),
          Math.round((scrollY + tile.panY) * dpr),
          crop.width,
          crop.height,
        );
      }
    } finally {
      stage.end();
    }
    const blob = await canvasToBlob(stitched);
    const filename = buildScreenshotFilename({
      url: options.url,
      scope: 'page',
      deviceName: options.deviceName,
      width,
      now: new Date(),
    });
    await finishCapture(blob, filename, options.mode);
    return { filename, cutOffAt };
  });
}

// ── Full-canvas capture ─────────────────────────────────────────────────────

export interface CaptureCanvasOptions extends CaptureFeedbackHooks {
  /** The scrollable canvas element below the topbar. */
  canvasEl: HTMLElement;
  url: string;
  /** Where the PNG goes: browser download or system clipboard. */
  mode: ScreenshotOutputMode;
}

/**
 * Capture the whole scrollable canvas by stitching viewport tiles; downloads
 * a single PNG. Resolves with the generated filename.
 */
export async function captureFullCanvas(options: CaptureCanvasOptions): Promise<string> {
  return runExclusive(async () => {
    const { canvasEl } = options;
    const viewW = canvasEl.clientWidth;
    const viewH = canvasEl.clientHeight;
    if (viewW <= 0 || viewH <= 0) throw new Error('The canvas is not visible.');
    const plan = planCanvasTiles(canvasEl.scrollWidth, canvasEl.scrollHeight, viewW, viewH);
    if (plan.tiles.length === 0) throw new Error('Nothing to capture — the canvas is empty.');
    if (plan.truncated) {
      options.onWarning?.(`Canvas is very large — capturing the first ${plan.tiles.length} tiles only.`);
    }

    const originalScrollX = canvasEl.scrollLeft;
    const originalScrollY = canvasEl.scrollTop;
    const dpr = window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;

    // Crop the canvas's client area — its own scrollbars are excluded because
    // clientWidth/Height stop short of the scrollbar gutters.
    const cropRect = canvasClientRect(canvasEl);

    // Stitched bitmap covers exactly the captured region, at DPR scale for
    // HiDPI-sharp output.
    const capturedWidth = Math.max(...plan.tiles.map((tile) => tile.drawX + tile.width));
    const capturedHeight = Math.max(...plan.tiles.map((tile) => tile.drawY + tile.height));
    const stitchWidth = Math.round(capturedWidth * dpr);
    const stitchHeight = Math.round(capturedHeight * dpr);
    if (stitchWidth > MAX_STITCHED_EDGE_PX || stitchHeight > MAX_STITCHED_EDGE_PX) {
      throw new Error('The canvas is too large to stitch into a single PNG.');
    }
    const stitched = document.createElement('canvas');
    stitched.width = stitchWidth;
    stitched.height = stitchHeight;
    const stitchContext = stitched.getContext('2d');
    if (!stitchContext) throw new Error('Offscreen canvas 2D context is unavailable.');

    try {
      options.onProgress?.('Preparing canvas capture…');
      for (const [index, tile] of plan.tiles.entries()) {
        canvasEl.scrollLeft = tile.scrollX;
        canvasEl.scrollTop = tile.scrollY;
        await waitForPaint();

        options.onProgress?.(`Capturing tile ${index + 1} of ${plan.tiles.length}…`);
        const image = await captureTab(options);
        const crop = computeCropRect(cropRect, windowViewport(), dpr, {
          width: image.naturalWidth,
          height: image.naturalHeight,
        });
        if (!crop) throw new Error('The canvas is not visible on screen.');
        stitchContext.drawImage(
          image,
          crop.x,
          crop.y,
          crop.width,
          crop.height,
          Math.round(tile.drawX * dpr),
          Math.round(tile.drawY * dpr),
          crop.width,
          crop.height,
        );
      }
    } finally {
      // Always restore the user's scroll position, even on failure.
      canvasEl.scrollLeft = originalScrollX;
      canvasEl.scrollTop = originalScrollY;
    }

    const blob = await canvasToBlob(stitched);
    const filename = buildScreenshotFilename({ url: options.url, scope: 'canvas', now: new Date() });
    await finishCapture(blob, filename, options.mode);
    return filename;
  });
}
