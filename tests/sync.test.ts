import { describe, expect, it } from 'vitest';
import {
  AUTO_NAV_LIMIT,
  AUTO_NAV_WINDOW_MS,
  fromScrollRatio,
  isEchoSuppressed,
  isFragmentNavigation,
  isFrameSyncMessage,
  isViewerSyncMessage,
  isWithinSettleWindow,
  LOAD_SETTLE_MS,
  nextSuppressUntil,
  takeAutoNavSlot,
  toScrollRatio,
} from '../src/utils/sync';

describe('toScrollRatio', () => {
  it('normalizes offsets into [0, 1]', () => {
    expect(toScrollRatio(100, 400)).toBe(0.25);
    expect(toScrollRatio(0, 400)).toBe(0);
    expect(toScrollRatio(400, 400)).toBe(1);
    expect(toScrollRatio(500, 400)).toBe(1);
    expect(toScrollRatio(-10, 400)).toBe(0);
  });

  it('returns 0 when the page is not scrollable', () => {
    expect(toScrollRatio(0, 0)).toBe(0);
    expect(toScrollRatio(100, 0)).toBe(0);
    expect(toScrollRatio(100, -5)).toBe(0);
  });

  it('returns 0 for non-finite input', () => {
    expect(toScrollRatio(Number.NaN, 400)).toBe(0);
    expect(toScrollRatio(100, Number.NaN)).toBe(0);
    expect(toScrollRatio(Number.POSITIVE_INFINITY, 400)).toBe(0);
    expect(toScrollRatio(100, Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('fromScrollRatio', () => {
  it('maps ratios back to pixel targets', () => {
    expect(fromScrollRatio(0.25, 400)).toBe(100);
    expect(fromScrollRatio(1, 400)).toBe(400);
    expect(fromScrollRatio(0, 400)).toBe(0);
  });

  it('clamps out-of-range ratios', () => {
    expect(fromScrollRatio(2, 400)).toBe(400);
    expect(fromScrollRatio(-1, 400)).toBe(0);
  });

  it('returns 0 for zero-scrollable or non-finite input', () => {
    expect(fromScrollRatio(0.5, 0)).toBe(0);
    expect(fromScrollRatio(Number.NaN, 400)).toBe(0);
    expect(fromScrollRatio(0.5, Number.NaN)).toBe(0);
  });

  it('rounds to whole pixels', () => {
    expect(fromScrollRatio(0.5, 401)).toBe(201); // 200.5 → 201
  });
});

describe('echo suppression', () => {
  it('arms a suppression window', () => {
    expect(nextSuppressUntil(1000)).toBe(1000 + 100);
    expect(nextSuppressUntil(1000, 250)).toBe(1250);
  });

  it('suppresses only inside the window', () => {
    const until = nextSuppressUntil(1000);
    expect(isEchoSuppressed(until, 1050)).toBe(true);
    expect(isEchoSuppressed(until, 1100)).toBe(false);
    expect(isEchoSuppressed(until, 1150)).toBe(false);
  });
});

describe('navigation sync', () => {
  it('treats navigations shortly after a viewer load as its redirects', () => {
    expect(isWithinSettleWindow(1000, 1000 + LOAD_SETTLE_MS - 1)).toBe(true);
    expect(isWithinSettleWindow(1000, 1000 + LOAD_SETTLE_MS)).toBe(false);
    expect(isWithinSettleWindow(Number.NEGATIVE_INFINITY, 0)).toBe(false);
  });

  it('limits page-driven syncs per window, then recovers', () => {
    let history: number[] = [];
    for (let i = 0; i < AUTO_NAV_LIMIT; i++) {
      const slot = takeAutoNavSlot(history, 1000 + i);
      expect(slot.allowed).toBe(true);
      history = slot.history;
    }
    expect(takeAutoNavSlot(history, 2000).allowed).toBe(false);
    expect(takeAutoNavSlot(history, 1000 + AUTO_NAV_WINDOW_MS).allowed).toBe(true);
  });

  it('detects fragment-only navigations', () => {
    expect(isFragmentNavigation('https://a/x', 'https://a/x#top')).toBe(true);
    expect(isFragmentNavigation('https://a/x#a', 'https://a/x#a')).toBe(true);
    expect(isFragmentNavigation('https://a/x#a', 'https://a/x')).toBe(false);
    expect(isFragmentNavigation('https://a/x', 'https://a/y#top')).toBe(false);
    expect(isFragmentNavigation('', 'https://a/x#top')).toBe(false);
  });
});

describe('isFrameSyncMessage', () => {
  it('accepts well-formed frame messages', () => {
    expect(isFrameSyncMessage({ type: 'WIDTHWISE_READY', url: 'https://a/' })).toBe(true);
    expect(
      isFrameSyncMessage({ type: 'WIDTHWISE_SCROLL', deviceId: 'd1', ratioX: 0.5, ratioY: 0.25 }),
    ).toBe(true);
    expect(
      isFrameSyncMessage({ type: 'WIDTHWISE_NAV', deviceId: 'd1', url: 'https://a/', userInitiated: true }),
    ).toBe(true);
  });

  it('validates breakpoint reports', () => {
    const message = { type: 'WIDTHWISE_BREAKPOINTS', deviceId: 'd1', breakpoints: [], blockedSheets: [] };
    expect(isFrameSyncMessage(message)).toBe(true);
    expect(isFrameSyncMessage({ ...message, blockedSheets: undefined })).toBe(false);
  });

  it('validates sweep measurements', () => {
    const message = { type: 'WIDTHWISE_MEASURED', deviceId: 'd1', requestId: 1, pagePx: 0, cause: '' };
    expect(isFrameSyncMessage(message)).toBe(true);
    expect(isFrameSyncMessage({ ...message, cause: 'x'.repeat(61) })).toBe(false);
    expect(isFrameSyncMessage({ ...message, requestId: '1' })).toBe(false);
    expect(isViewerSyncMessage({ type: 'WIDTHWISE_MEASURE', requestId: 1, width: 320 })).toBe(true);
    expect(isViewerSyncMessage({ type: 'WIDTHWISE_MEASURE', requestId: 1 })).toBe(false);
  });

  it('validates full-page capture messages', () => {
    const captured = { type: 'WIDTHWISE_CAPTURED', deviceId: 'd1', requestId: 1, y: 0 };
    expect(isFrameSyncMessage(captured)).toBe(true);
    expect(isFrameSyncMessage({ ...captured, y: -1 })).toBe(false);
    const step = { type: 'WIDTHWISE_CAPTURE', requestId: 1, step: 'scroll', y: 0, isFirst: true, isLast: false };
    expect(isViewerSyncMessage(step)).toBe(true);
    expect(isViewerSyncMessage({ ...step, step: 'other' })).toBe(false);
  });

  it('validates mobile check messages', () => {
    const issue = { kind: 'tap-target', total: 1, items: [{ label: 'a', detail: '20×18px' }] };
    const message = { type: 'WIDTHWISE_MOBILE', deviceId: 'd1', issues: [issue] };
    expect(isFrameSyncMessage(message)).toBe(true);
    expect(isFrameSyncMessage({ ...message, issues: [{ ...issue, kind: 'toString' }] })).toBe(false);
    expect(isFrameSyncMessage({ ...message, issues: [{ ...issue, items: [{ label: 'x'.repeat(61), detail: '' }] }] })).toBe(false);
    expect(isFrameSyncMessage({ ...message, issues: 'none' })).toBe(false);
    expect(isViewerSyncMessage({ type: 'WIDTHWISE_SHOW_MOBILE', index: 0 })).toBe(true);
    const config = { type: 'WIDTHWISE_CONFIG', syncScroll: true, syncNav: true, findOverflow: false, overlayScrollbars: true, findBreakpoints: false };
    expect(isViewerSyncMessage({ ...config, mobileChecks: 'desktop' })).toBe(false);
  });

  it('validates overflow results', () => {
    const message = { type: 'WIDTHWISE_OVERFLOW', deviceId: 'd1', pagePx: 9, total: 1, items: [{ label: 'a', px: 9 }] };
    expect(isFrameSyncMessage(message)).toBe(true);
    expect(isFrameSyncMessage({ ...message, items: 'nope' })).toBe(false);
  });

  it('rejects malformed payloads', () => {
    expect(isFrameSyncMessage(null)).toBe(false);
    expect(isFrameSyncMessage('nope')).toBe(false);
    expect(isFrameSyncMessage({ type: 'WIDTHWISE_READY' })).toBe(false);
    expect(isFrameSyncMessage({ type: 'WIDTHWISE_SCROLL', deviceId: 'd1', ratioX: 0.5 })).toBe(false);
    expect(isFrameSyncMessage({ type: 'WIDTHWISE_NAV', url: 'https://a/', userInitiated: true })).toBe(false);
    expect(isFrameSyncMessage({ type: 'WIDTHWISE_NAV', deviceId: 'd1', url: 'https://a/' })).toBe(false);
    expect(isFrameSyncMessage({ type: 'WIDTHWISE_INIT', deviceId: 'd1' })).toBe(false); // viewer → frame
    expect(isFrameSyncMessage({ type: 'SOMETHING_ELSE' })).toBe(false);
  });
});

describe('isViewerSyncMessage', () => {
  it('accepts well-formed viewer messages', () => {
    expect(
      isViewerSyncMessage({ type: 'WIDTHWISE_INIT', deviceId: 'd1', syncScroll: true, syncNav: false, findOverflow: false, overlayScrollbars: true, findBreakpoints: false, mobileChecks: 'phone' }),
    ).toBe(true);
    expect(isViewerSyncMessage({ type: 'WIDTHWISE_APPLY_SCROLL', ratioX: 0.5, ratioY: 0.5 })).toBe(true);
    expect(
      isViewerSyncMessage({ type: 'WIDTHWISE_CONFIG', syncScroll: true, syncNav: true, findOverflow: false, overlayScrollbars: true, findBreakpoints: false, mobileChecks: 'phone' }),
    ).toBe(true);
    expect(isViewerSyncMessage({ type: 'WIDTHWISE_SHOW_OVERFLOW', index: 0 })).toBe(true);
  });

  it('rejects malformed payloads', () => {
    expect(isViewerSyncMessage(null)).toBe(false);
    expect(isViewerSyncMessage({ type: 'WIDTHWISE_INIT', deviceId: 'd1', syncScroll: true })).toBe(false);
    expect(isViewerSyncMessage({ type: 'WIDTHWISE_APPLY_SCROLL', ratioX: 0.5 })).toBe(false);
    expect(
      isViewerSyncMessage({ type: 'WIDTHWISE_CONFIG', syncScroll: 'yes', syncNav: true, findOverflow: false, overlayScrollbars: true, findBreakpoints: false, mobileChecks: 'phone' }),
    ).toBe(false);
    expect(isViewerSyncMessage({ type: 'WIDTHWISE_CONFIG', syncScroll: true, syncNav: true })).toBe(false);
    expect(isViewerSyncMessage({ type: 'WIDTHWISE_SHOW_OVERFLOW', index: 'x' })).toBe(false);
    expect(isViewerSyncMessage({ type: 'WIDTHWISE_READY', url: 'https://a/' })).toBe(false); // frame → viewer
    expect(isViewerSyncMessage({ type: 'SOMETHING_ELSE' })).toBe(false);
  });
});
