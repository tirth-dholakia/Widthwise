import './style.css';

import { openAddDeviceDialog } from '../../src/ui/add-device-dialog';
import { createBreakpointBar, type BreakpointBar, type SweepState } from '../../src/ui/breakpoint-bar';
import { createDeviceCard, type DeviceCard, type DeviceCardHandlers } from '../../src/ui/device-card';
import { el } from '../../src/ui/dom';
import { createTopbar, type Topbar } from '../../src/ui/topbar';
import { captureDeviceFrame, captureFullCanvas, captureFullPage, downloadBlob, type ScreenshotOutputMode } from '../../src/ui/capture';
import { setToastsVisible, showToast, type ToastHandle } from '../../src/ui/toast';
import { clearSheetCache, loadSheetBreakpoints } from '../../src/ui/remote-sheets';
import { openPresetsDialog } from '../../src/ui/presets-dialog';
import { openShortcutsHelp } from '../../src/ui/help-dialog';
import { mayFetchSheet, sumBreakpoints, unionBreakpoints, type Breakpoint } from '../../src/utils/breakpoints';
import { buildPresetExport, mergePresetDevices } from '../../src/utils/presets';
import { formatTimestamp } from '../../src/utils/screenshot';
import { matchShortcut } from '../../src/utils/shortcuts';
import { sweepWidths, type OverflowRange, type SweepMeasurement } from '../../src/utils/sweep';
import { loadDevices, loadSettings, saveDevices, saveSettings } from '../../src/storage/devices';
import type { DevicePreset, LayoutMode, ViewerSettings } from '../../src/types/device';
import { DEFAULT_SETTINGS } from '../../src/types/device';
import type { ViewerMessageResponse } from '../../src/types/messages';
import { ENSURE_VIEWER_RULES } from '../../src/types/messages';
import { clampDeviceSize } from '../../src/utils/device';
import { clampZoom, computeFitZoom, rotateSize } from '../../src/utils/scaling';
import {
  isFrameSyncMessage,
  takeAutoNavSlot,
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
  type FrameCapturedMessage,
  type FrameMeasuredMessage,
  type FrameSettings,
} from '../../src/utils/sync';
import { normalizeUrl, parseUrlInput } from '../../src/utils/url';

/** Horizontal chrome per card: p-3 padding (24) + 1px border on each side. */
const CARD_CHROME_PX = 26;
/** p-4 padding around the scrolling canvas. */
const CANVAS_PADDING_PX = 32;
const CARD_GAP_PX = 16;
/** Card width at which its header controls (which do not scale) stop shrinking. */
const CARD_MIN_WIDTH_PX = 458;
const MEASURE_TIMEOUT_MS = 5000;
/** Scrolling through a long page to load its images takes a while. */
const CAPTURE_STEP_TIMEOUT_MS = 30_000;

const LAYOUT_CLASSES: Record<LayoutMode, string> = {
  row: 'flex flex-nowrap items-start gap-4',
  wrap: 'flex flex-wrap items-start gap-4',
};

type FrameReply = FrameMeasuredMessage | FrameCapturedMessage;

let devices: DevicePreset[] = [];
let settings: ViewerSettings = { ...DEFAULT_SETTINGS };
let currentUrl = '';
/** Timestamps of recent page-driven syncs (see takeAutoNavSlot). */
let autoNavHistory: number[] = [];
/** Latest scroll ratios on currentUrl; re-applied to frames that reload that page. */
let lastScrollRatios = { ratioX: 0, ratioY: 0 };
const cards = new Map<string, DeviceCard>();
/** Latest breakpoints per device; cleared when a device loads a new document. */
const breakpointResults = new Map<string, { breakpoints: Breakpoint[]; unreadable: number }>();
/** Saved widths of devices that a breakpoint jump resized for now. */
const widthsBeforeJump = new Map<string, number>();
let sweepState: SweepState = { kind: 'idle' };
let activeSweep: { deviceId: string; startWidth: number; controller: AbortController } | null = null;
let activePageCapture: { deviceId: string; controller: AbortController } | null = null;
/** Questions to frames that are still unanswered, by request id. */
const pendingReplies = new Map<number, (message: FrameReply) => void>();
let lastRequestId = 0;
let topbar: Topbar | null = null;
let breakpointBar: BreakpointBar | null = null;
let canvas: HTMLElement | null = null;
let emptyNote: HTMLElement | null = null;
/** True while a screenshot capture (device or canvas) is running. */
let capturing = false;
/** Modal-dialog guards so keyboard shortcuts don't fire behind (or stack) dialogs. */
let addDialogOpen = false;
let presetsDialogOpen = false;
let helpDialogOpen = false;

function persist(promise: Promise<void>): void {
  promise.catch((error: unknown) => console.warn('[Widthwise] failed to persist state:', error));
}

