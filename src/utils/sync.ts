/**
 * Pure helpers + message contracts for the cross-frame sync engine
 * (synchronized scrolling & navigation between device iframes and the viewer).
 *
 * No browser APIs — everything here is unit-testable. The transport is
 * window.postMessage between the viewer page and per-frame content scripts;
 * see entrypoints/frame-sync.content.ts.
 */

// ── Message contracts ───────────────────────────────────────────────────────

export const FRAME_READY = 'RESPOREVIEW_READY' as const;
export const FRAME_INIT = 'RESPOREVIEW_INIT' as const;
export const FRAME_SCROLL = 'RESPOREVIEW_SCROLL' as const;
export const FRAME_APPLY_SCROLL = 'RESPOREVIEW_APPLY_SCROLL' as const;
export const FRAME_NAV = 'RESPOREVIEW_NAV' as const;
export const FRAME_CONFIG = 'RESPOREVIEW_CONFIG' as const;

/** frame → viewer: a device frame booted (initial load or bfcache restore). */
export interface FrameReadyMessage {
  type: typeof FRAME_READY;
  url: string;
}

/** viewer → frame: registers the frame with the sync engine. */
export interface FrameInitMessage {
  type: typeof FRAME_INIT;
  deviceId: string;
  syncScroll: boolean;
  syncNav: boolean;
}

/** frame → viewer: the frame's document scrolled. */
export interface FrameScrollMessage {
  type: typeof FRAME_SCROLL;
  deviceId: string;
  ratioX: number;
  ratioY: number;
}

/** viewer → frame: scroll to these normalized ratios. */
export interface FrameApplyScrollMessage {
  type: typeof FRAME_APPLY_SCROLL;
  ratioX: number;
  ratioY: number;
}

/** frame → viewer: user navigated (link click, SPA route change, hash change). */
export interface FrameNavMessage {
  type: typeof FRAME_NAV;
  deviceId: string;
  url: string;
}

/** viewer → frame: live config update (no reload needed). */
export interface ViewerConfigMessage {
  type: typeof FRAME_CONFIG;
  syncScroll: boolean;
  syncNav: boolean;
}

/** Messages flowing frame → viewer. */
export type FrameSyncMessage = FrameReadyMessage | FrameScrollMessage | FrameNavMessage;
/** Messages flowing viewer → frame. */
export type ViewerSyncMessage = FrameInitMessage | FrameApplyScrollMessage | ViewerConfigMessage;

export function isFrameSyncMessage(value: unknown): value is FrameSyncMessage {
  if (typeof value !== 'object' || value === null) return false;
  const message = value as Record<string, unknown>;
  switch (message.type) {
    case FRAME_READY:
      return typeof message.url === 'string';
    case FRAME_SCROLL:
      return (
        typeof message.deviceId === 'string' &&
        typeof message.ratioX === 'number' &&
        typeof message.ratioY === 'number'
      );
    case FRAME_NAV:
      return typeof message.deviceId === 'string' && typeof message.url === 'string';
    default:
      return false;
  }
}

export function isViewerSyncMessage(value: unknown): value is ViewerSyncMessage {
  if (typeof value !== 'object' || value === null) return false;
  const message = value as Record<string, unknown>;
  switch (message.type) {
    case FRAME_INIT:
      return (
        typeof message.deviceId === 'string' &&
        typeof message.syncScroll === 'boolean' &&
        typeof message.syncNav === 'boolean'
      );
    case FRAME_APPLY_SCROLL:
      return typeof message.ratioX === 'number' && typeof message.ratioY === 'number';
    case FRAME_CONFIG:
      return typeof message.syncScroll === 'boolean' && typeof message.syncNav === 'boolean';
    default:
      return false;
  }
}

// ── Scroll ratio math ───────────────────────────────────────────────────────

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Normalized scroll position in [0, 1]. Ratios (not raw pixels) keep mobile
 * and desktop viewports proportionally aligned; pages that cannot scroll
 * (scrollHeight <= clientHeight → maxScroll <= 0) always report 0.
 */
export function toScrollRatio(offset: number, maxScroll: number): number {
  if (!Number.isFinite(offset) || !Number.isFinite(maxScroll) || maxScroll <= 0) return 0;
  return clamp(offset / maxScroll, 0, 1);
}

/** Inverse of toScrollRatio: whole-pixel offset for a ratio. */
export function fromScrollRatio(ratio: number, maxScroll: number): number {
  if (!Number.isFinite(ratio) || !Number.isFinite(maxScroll) || maxScroll <= 0) return 0;
  return clamp(Math.round(ratio * maxScroll), 0, Math.round(maxScroll));
}

// ── Echo suppression (programmatic scrolls must not echo back) ──────────────

export const SCROLL_ECHO_WINDOW_MS = 100;

export function nextSuppressUntil(now: number, windowMs: number = SCROLL_ECHO_WINDOW_MS): number {
  return now + windowMs;
}

export function isEchoSuppressed(suppressUntil: number, now: number): boolean {
  return now < suppressUntil;
}

// ── Navigation dedupe / cooldown ────────────────────────────────────────────

export const NAV_DEDUPE_COOLDOWN_MS = 800;

export interface NavDedupeState {
  lastUrl: string;
  lastAt: number;
}

export function createNavDedupeState(initialUrl = ''): NavDedupeState {
  return { lastUrl: initialUrl, lastAt: 0 };
}

/**
 * True when a frame-reported URL should trigger a cross-frame navigation.
 * - The same URL as the last synced one never re-triggers (READY storms).
 * - Any navigation within the cooldown window is ignored (echo bursts).
 */
export function shouldSyncNavigation(
  url: string,
  state: NavDedupeState,
  now: number,
  cooldownMs: number = NAV_DEDUPE_COOLDOWN_MS,
): boolean {
  if (!url || url === state.lastUrl) return false;
  if (now - state.lastAt < cooldownMs) return false;
  return true;
}

/** Pure state update after a navigation was synced. */
export function rememberNavigation(url: string, now: number): NavDedupeState {
  return { lastUrl: url, lastAt: now };
}
