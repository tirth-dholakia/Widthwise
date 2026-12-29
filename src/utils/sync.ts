/**
 * Pure helpers + message contracts for the cross-frame sync engine
 * (synchronized scrolling & navigation between device iframes and the viewer).
 *
 * No browser APIs — everything here is unit-testable. The transport is
 * window.postMessage between the viewer page and per-frame content scripts;
 * see entrypoints/frame-sync.content.ts.
 */

import { isBreakpointReport, type BreakpointReport } from './breakpoints';
import { isMobileCheckMode, isMobileIssueList, type MobileCheckMode, type MobileIssue } from './mobile-checks';
import { isOverflowResult, MAX_LABEL_LENGTH, type OverflowResult } from './overflow';
import type { SweepMeasurement } from './sweep';

// ── Message contracts ───────────────────────────────────────────────────────

export const FRAME_READY = 'WIDTHWISE_READY' as const;
export const FRAME_INIT = 'WIDTHWISE_INIT' as const;
export const FRAME_SCROLL = 'WIDTHWISE_SCROLL' as const;
export const FRAME_APPLY_SCROLL = 'WIDTHWISE_APPLY_SCROLL' as const;
export const FRAME_NAV = 'WIDTHWISE_NAV' as const;
export const FRAME_CONFIG = 'WIDTHWISE_CONFIG' as const;
export const FRAME_OVERFLOW = 'WIDTHWISE_OVERFLOW' as const;
export const FRAME_SHOW_OVERFLOW = 'WIDTHWISE_SHOW_OVERFLOW' as const;
export const FRAME_BREAKPOINTS = 'WIDTHWISE_BREAKPOINTS' as const;
export const FRAME_MEASURE = 'WIDTHWISE_MEASURE' as const;
export const FRAME_MEASURED = 'WIDTHWISE_MEASURED' as const;
export const FRAME_MOBILE = 'WIDTHWISE_MOBILE' as const;
export const FRAME_SHOW_MOBILE = 'WIDTHWISE_SHOW_MOBILE' as const;
export const FRAME_CAPTURE = 'WIDTHWISE_CAPTURE' as const;
export const FRAME_CAPTURED = 'WIDTHWISE_CAPTURED' as const;

/** Per-device settings a frame needs; sent with INIT and on every change. */
export interface FrameSettings {
  syncScroll: boolean;
  syncNav: boolean;
  findOverflow: boolean;
  /** The emulated device draws scrollbars over the page (phones, tablets). */
  overlayScrollbars: boolean;
  findBreakpoints: boolean;
  mobileChecks: MobileCheckMode;
}

/** frame → viewer: a device frame booted (initial load or bfcache restore). */
export interface FrameReadyMessage {
  type: typeof FRAME_READY;
  url: string;
}

/** viewer → frame: registers the frame with the sync engine. */
export interface FrameInitMessage extends FrameSettings {
  type: typeof FRAME_INIT;
  deviceId: string;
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
  /** False when the page navigated by itself (redirect, timer), without a recent user gesture. */
  userInitiated: boolean;
}

/** viewer → frame: live config update (no reload needed). */
export interface ViewerConfigMessage extends FrameSettings {
  type: typeof FRAME_CONFIG;
}

/** frame → viewer: overflow finder results; sent whenever they change. */
export interface FrameOverflowMessage extends OverflowResult {
  type: typeof FRAME_OVERFLOW;
  deviceId: string;
}

/** frame → viewer: breakpoints in the page's stylesheets; sent whenever they change. */
export interface FrameBreakpointsMessage extends BreakpointReport {
  type: typeof FRAME_BREAKPOINTS;
  deviceId: string;
}

/** viewer → frame: measure overflow once the frame has been resized to `width`. */
export interface FrameMeasureMessage {
  type: typeof FRAME_MEASURE;
  requestId: number;
  width: number;
}

/** frame → viewer: answer to FRAME_MEASURE. */
export interface FrameMeasuredMessage extends SweepMeasurement {
  type: typeof FRAME_MEASURED;
  deviceId: string;
  requestId: number;
}

/**
 * viewer → frame: steps of a full-page screenshot. `y` is the scroll position,
 * or for 'start' the tallest page that fits in one image.
 */
export interface FrameCaptureMessage {
  type: typeof FRAME_CAPTURE;
  requestId: number;
  step: 'start' | 'scroll' | 'end';
  y: number;
  isFirst: boolean;
  isLast: boolean;
}

/** frame → viewer: page height after 'start', scroll position after 'scroll'. */
export interface FrameCapturedMessage {
  type: typeof FRAME_CAPTURED;
  deviceId: string;
  requestId: number;
  y: number;
}

/** frame → viewer: mobile check results; sent whenever they change. */
export interface FrameMobileMessage {
  type: typeof FRAME_MOBILE;
  deviceId: string;
  issues: MobileIssue[];
}

/** viewer → frame: scroll to an element from the last mobile check results. */
export interface FrameShowMobileMessage {
  type: typeof FRAME_SHOW_MOBILE;
  index: number;
}