/** The device list as the user set it up: breakpoint jumps are temporary. */
function savedDevices(): DevicePreset[] {
  return devices.map((device) => ({ ...device, width: widthsBeforeJump.get(device.id) ?? device.width }));
}

/** Call after any change to the device list. */
function devicesChanged(): void {
  persist(saveDevices(savedDevices()));
  updateEmptyNote();
  renderBreakpointBar();
}

function applyTheme(): void {
  const dark = settings.theme === 'dark';
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.style.setProperty('color-scheme', settings.theme);
  topbar?.setTheme(settings.theme);
}

function applyLayout(): void {
  if (!canvas) return;
  canvas.className = `canvas-grid min-h-0 flex-1 overflow-auto bg-zinc-100 p-4 dark:bg-zinc-950 ${LAYOUT_CLASSES[settings.layout]}`;
}

function updateEmptyNote(): void {
  emptyNote?.classList.toggle('hidden', devices.length > 0);
}

function cardHandlers(device: DevicePreset): DeviceCardHandlers {
  const card = () => cards.get(device.id);
  return {
    onRename(name) {
      const trimmed = name.trim();
      if (trimmed) device.name = trimmed;
      card()?.update(device);
      devicesChanged();
    },
    onResize(width, height) {
      stopSweep(device.id);
      const nextWidth = clampDeviceSize(width);
      if (nextWidth !== device.width) widthsBeforeJump.delete(device.id);
      device.width = nextWidth;
      device.height = clampDeviceSize(height);
      card()?.update(device);
      devicesChanged();
    },
    onRotate() {
      stopSweep(device.id);
      const rotated = rotateSize(device);
      device.width = rotated.width;
      device.height = rotated.height;
      widthsBeforeJump.delete(device.id);
      card()?.update(device);
      devicesChanged();
    },
    onScreenshot() {
      const current = cards.get(device.id);
      if (current) void captureDevice(current, device, 'download');
    },
    onCopyScreenshot() {
      const current = cards.get(device.id);
      if (current) void captureDevice(current, device, 'clipboard');
    },
    onRevealOverflow(index) {
      card()?.postMessage({ type: FRAME_SHOW_OVERFLOW, index });
    },
    onRevealMobileIssue(index) {
      card()?.postMessage({ type: FRAME_SHOW_MOBILE, index });
    },
    onFullPageScreenshot(copyToClipboard) {
      const current = cards.get(device.id);
      if (current) void capturePage(current, device, copyToClipboard ? 'clipboard' : 'download');
    },
    onRemove() {
      clearSweep(device.id);
      card()?.el.remove();
      cards.delete(device.id);
      breakpointResults.delete(device.id);
      widthsBeforeJump.delete(device.id);
      devices = devices.filter((candidate) => candidate.id !== device.id);
      devicesChanged();
    },
  };
}

function addCard(device: DevicePreset): void {
  if (cards.has(device.id)) return;
  // Frames start without a URL; loadUrlIntoFrames() sets src after the
  // background confirms this tab's DNR session rule.
  const card = createDeviceCard(device, settings.zoom, cardHandlers(device));
  card.setFindOverflow(settings.findOverflow);
  card.setMobileChecks(settings.mobileChecks);
  cards.set(device.id, card);
  canvas?.append(card.el);
}

function renderCards(): void {
  for (const card of cards.values()) card.el.remove();
  cards.clear();
  for (const device of devices) addCard(device);
  updateEmptyNote();
}

function updateTitle(): void {
  document.title = currentUrl ? `${currentUrl} — Widthwise` : 'Widthwise';
}

/** Point the workspace at a page. A different page always starts at the top. */
function setCurrentUrl(url: string): void {
  if (url !== currentUrl) {
    clearSweep(); // its results describe the previous page
    lastScrollRatios = { ratioX: 0, ratioY: 0 };
  }
  currentUrl = url;
  topbar?.setUrlError('');
  topbar?.setUrl(url);
  updateTitle();
}

function loadUrlIntoFrames(): void {
  clearSheetCache();
  clearSweep();
  breakpointResults.clear();
  renderBreakpointBar();
  for (const card of cards.values()) card.loadUrl(currentUrl);
  updateTitle();
}

// ── Breakpoints ─────────────────────────────────────────────────────────────

function renderBreakpointBar(): void {
  if (!settings.showBreakpoints) return;
  const results = [...breakpointResults.values()];
  breakpointBar?.render({
    devices,
    breakpoints: results.length > 0 ? unionBreakpoints(results.map(({ breakpoints }) => breakpoints)) : null,
    hasPage: currentUrl !== '',
    unreadable: Math.max(0, ...results.map(({ unreadable }) => unreadable)),
    jumpedIds: new Set(widthsBeforeJump.keys()),
    sweep: sweepState,
  });
}

