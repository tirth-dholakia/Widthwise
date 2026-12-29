import { describe, expect, it } from 'vitest';
import {
  createNavDedupeState,
  fromScrollRatio,
  isEchoSuppressed,
  isFrameSyncMessage,
  isViewerSyncMessage,
  NAV_DEDUPE_COOLDOWN_MS,
  nextSuppressUntil,
  rememberNavigation,
  shouldSyncNavigation,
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

describe('navigation dedupe', () => {
  const state = { lastUrl: 'https://a.example/', lastAt: 1000 };

  it('rejects the same URL (READY storms after synced navigations)', () => {
    expect(shouldSyncNavigation('https://a.example/', state, 5000)).toBe(false);
  });

  it('rejects navigations inside the cooldown window', () => {
    expect(shouldSyncNavigation('https://b.example/', state, 1000 + NAV_DEDUPE_COOLDOWN_MS - 1)).toBe(false);
  });

  it('accepts a new URL after the cooldown', () => {
    expect(shouldSyncNavigation('https://b.example/', state, 1000 + NAV_DEDUPE_COOLDOWN_MS)).toBe(true);
  });

  it('rejects empty URLs', () => {
    expect(shouldSyncNavigation('', state, 5000)).toBe(false);
  });

  it('accepts the first navigation of a fresh state', () => {
    expect(shouldSyncNavigation('https://x.example/', createNavDedupeState(), Date.now())).toBe(true);
  });

  it('supports a custom cooldown', () => {
    expect(shouldSyncNavigation('https://b.example/', state, 1200, 100)).toBe(true);
  });

  it('rememberNavigation updates state immutably', () => {
    const before = createNavDedupeState('https://old/');
    const after = rememberNavigation('https://new/', 42);
    expect(after).toEqual({ lastUrl: 'https://new/', lastAt: 42 });
    expect(before).toEqual({ lastUrl: 'https://old/', lastAt: 0 });
  });
});

describe('isFrameSyncMessage', () => {
  it('accepts well-formed frame messages', () => {
    expect(isFrameSyncMessage({ type: 'RESPOREVIEW_READY', url: 'https://a/' })).toBe(true);
    expect(
      isFrameSyncMessage({ type: 'RESPOREVIEW_SCROLL', deviceId: 'd1', ratioX: 0.5, ratioY: 0.25 }),
    ).toBe(true);
    expect(isFrameSyncMessage({ type: 'RESPOREVIEW_NAV', deviceId: 'd1', url: 'https://a/' })).toBe(true);
  });

  it('rejects malformed payloads', () => {
    expect(isFrameSyncMessage(null)).toBe(false);
    expect(isFrameSyncMessage('nope')).toBe(false);
    expect(isFrameSyncMessage({ type: 'RESPOREVIEW_READY' })).toBe(false);
    expect(isFrameSyncMessage({ type: 'RESPOREVIEW_SCROLL', deviceId: 'd1', ratioX: 0.5 })).toBe(false);
    expect(isFrameSyncMessage({ type: 'RESPOREVIEW_NAV', url: 'https://a/' })).toBe(false);
    expect(isFrameSyncMessage({ type: 'RESPOREVIEW_INIT', deviceId: 'd1' })).toBe(false); // viewer → frame
    expect(isFrameSyncMessage({ type: 'SOMETHING_ELSE' })).toBe(false);
  });
});

describe('isViewerSyncMessage', () => {
  it('accepts well-formed viewer messages', () => {
    expect(
      isViewerSyncMessage({ type: 'RESPOREVIEW_INIT', deviceId: 'd1', syncScroll: true, syncNav: false }),
    ).toBe(true);
    expect(isViewerSyncMessage({ type: 'RESPOREVIEW_APPLY_SCROLL', ratioX: 0.5, ratioY: 0.5 })).toBe(true);
    expect(isViewerSyncMessage({ type: 'RESPOREVIEW_CONFIG', syncScroll: true, syncNav: true })).toBe(true);
  });

  it('rejects malformed payloads', () => {
    expect(isViewerSyncMessage(null)).toBe(false);
    expect(isViewerSyncMessage({ type: 'RESPOREVIEW_INIT', deviceId: 'd1', syncScroll: true })).toBe(false);
    expect(isViewerSyncMessage({ type: 'RESPOREVIEW_APPLY_SCROLL', ratioX: 0.5 })).toBe(false);
    expect(isViewerSyncMessage({ type: 'RESPOREVIEW_CONFIG', syncScroll: 'yes', syncNav: true })).toBe(false);
    expect(isViewerSyncMessage({ type: 'RESPOREVIEW_READY', url: 'https://a/' })).toBe(false); // frame → viewer
    expect(isViewerSyncMessage({ type: 'SOMETHING_ELSE' })).toBe(false);
  });
});
