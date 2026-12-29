import { defineContentScript } from '#imports';
import { createBreakpointScanner } from '../src/frame/breakpoint-scanner';
import { createMobileChecker } from '../src/frame/mobile-checker';
import { createOverflowFinder, measureOverflow } from '../src/frame/overflow-finder';
import { createPageCapture } from '../src/frame/page-capture';
import {
  FRAME_APPLY_SCROLL,
  FRAME_BREAKPOINTS,
  FRAME_CAPTURE,
  FRAME_CAPTURED,
  FRAME_CONFIG,
  FRAME_INIT,
  FRAME_MEASURE,
  FRAME_MEASURED,
  FRAME_MOBILE,
  FRAME_NAV,
  FRAME_OVERFLOW,
  FRAME_READY,
  FRAME_SCROLL,
  FRAME_SHOW_MOBILE,
  FRAME_SHOW_OVERFLOW,
  fromScrollRatio,
  isEchoSuppressed,
  isViewerSyncMessage,
  nextSuppressUntil,
  toScrollRatio,
  type FrameCaptureMessage,
  type FrameSettings,
} from '../src/utils/sync';
import type { MobileCheckMode } from '../src/utils/mobile-checks';

/** Only http(s) link clicks are synced; javascript:, mailto:, tel:, data:, … are ignored. */
const NAV_ALLOWED_SCHEME_RE = /^https?:/i;
/** A resize reaches the frame asynchronously; stop waiting for it after this. */
const RESIZE_TIMEOUT_MS = 1000;
/** Gives the page's own resize handlers time to run before measuring. */
const RESIZE_SETTLE_MS = 30;

/**
 * Minimal Navigation API surface used as the PRIMARY SPA route detector.
 *
 * MV3 content scripts run in the ISOLATED world, so monkey-patching
 * history.pushState / replaceState cannot intercept calls made by a site's
 * MAIN-world JavaScript router. The browser-level Navigation API observes
 * every same-document navigation regardless of world. Typed locally with a
 * narrow structural interface — no `any`.
 */
interface NavigationLike {
  addEventListener(type: 'currententrychange', listener: () => void): void;
}

function getNavigationApi(): NavigationLike | null {
  const candidate: unknown = (window as { navigation?: unknown }).navigation;
  if (typeof candidate !== 'object' || candidate === null) return null;
  const withListener = candidate as { addEventListener?: unknown };
  if (typeof withListener.addEventListener !== 'function') return null;
  return candidate as NavigationLike;
}

/**
 * Cross-frame sync engine (synchronized scrolling + navigation) and host of
 * the overflow finder, breakpoint scanner and mobile checks.
 *
 * Injected into EVERY frame of every page, but exits immediately unless it is
 * in an <iframe> embedded directly by the Widthwise viewer page. All communication is window.postMessage with the
 * viewer (no background-worker round-trips, so 60fps scrolling stays cheap):
 *
 * frame → viewer: WIDTHWISE_READY, WIDTHWISE_SCROLL, WIDTHWISE_NAV,
 *                 WIDTHWISE_OVERFLOW, WIDTHWISE_BREAKPOINTS,
 *                 WIDTHWISE_MEASURED, WIDTHWISE_CAPTURED,
 *                 WIDTHWISE_MOBILE
 * viewer → frame: WIDTHWISE_INIT, WIDTHWISE_APPLY_SCROLL,
 *                 WIDTHWISE_CONFIG, WIDTHWISE_SHOW_OVERFLOW,
 *                 WIDTHWISE_MEASURE, WIDTHWISE_CAPTURE,
 *                 WIDTHWISE_SHOW_MOBILE
 *
 * Every incoming message is authenticated: it must come from the top window
 * (the viewer) AND from the extension's own origin.
 */