/** Show what the frame could read at once, then add stylesheets from other sites. */
async function showBreakpoints(deviceId: string, own: Breakpoint[], blockedSheets: string[]): Promise<void> {
  const pageUrl = cards.get(deviceId)?.getUrl() ?? '';
  const first = { breakpoints: own, unreadable: 0 };
  breakpointResults.set(deviceId, first);
  renderBreakpointBar();
  if (blockedSheets.length === 0) return;

  const remote = await Promise.all(
    blockedSheets.map((url) => (mayFetchSheet(url, pageUrl) ? loadSheetBreakpoints(url) : null)),
  );
  // A newer report, a new page or a removed device replaced this result meanwhile.
  if (breakpointResults.get(deviceId) !== first) return;
  const readable = remote.filter((list) => list !== null);
  breakpointResults.set(deviceId, {
    breakpoints: sumBreakpoints([own, ...readable]),
    unreadable: remote.length - readable.length,
  });
  renderBreakpointBar();
}

function setTemporaryWidth(deviceId: string, width: number): void {
  const entry = findCardEntry(deviceId);
  if (!entry) return;
  const saved = widthsBeforeJump.get(deviceId) ?? entry.device.width;
  entry.device.width = width;
  if (width === saved) widthsBeforeJump.delete(deviceId);
  else widthsBeforeJump.set(deviceId, saved);
  entry.card.update(entry.device);
  renderBreakpointBar();
}