/** viewer → frame: scroll to an element from the last overflow results. */
export interface FrameShowOverflowMessage {
  type: typeof FRAME_SHOW_OVERFLOW;
  index: number;
}

/** Messages flowing frame → viewer. */
export type FrameSyncMessage =
  | FrameReadyMessage
  | FrameScrollMessage
  | FrameNavMessage
  | FrameOverflowMessage
  | FrameMobileMessage
  | FrameBreakpointsMessage
  | FrameMeasuredMessage
  | FrameCapturedMessage;
/** Messages flowing viewer → frame. */
export type ViewerSyncMessage =
  | FrameInitMessage
  | FrameApplyScrollMessage
  | ViewerConfigMessage
  | FrameShowOverflowMessage
  | FrameShowMobileMessage
  | FrameMeasureMessage
  | FrameCaptureMessage;

function hasFrameSettings(message: Record<string, unknown>): boolean {
  return (
    typeof message.syncScroll === 'boolean' &&
    typeof message.syncNav === 'boolean' &&
    typeof message.findOverflow === 'boolean' &&
    typeof message.overlayScrollbars === 'boolean' &&
    typeof message.findBreakpoints === 'boolean' &&
    isMobileCheckMode(message.mobileChecks)
  );
}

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
      return (
        typeof message.deviceId === 'string' &&
        typeof message.url === 'string' &&
        typeof message.userInitiated === 'boolean'
      );
    case FRAME_OVERFLOW:
      return typeof message.deviceId === 'string' && isOverflowResult(message);
    case FRAME_MOBILE:
      return typeof message.deviceId === 'string' && isMobileIssueList(message.issues);
    case FRAME_BREAKPOINTS:
      return typeof message.deviceId === 'string' && isBreakpointReport(message);
    case FRAME_MEASURED:
      return (
        typeof message.deviceId === 'string' &&
        Number.isInteger(message.requestId) &&
        Number.isFinite(message.pagePx) &&
        typeof message.cause === 'string' &&
        message.cause.length <= MAX_LABEL_LENGTH
      );
    case FRAME_CAPTURED:
      return (
        typeof message.deviceId === 'string' &&
        Number.isInteger(message.requestId) &&
        Number.isFinite(message.y) &&
        (message.y as number) >= 0
      );
    default:
      return false;
  }
}

export function isViewerSyncMessage(value: unknown): value is ViewerSyncMessage {
  if (typeof value !== 'object' || value === null) return false;
  const message = value as Record<string, unknown>;
  switch (message.type) {
    case FRAME_INIT:
      return typeof message.deviceId === 'string' && hasFrameSettings(message);
    case FRAME_APPLY_SCROLL:
      return typeof message.ratioX === 'number' && typeof message.ratioY === 'number';
    case FRAME_CONFIG:
      return hasFrameSettings(message);
    case FRAME_SHOW_OVERFLOW:
    case FRAME_SHOW_MOBILE:
      return Number.isInteger(message.index);
    case FRAME_MEASURE:
      return Number.isInteger(message.requestId) && Number.isInteger(message.width);
    case FRAME_CAPTURE:
      return (
        Number.isInteger(message.requestId) &&
        (message.step === 'start' || message.step === 'scroll' || message.step === 'end') &&
        Number.isFinite(message.y) &&
        typeof message.isFirst === 'boolean' &&
        typeof message.isLast === 'boolean'
      );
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

// ── Navigation sync ─────────────────────────────────────────────────────────

/**
 * How long after a viewer-initiated load a frame's own navigations still count
 * as redirects of that load. Every frame follows its own redirects, so they are
 * never pushed to the other frames: a site that sends mobile and desktop widths
 * to different URLs would otherwise make the frames reload each other forever.
 */
export const LOAD_SETTLE_MS = 1500;

export function isWithinSettleWindow(loadedAt: number, now: number, settleMs: number = LOAD_SETTLE_MS): boolean {
  return now - loadedAt < settleMs;
}

/** Backstop for page-driven navigations (late redirects, timers): N syncs per window. */
export const AUTO_NAV_LIMIT = 3;
export const AUTO_NAV_WINDOW_MS = 10_000;

/** Claims a slot for a page-driven sync. Pure: returns the updated timestamps. */
export function takeAutoNavSlot(
  history: readonly number[],
  now: number,
): { allowed: boolean; history: number[] } {
  const recent = history.filter((at) => now - at < AUTO_NAV_WINDOW_MS);
  if (recent.length >= AUTO_NAV_LIMIT) return { allowed: false, history: recent };
  return { allowed: true, history: [...recent, now] };
}

/**
 * True when navigating `from` → `to` only moves to a fragment, so the browser
 * keeps the document and no new load (or READY message) follows.
 */
export function isFragmentNavigation(from: string, to: string): boolean {
  const hashAt = to.indexOf('#');
  if (hashAt < 0) return false;
  return from.split('#', 1)[0] === to.slice(0, hashAt);
}