export default defineContentScript({
  matches: ['*://*/*'], // the viewer only previews http(s) pages
  allFrames: true,
  runAt: 'document_idle',
  main() {
    // Never run in normal top-level tabs, nor in frames nested inside a device frame.
    const topWindow = window.top;
    if (topWindow === null || window.self === topWindow || window.parent !== topWindow) return;

    // Embedded frames of ordinary websites: stay silent unless the viewer is the parent.
    const extensionOrigin = new URL(browser.runtime.getURL('')).origin;
    if (window.location.ancestorOrigins?.[0] !== extensionOrigin) return;

    const postToTop = (message: unknown): void => {
      topWindow.postMessage(message, extensionOrigin);
    };

    let deviceId: string | null = null;
    let syncScroll = false;
    let syncNav = false;
    let overlayScrollbars = false;
    let findOverflow = false;
    let mobileMode: MobileCheckMode = 'off';
    let suppressScrollUntil = 0;
    let listenersActive = false;
    let scrollFramePending = false;
    /** URL last reported via WIDTHWISE_NAV — dedupes repeated detector fires. */
    let lastReportedUrl = window.location.href;

    const overflowFinder = createOverflowFinder((result) => {
      if (deviceId !== null) postToTop({ type: FRAME_OVERFLOW, deviceId, ...result });
    });

    const breakpointScanner = createBreakpointScanner((result) => {
      if (deviceId !== null) postToTop({ type: FRAME_BREAKPOINTS, deviceId, ...result });
    });

    const mobileChecker = createMobileChecker((issues) => {
      if (deviceId !== null) postToTop({ type: FRAME_MOBILE, deviceId, issues });
    });

    function applySettings(settings: FrameSettings): void {
      syncScroll = settings.syncScroll;
      syncNav = settings.syncNav;
      overlayScrollbars = settings.overlayScrollbars;
      findOverflow = settings.findOverflow;
      if (settings.findOverflow) overflowFinder.enable(settings.overlayScrollbars);
      else overflowFinder.disable();
      if (settings.findBreakpoints) breakpointScanner.enable();
      else breakpointScanner.disable();
      mobileMode = settings.mobileChecks;
      mobileChecker.setMode(mobileMode);
    }

    /** Timers, not animation frames: those pause in frames scrolled out of view. */
    async function measureAt(width: number, requestId: number): Promise<void> {
      const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
      const deadline = performance.now() + RESIZE_TIMEOUT_MS;
      // Browser zoom can round the inner width by a pixel.
      while (Math.abs(window.innerWidth - width) > 1 && performance.now() < deadline) await wait(5);
      await wait(RESIZE_SETTLE_MS);
      if (deviceId === null) return;
      postToTop({ type: FRAME_MEASURED, deviceId, requestId, ...measureOverflow(overlayScrollbars) });
    }

    const pageCapture = createPageCapture();

    async function runCaptureStep({ step, requestId, y, isFirst, isLast }: FrameCaptureMessage): Promise<void> {
      if (step === 'end') {
        pageCapture.end();
        if (findOverflow) overflowFinder.enable(overlayScrollbars);
        mobileChecker.setMode(mobileMode);
        return;
      }
      // Outlines float over the page.
      overflowFinder.disable();
      mobileChecker.setMode('off');
      const result = step === 'start' ? await pageCapture.start(y) : await pageCapture.scrollTo(y, isFirst, isLast);
      if (deviceId !== null) postToTop({ type: FRAME_CAPTURED, deviceId, requestId, y: result });
    }

    function maxScrollX(): number {
      return Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
    }

    function maxScrollY(): number {
      return Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    }

    function reportReady(): void {
      postToTop({ type: FRAME_READY, url: window.location.href });
    }

    function reportScroll(): void {
      if (!syncScroll || deviceId === null) return;
      postToTop({
        type: FRAME_SCROLL,
        deviceId,
        ratioX: toScrollRatio(window.scrollX, maxScrollX()),
        ratioY: toScrollRatio(window.scrollY, maxScrollY()),
      });
    }

    function onScroll(): void {
      if (scrollFramePending) return;
      scrollFramePending = true;
      requestAnimationFrame(() => {
        scrollFramePending = false;
        // Programmatic echoes (from APPLY_SCROLL) are dropped here.
        if (isEchoSuppressed(suppressScrollUntil, performance.now())) return;
        reportScroll();
      });
    }

    /**
     * Single URL-change reporter: posts WIDTHWISE_NAV only when syncNav is
     * enabled and the URL actually moved since the last report. A recent user
     * gesture tells real navigation apart from the page redirecting itself.
     */
    function reportUrlIfChanged(): void {
      if (!syncNav || deviceId === null) return;
      const url = window.location.href;
      if (url === lastReportedUrl) return;
      lastReportedUrl = url;
      postToTop({
        type: FRAME_NAV,
        deviceId,
        url,
        userInitiated: navigator.userActivation?.isActive ?? true,
      });
    }

    /** Fallback detector: after any click, give SPA routers a tick to settle. */
    function schedulePostClickCheck(): void {
      setTimeout(() => {
        requestAnimationFrame(() => reportUrlIfChanged());
      }, 0);
    }

    /**
     * Runs in the bubble phase on window, after the page's own handlers, so
     * defaultPrevented tells whether the browser will really follow the link.
     * SPA routers prevent the default; their URL change is reported separately.
     */
    function onAnchorClick(event: MouseEvent): void {
      if (!syncNav || deviceId === null) return;
      if (event.defaultPrevented || event.button !== 0) return;
      // Ignore modified clicks (open in new tab / window / selection).
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      const anchor = target instanceof Element ? target.closest('a[href]') : null;
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.hasAttribute('download')) return;
      // _blank / _parent / _top navigations are handled by the browser itself.
      if ((anchor.getAttribute('target') ?? '_self') !== '_self') return;
      const href = anchor.href; // absolute, resolved against the document
      if (!NAV_ALLOWED_SCHEME_RE.test(href)) return; // javascript:, mailto:, tel:, data:, …
      // The intercepted click owns this URL: record it so the post-click /
      // currententrychange detectors do not re-report the same URL.
      lastReportedUrl = href;
      postToTop({ type: FRAME_NAV, deviceId, url: href, userInitiated: true });
    }

    function applyRemoteScroll(ratioX: number, ratioY: number): void {
      // Arm the echo guard BEFORE scrolling so the programmatic scroll never
      // broadcasts back and causes jitter or feedback loops.
      suppressScrollUntil = nextSuppressUntil(performance.now());
      window.scrollTo({
        left: fromScrollRatio(ratioX, maxScrollX()),
        top: fromScrollRatio(ratioY, maxScrollY()),
        behavior: 'instant',
      });
    }

    /** Idempotent: attach scroll/navigation listeners once INIT arrives. */
    function activate(): void {
      if (listenersActive) return;
      listenersActive = true;
      window.addEventListener('scroll', onScroll, { passive: true });
      const navigation = getNavigationApi();
      if (navigation) {
        // Primary SPA detector — observes MAIN-world router calls too.
        navigation.addEventListener('currententrychange', reportUrlIfChanged);
      } else {
        // Safe fallback when the Navigation API is unavailable.
        window.addEventListener('popstate', reportUrlIfChanged);
        window.addEventListener('hashchange', reportUrlIfChanged);
        document.addEventListener('click', schedulePostClickCheck, { capture: true });
      }
      window.addEventListener('click', onAnchorClick);
      // bfcache restores keep this document alive — re-introduce ourselves.
      window.addEventListener('pageshow', (event) => {
        if (event.persisted) reportReady();
      });
    }

    reportReady();

    window.addEventListener('message', (event) => {
      if (event.origin !== extensionOrigin) return;
      if (event.source !== topWindow) return;
      const data: unknown = event.data;
      if (!isViewerSyncMessage(data)) return;
      switch (data.type) {
        case FRAME_INIT:
          deviceId = data.deviceId;
          applySettings(data);
          activate();
          return;
        case FRAME_CONFIG:
          applySettings(data);
          return;
        case FRAME_APPLY_SCROLL:
          applyRemoteScroll(data.ratioX, data.ratioY);
          return;
        case FRAME_SHOW_OVERFLOW:
          overflowFinder.reveal(data.index);
          return;
        case FRAME_SHOW_MOBILE:
          mobileChecker.reveal(data.index);
          return;
        case FRAME_MEASURE:
          void measureAt(data.width, data.requestId);
          return;
        case FRAME_CAPTURE:
          void runCaptureStep(data);
          return;
      }
    });
  },
});