function jumpToWidth(deviceId: string, width: number): void {
  stopSweep();
  setTemporaryWidth(deviceId, width);
  cards.get(deviceId)?.el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function resetWidth(deviceId: string): void {
  const saved = widthsBeforeJump.get(deviceId);
  if (saved !== undefined) jumpToWidth(deviceId, saved);
}

// ── Width sweep ─────────────────────────────────────────────────────────────

function setSweepState(state: SweepState): void {
  sweepState = state;
  renderBreakpointBar();
}

/** Ends the running sweep at once and puts the device back. Other devices' sweeps are left alone. */
function stopSweep(deviceId?: string): void {
  if (!activeSweep || (deviceId !== undefined && deviceId !== activeSweep.deviceId)) return;
  const { controller, deviceId: sweptId, startWidth } = activeSweep;
  activeSweep = null;
  controller.abort();
  setTemporaryWidth(sweptId, startWidth);
  // Resizing moved the page; return it to where the other devices are.
  if (settings.syncScroll) cards.get(sweptId)?.postMessage({ type: FRAME_APPLY_SCROLL, ...lastScrollRatios });
  setSweepState({ kind: 'idle' });
}

/** Also drops results: the page or device they describe is gone. */
function clearSweep(deviceId?: string): void {
  stopSweep(deviceId);
  if (sweepState.kind === 'done' && (deviceId === undefined || deviceId === sweepState.deviceId)) {
    setSweepState({ kind: 'idle' });
  }
}

/** Post a message to a device's frame and wait for the reply with the same request id. */
function askFrame<T extends FrameReply['type']>(
  deviceId: string,
  replyType: T,
  message: object,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<Extract<FrameReply, { type: T }>> {
  const requestId = ++lastRequestId;
  return new Promise<Extract<FrameReply, { type: T }>>((resolve, reject) => {
    signal.throwIfAborted();
    const timer = setTimeout(() => finish(() => reject(new Error('the page stopped responding'))), timeoutMs);
    const onAbort = (): void => finish(() => reject(signal.reason as Error));
    function finish(settle: () => void): void {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      pendingReplies.delete(requestId);
      settle();
    }
    signal.addEventListener('abort', onAbort);
    pendingReplies.set(requestId, (reply) => {
      if (reply.type === replyType && reply.deviceId === deviceId) {
        finish(() => resolve(reply as Extract<FrameReply, { type: T }>));
      }
    });
    cards.get(deviceId)?.postMessage({ ...message, requestId });
  });
}

function measureWidth(deviceId: string, width: number, signal: AbortSignal): Promise<SweepMeasurement> {
  setTemporaryWidth(deviceId, width);
  return askFrame(deviceId, FRAME_MEASURED, { type: FRAME_MEASURE, width }, MEASURE_TIMEOUT_MS, signal);
}

/** Breakpoints make a sweep more precise; right after opening the bar they need a moment. */
async function waitForBreakpoints(): Promise<number[]> {
  for (let i = 0; i < 10 && breakpointResults.size === 0; i++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return unionBreakpoints([...breakpointResults.values()].map(({ breakpoints }) => breakpoints)).map(({ width }) => width);
}

async function runSweep(deviceId: string): Promise<void> {
  const entry = findCardEntry(deviceId);
  if (!entry || !currentUrl) return;
  if (capturing) {
    showToast('Finish the current capture first', 4000);
    return;
  }
  if (entry.card.isLoading()) {
    showToast('Wait for the page to finish loading', 4000);
    return;
  }
  const controller = new AbortController();
  const { signal } = controller;
  activeSweep = { deviceId, startWidth: entry.device.width, controller };
  setSweepState({ kind: 'running', deviceId });
  entry.card.el.scrollIntoView({ block: 'nearest', inline: 'start' });
  try {
    const breakpoints = await waitForBreakpoints();
    const ranges = await sweepWidths({
      measure: (width) => measureWidth(deviceId, width, signal),
      breakpoints,
      signal,
    });
    stopSweep();
    setSweepState({ kind: 'done', deviceId, ranges });
  } catch (error) {
    if (signal.aborted) return; // stopped on purpose, already cleaned up
    stopSweep();
    showToast(`Sweep failed: ${errorMessage(error)}`, 6000);
  }
}

function toggleSweep(deviceId: string): void {
  if (activeSweep) stopSweep();
  else void runSweep(deviceId);
}

function onSweepShortcut(): void {
  if (!settings.showBreakpoints) toggleBreakpoints();
  toggleSweep(breakpointBar?.selectedDeviceId() ?? '');
}

/** Jump to the worst width of a range, with the overflow finder on to show the cause. */
function showOverflowRange(deviceId: string, range: OverflowRange): void {
  if (!settings.findOverflow) toggleFindOverflow();
  jumpToWidth(deviceId, range.worstWidth);
}

/** Ask the background worker to (re)register this tab's frame rules before any iframe navigates. */
async function confirmDnrRules(): Promise<boolean> {
  try {
    const response = (await browser.runtime.sendMessage({
      type: ENSURE_VIEWER_RULES,
      mobileUa: settings.mobileUa,
    })) as ViewerMessageResponse | undefined;
    if (!response?.ok) {
      console.warn('[Widthwise] viewer frame rules were not confirmed:', response?.error);
      return false;
    }
    return true;
  } catch (error) {
    console.warn('[Widthwise] could not reach the background worker:', error);
    return false;
  }
}

function findCardEntry(deviceId: string): { device: DevicePreset; card: DeviceCard } | null {
  const card = cards.get(deviceId);
  const device = devices.find((candidate) => candidate.id === deviceId);
  return card && device ? { device, card } : null;
}

function findCardBySource(source: MessageEventSource | null): { device: DevicePreset; card: DeviceCard } | null {
  for (const [id, card] of cards) {
    if (!card.hasSource(source)) continue;
    return findCardEntry(id);
  }
  return null;
}

/**
 * Cross-frame navigation: point every other frame at `url` and sync the URL
 * bar. The reporting frame is excluded so it is never reloaded.
 */
function syncNavigation(url: string, excludeDeviceId: string): void {
  setCurrentUrl(url);
  for (const [id, card] of cards) {
    if (id === excludeDeviceId) continue;
    card.followUrl(url);
  }
}

/** Sync a navigation the page made by itself, within the loop-protection budget. */
function syncAutoNavigation(url: string, excludeDeviceId: string): void {
  const slot = takeAutoNavSlot(autoNavHistory, performance.now());
  autoNavHistory = slot.history;
  if (slot.allowed) syncNavigation(url, excludeDeviceId);
}

/**
 * Once every frame followed the same redirect (example.com → www.example.com),
 * show that URL in the address bar. Nothing navigates.
 */
function adoptSettledUrl(): void {
  const all = [...cards.values()];
  const url = all[0]?.getUrl();
  if (!url || url === currentUrl) return;
  if (all.every((card) => !card.isLoading() && card.getUrl() === url)) setCurrentUrl(url);
}

const MOBILE_CHECK_MODES = { mobile: 'phone', tablet: 'tablet', desktop: 'off' } as const;

function frameSettings(device: DevicePreset): FrameSettings {
  return {
    syncScroll: settings.syncScroll,
    syncNav: settings.syncNav,
    findOverflow: settings.findOverflow,
    overlayScrollbars: (device.category ?? 'desktop') !== 'desktop',
    findBreakpoints: settings.showBreakpoints,
    mobileChecks: settings.mobileChecks ? MOBILE_CHECK_MODES[device.category ?? 'desktop'] : 'off',
  };
}

/**
 * Viewer side of the postMessage sync bridge. Every message must match a
 * known frame (event.source is one of OUR iframes' contentWindows) — pages in
 * other tabs cannot reach this window, and nested frames inside device frames
 * do not match any card and are ignored.
 */
function onFrameMessage(event: MessageEvent): void {
  const data: unknown = event.data;
  if (!isFrameSyncMessage(data)) return;
  switch (data.type) {
    case FRAME_READY: {
      const entry = findCardBySource(event.source);
      if (!entry) return;
      entry.card.postMessage({
        type: FRAME_INIT,
        deviceId: entry.device.id,
        ...frameSettings(entry.device),
      });
      const normalized = normalizeUrl(data.url);
      if (!normalized) return;
      // Loads WE started, and their redirects, are never pushed to the other
      // frames; each frame follows its own. Anything else is the page moving on
      // (form submit, script navigation, bfcache restore).
      breakpointResults.delete(entry.device.id);
      if (activeSweep?.deviceId === entry.device.id) showToast('Sweep stopped: the page reloaded itself', 5000);
      clearSweep(entry.device.id);
      if (activePageCapture?.deviceId === entry.device.id) {
        activePageCapture.controller.abort(new Error('the page reloaded itself'));
      }
      const viewerInitiated = entry.card.noteLoaded(normalized, performance.now());
      if (settings.syncNav) {
        if (viewerInitiated) adoptSettledUrl();
        else if (normalized !== currentUrl) syncAutoNavigation(normalized, entry.device.id);
      }
      // Align a frame that (re)loaded the group's page with its scroll position.
      // At the top there is nothing to restore, and #fragment targets must win.
      const { ratioX, ratioY } = lastScrollRatios;
      if (settings.syncScroll && (ratioX > 0 || ratioY > 0) && (viewerInitiated || normalized === currentUrl)) {
        entry.card.postMessage({ type: FRAME_APPLY_SCROLL, ratioX, ratioY });
      }
      return;
    }
    case FRAME_NAV: {
      if (!settings.syncNav) return;
      const entry = findCardEntry(data.deviceId);
      if (!entry || !entry.card.hasSource(event.source)) return;
      const normalized = normalizeUrl(data.url);
      if (!normalized) return;
      if (entry.card.noteNavigated(normalized, data.userInitiated, performance.now())) {
        adoptSettledUrl();
        return;
      }
      if (normalized === currentUrl) return;
      if (data.userInitiated) syncNavigation(normalized, entry.device.id);
      else syncAutoNavigation(normalized, entry.device.id);
      return;
    }
    case FRAME_OVERFLOW: {
      if (!settings.findOverflow) return;
      const entry = findCardEntry(data.deviceId);
      if (!entry || !entry.card.hasSource(event.source)) return;
      entry.card.setOverflowResult({ pagePx: data.pagePx, total: data.total, items: data.items });
      return;
    }
    case FRAME_MOBILE: {
      if (!settings.mobileChecks) return;
      const entry = findCardEntry(data.deviceId);
      if (!entry || !entry.card.hasSource(event.source)) return;
      entry.card.setMobileIssues(data.issues);
      return;
    }
    case FRAME_BREAKPOINTS: {
      if (!settings.showBreakpoints) return;
      const entry = findCardEntry(data.deviceId);
      if (!entry || !entry.card.hasSource(event.source)) return;
      void showBreakpoints(entry.device.id, data.breakpoints, data.blockedSheets);
      return;
    }
    case FRAME_MEASURED:
    case FRAME_CAPTURED: {
      if (findCardEntry(data.deviceId)?.card.hasSource(event.source)) pendingReplies.get(data.requestId)?.(data);
      return;
    }
    case FRAME_SCROLL: {
      // Sweeps and full-page captures move the page; that is not the user scrolling.
      if (!settings.syncScroll) return;
      if (activeSweep?.deviceId === data.deviceId || activePageCapture?.deviceId === data.deviceId) return;
      const entry = findCardEntry(data.deviceId);
      if (!entry || !entry.card.hasSource(event.source)) return;
      lastScrollRatios = { ratioX: data.ratioX, ratioY: data.ratioY };
      for (const [id, card] of cards) {
        if (id === entry.device.id) continue;
        card.postMessage({ type: FRAME_APPLY_SCROLL, ratioX: data.ratioX, ratioY: data.ratioY });
      }
      return;
    }
  }
}

async function loadFromInput(raw: string): Promise<void> {
  const parsed = parseUrlInput(raw);
  if (!parsed.ok) {
    topbar?.setUrlError(parsed.message);
    return;
  }
  setCurrentUrl(parsed.href);
  await confirmDnrRules();
  loadUrlIntoFrames();
}

function applyZoom(zoom: number): void {
  settings.zoom = clampZoom(zoom);
  for (const card of cards.values()) card.setZoom(settings.zoom);
}

function onZoomInput(zoomPercent: number): void {
  applyZoom(zoomPercent / 100);
  topbar?.setZoom(settings.zoom);
}

function onZoomFit(): void {
  if (!canvas || devices.length === 0) return;
  const zoom = computeFitZoom({
    availableWidth: canvas.clientWidth - CANVAS_PADDING_PX,
    deviceWidths: devices.map((device) => device.width),
    gap: CARD_GAP_PX,
    cardChrome: CARD_CHROME_PX,
    minCardWidth: CARD_MIN_WIDTH_PX,
  });
  applyZoom(zoom);
  topbar?.setZoom(settings.zoom);
  persist(saveSettings(settings));
}

function onZoomReset(): void {
  applyZoom(1);
  topbar?.setZoom(1);
  persist(saveSettings(settings));
}

function toggleTheme(): void {
  settings.theme = settings.theme === 'dark' ? 'light' : 'dark';
  applyTheme();
  persist(saveSettings(settings));
}

function changeLayout(layout: LayoutMode): void {
  settings.layout = layout;
  applyLayout();
  topbar?.setLayout(layout);
  persist(saveSettings(settings));
}

/** Live config push to all mounted frames — toggling never reloads them. */
function broadcastConfig(): void {
  for (const device of devices) {
    cards.get(device.id)?.postMessage({ type: FRAME_CONFIG, ...frameSettings(device) });
  }
}

function toggleSyncScroll(): void {
  settings.syncScroll = !settings.syncScroll;
  topbar?.setSyncScroll(settings.syncScroll);
  broadcastConfig();
  persist(saveSettings(settings));
}

function toggleSyncNav(): void {
  settings.syncNav = !settings.syncNav;
  topbar?.setSyncNav(settings.syncNav);
  broadcastConfig();
  persist(saveSettings(settings));
}

function toggleFindOverflow(): void {
  settings.findOverflow = !settings.findOverflow;
  topbar?.setFindOverflow(settings.findOverflow);
  for (const card of cards.values()) card.setFindOverflow(settings.findOverflow);
  broadcastConfig();
  persist(saveSettings(settings));
}

function applyBreakpointBar(): void {
  topbar?.setShowBreakpoints(settings.showBreakpoints);
  breakpointBar?.setVisible(settings.showBreakpoints);
  renderBreakpointBar();
}

function toggleMobileChecks(): void {
  settings.mobileChecks = !settings.mobileChecks;
  topbar?.setMobileChecks(settings.mobileChecks);
  for (const card of cards.values()) card.setMobileChecks(settings.mobileChecks);
  broadcastConfig();
  persist(saveSettings(settings));
  if (settings.mobileChecks && devices.every(({ category }) => (category ?? 'desktop') === 'desktop')) {
    showToast('Mobile checks only run on phones and tablets. Add one to see results.', 5000);
  }
}

function toggleBreakpoints(): void {
  if (settings.showBreakpoints) stopSweep();
  settings.showBreakpoints = !settings.showBreakpoints;
  breakpointResults.clear();
  applyBreakpointBar();
  broadcastConfig();
  persist(saveSettings(settings));
}

function toggleMobileUa(): void {
  settings.mobileUa = !settings.mobileUa;
  topbar?.setMobileUa(settings.mobileUa);
  persist(saveSettings(settings));
  // Update the session rule first (awaited inside confirmDnrRules), THEN
  // reload the frames so server-side mobile redirects/templates take effect.
  void confirmDnrRules().then(() => loadUrlIntoFrames());
}

// ── Screenshot capture ──────────────────────────────────────────────────────

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Disable every capture control while a capture is running. */
function updateCaptureUi(): void {
  topbar?.setCaptureBusy(capturing);
  for (const card of cards.values()) card.setCaptureBusy(capturing);
}

function isSweeping(): boolean {
  if (activeSweep) showToast('Finish or stop the sweep first', 4000);
  return activeSweep !== null;
}

async function captureDevice(card: DeviceCard, device: DevicePreset, mode: ScreenshotOutputMode): Promise<void> {
  if (capturing || !canvas || isSweeping()) return;
  capturing = true;
  updateCaptureUi();
  const toast: ToastHandle = showToast(mode === 'clipboard' ? 'Copying device PNG…' : 'Capturing device PNG…');
  try {
    const filename = await captureDeviceFrame({
      clipElement: card.getClipElement(),
      canvasEl: canvas,
      url: currentUrl,
      deviceName: device.name,
      width: device.width,
      height: device.height,
      mode,
      onSuspendFeedback: () => toast.setVisible(false),
      onResumeFeedback: () => toast.setVisible(true),
    });
    toast.close();
    if (mode === 'clipboard') showToast(`Copied ${device.name} PNG to clipboard`, 4000);
    else showToast(`Saved ${filename}`, 4000);
  } catch (error) {
    toast.close();
    showToast(`Capture failed: ${errorMessage(error)}`, 6000);
  } finally {
    capturing = false;
    updateCaptureUi();
  }
}

async function capturePage(card: DeviceCard, device: DevicePreset, mode: ScreenshotOutputMode): Promise<void> {
  if (capturing || !canvas || isSweeping()) return;
  if (!currentUrl || card.isLoading()) {
    showToast(currentUrl ? 'Wait for the page to finish loading' : 'Load a page first', 4000);
    return;
  }
  capturing = true;
  updateCaptureUi();
  const controller = new AbortController();
  const { signal } = controller;
  activePageCapture = { deviceId: device.id, controller };
  const toast: ToastHandle = showToast('Loading the whole page… Esc stops.');
  const ask = (step: 'start' | 'scroll', y: number, isFirst: boolean, isLast: boolean) =>
    askFrame(device.id, FRAME_CAPTURED, { type: FRAME_CAPTURE, step, y, isFirst, isLast }, CAPTURE_STEP_TIMEOUT_MS, signal);
  try {
    const { filename, cutOffAt } = await captureFullPage({
      openStage: () => card.openCaptureStage(),
      start: async (maxHeight) => (await ask('start', maxHeight, true, false)).y,
      scrollTo: async (y, isFirst, isLast) => (await ask('scroll', y, isFirst, isLast)).y,
      signal,
      url: currentUrl,
      deviceName: device.name,
      width: device.width,
      height: device.height,
      mode,
      onProgress: (message) => toast.setMessage(message),
      onSuspendFeedback: () => setToastsVisible(false),
      onResumeFeedback: () => setToastsVisible(true),
    });
    const done = mode === 'clipboard' ? `Copied full page of ${device.name} to clipboard` : `Saved ${filename}`;
    if (cutOffAt === null) showToast(done, 4000);
    else showToast(`${done}. The page is too long for one image, so it ends at ${cutOffAt}px.`, 8000);
  } catch (error) {
    showToast(`Capture stopped: ${errorMessage(error)}`, 6000);
  } finally {
    toast.close();
    card.postMessage({ type: FRAME_CAPTURE, step: 'end', requestId: ++lastRequestId, y: 0, isFirst: false, isLast: false });
    activePageCapture = null;
    capturing = false;
    updateCaptureUi();
  }
}

async function captureCanvas(mode: ScreenshotOutputMode): Promise<void> {
  if (capturing || !canvas || isSweeping()) return;
  capturing = true;
  updateCaptureUi();
  const toast: ToastHandle = showToast(mode === 'clipboard' ? 'Copying canvas PNG…' : 'Preparing canvas capture…');
  try {
    const filename = await captureFullCanvas({
      canvasEl: canvas,
      url: currentUrl,
      mode,
      onProgress: (message) => toast.setMessage(message),
      onWarning: (message) => showToast(message, 5000),
      onSuspendFeedback: () => toast.setVisible(false),
      onResumeFeedback: () => toast.setVisible(true),
    });
    toast.close();
    if (mode === 'clipboard') showToast('Copied canvas PNG to clipboard', 4000);
    else showToast(`Saved ${filename}`, 4000);
  } catch (error) {
    toast.close();
    showToast(`Capture failed: ${errorMessage(error)}`, 6000);
  } finally {
    capturing = false;
    updateCaptureUi();
  }
}

// ── Reload / presets / shortcuts ────────────────────────────────────────────

function reloadAll(): void {
  void confirmDnrRules().then(() => loadUrlIntoFrames());
}

function exportPresets(): void {
  const payload = buildPresetExport(savedDevices());
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  downloadBlob(blob, `widthwise-presets-${formatTimestamp(new Date())}.json`);
  showToast(`Exported ${devices.length} device preset(s)`, 4000);
}

function applyImport(imported: DevicePreset[], mode: 'merge' | 'replace'): void {
  if (mode === 'replace') {
    clearSweep();
    devices = imported.map((device) => ({ ...device }));
    breakpointResults.clear();
    widthsBeforeJump.clear();
    renderCards();
    devicesChanged();
    loadUrlIntoFrames();
    showToast(`Replaced devices — ${devices.length} preset(s) loaded`, 4000);
    return;
  }
  const result = mergePresetDevices(savedDevices(), imported);
  if (result.added === 0) {
    showToast('Nothing to merge — all presets already exist', 4000);
    return;
  }
  // mergePresetDevices only appends, so the new devices are the trailing entries.
  const added = result.devices.slice(result.devices.length - result.added);
  devices = [...devices, ...added];
  for (const device of added) {
    addCard(device);
    cards.get(device.id)?.loadUrl(currentUrl);
  }
  devicesChanged();
  showToast(
    result.skipped > 0
      ? `Merged ${result.added} new device(s), skipped ${result.skipped} duplicate(s)`
      : `Merged ${result.added} new device(s)`,
    4000,
  );
}

function openAddDevice(): void {
  if (addDialogOpen) return;
  addDialogOpen = true;
  openAddDeviceDialog(
    (device) => {
      devices.push(device);
      addCard(device);
      cards.get(device.id)?.loadUrl(currentUrl);
      devicesChanged();
    },
    () => {
      addDialogOpen = false;
    },
  );
}

function openPresets(): void {
  if (presetsDialogOpen) return;
  if (capturing) {
    showToast('Finish the current capture first', 4000);
    return;
  }
  presetsDialogOpen = true;
  openPresetsDialog({
    onExport: exportPresets,
    onImportMerge: (imported) => applyImport(imported, 'merge'),
    onImportReplace: (imported) => applyImport(imported, 'replace'),
    onDismiss: () => {
      presetsDialogOpen = false;
    },
  });
}

function showHelp(): void {
  if (helpDialogOpen) return;
  helpDialogOpen = true;
  openShortcutsHelp({
    onDismiss: () => {
      helpDialogOpen = false;
    },
  });
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && activePageCapture) {
    event.preventDefault();
    activePageCapture.controller.abort(new Error('cancelled'));
    return;
  }
  if (capturing || addDialogOpen || presetsDialogOpen || helpDialogOpen) return;
  const match = matchShortcut(event, document.activeElement);
  if (!match) return;
  event.preventDefault();
  switch (match.action) {
    case 'download-canvas':
      void captureCanvas('download');
      return;
    case 'copy-canvas':
      void captureCanvas('clipboard');
      return;
    case 'reload-all':
      reloadAll();
      return;
    case 'fit-zoom':
      onZoomFit();
      return;
    case 'reset-zoom':
      onZoomReset();
      return;
    case 'toggle-layout':
      changeLayout(settings.layout === 'row' ? 'wrap' : 'row');
      return;
    case 'toggle-theme':
      toggleTheme();
      return;
    case 'toggle-mobile-ua':
      toggleMobileUa();
      return;
    case 'toggle-sync-scroll':
      toggleSyncScroll();
      return;
    case 'toggle-sync-nav':
      toggleSyncNav();
      return;
    case 'toggle-mobile-checks':
      toggleMobileChecks();
      return;
    case 'toggle-overflow':
      toggleFindOverflow();
      return;
    case 'toggle-breakpoints':
      toggleBreakpoints();
      return;
    case 'sweep-widths':
      onSweepShortcut();
      return;
    case 'add-device':
      openAddDevice();
      return;
    case 'open-presets':
      openPresets();
      return;
    case 'show-help':
      showHelp();
      return;
    default:
      // Compile error here = a shortcut was added to the table but not wired up.
      match.action satisfies never;
  }
}

function buildShell(): void {
  const root = document.getElementById('app');
  if (!root) throw new Error('Missing #app root element');

  topbar = createTopbar({
    onLoadUrl: (raw) => void loadFromInput(raw),
    onReloadAll: reloadAll,
    onZoomInput,
    onZoomCommit: () => persist(saveSettings(settings)),
    onZoomReset,
    onZoomFit,
    onLayoutChange: changeLayout,
    onToggleSyncScroll: toggleSyncScroll,
    onToggleSyncNav: toggleSyncNav,
    onToggleMobileUa: toggleMobileUa,
    onToggleOverflow: toggleFindOverflow,
    onToggleMobileChecks: toggleMobileChecks,
    onToggleBreakpoints: toggleBreakpoints,
    onCaptureCanvas: (copyToClipboard) => void captureCanvas(copyToClipboard ? 'clipboard' : 'download'),
    onOpenPresets: openPresets,
    onShowHelp: showHelp,
    onAddDevice: openAddDevice,
    onToggleTheme: toggleTheme,
  });

  window.addEventListener('message', onFrameMessage);
  window.addEventListener('keydown', onKeydown);
  // The background drops this tab's rule when it leaves the viewer; a bfcache
  // restore does not re-run boot(), so ask for the rule again.
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) void confirmDnrRules();
  });

  breakpointBar = createBreakpointBar({
    onJump: jumpToWidth,
    onReset: resetWidth,
    onSweep: toggleSweep,
    onShowRange: showOverflowRange,
  });
  canvas = el('main', '');
  emptyNote = el(
    'p',
    'hidden self-start rounded-sm border border-dashed border-zinc-300 px-4 py-6 text-xs text-zinc-500 dark:border-zinc-700 dark:text-zinc-400',
    'No device viewports. Use Add Device to create one.',
  );
  applyLayout();
  canvas.append(emptyNote);

  const shell = el('div', 'flex h-dvh flex-col overflow-hidden');
  shell.append(topbar.el, breakpointBar.el, canvas);
  root.replaceChildren(shell);
}

async function boot(): Promise<void> {
  [devices, settings] = await Promise.all([loadDevices(), loadSettings()]);

  // Re-validate the ?url= hand-off (only http/https survives normalization).
  const requested = new URLSearchParams(location.search).get('url') ?? '';
  currentUrl = requested ? (normalizeUrl(requested) ?? '') : '';

  buildShell();
  applyTheme();
  topbar?.setZoom(settings.zoom);
  topbar?.setLayout(settings.layout);
  topbar?.setSyncScroll(settings.syncScroll);
  topbar?.setSyncNav(settings.syncNav);
  topbar?.setMobileUa(settings.mobileUa);
  topbar?.setMobileChecks(settings.mobileChecks);
  topbar?.setFindOverflow(settings.findOverflow);
  topbar?.setUrl(currentUrl);
  renderCards();
  applyBreakpointBar();

  // Confirm the session rule BEFORE any iframe navigates.
  await confirmDnrRules();
  loadUrlIntoFrames();

  if (!currentUrl) topbar?.focusUrlInput();
}

void boot();
