import './style.css';

import { openAddDeviceDialog } from '../../src/ui/add-device-dialog';
import { createDeviceCard, type DeviceCard, type DeviceCardHandlers } from '../../src/ui/device-card';
import { el } from '../../src/ui/dom';
import { createTopbar, type Topbar } from '../../src/ui/topbar';
import { captureDeviceFrame, captureFullCanvas, downloadBlob, type ScreenshotOutputMode } from '../../src/ui/capture';
import { showToast, type ToastHandle } from '../../src/ui/toast';
import { openPresetsDialog } from '../../src/ui/presets-dialog';
import { openShortcutsHelp } from '../../src/ui/help-dialog';
import { buildPresetExport, mergePresetDevices } from '../../src/utils/presets';
import { formatTimestamp } from '../../src/utils/screenshot';
import { matchShortcut } from '../../src/utils/shortcuts';
import { loadDevices, loadSettings, saveDevices, saveSettings } from '../../src/storage/devices';
import type { DevicePreset, LayoutMode, ViewerSettings } from '../../src/types/device';
import { DEFAULT_SETTINGS } from '../../src/types/device';
import type { ViewerMessageResponse } from '../../src/types/messages';
import { ENSURE_VIEWER_RULES } from '../../src/types/messages';
import { clampDeviceSize } from '../../src/utils/device';
import { clampZoom, computeFitZoom, rotateSize } from '../../src/utils/scaling';
import {
  createNavDedupeState,
  isFrameSyncMessage,
  rememberNavigation,
  shouldSyncNavigation,
  FRAME_APPLY_SCROLL,
  FRAME_CONFIG,
  FRAME_INIT,
  FRAME_NAV,
  FRAME_READY,
  FRAME_SCROLL,
  type NavDedupeState,
} from '../../src/utils/sync';
import { normalizeUrl, parseUrlInput } from '../../src/utils/url';

/** Horizontal chrome per card: p-3 padding (24) + 1px border on each side. */
const CARD_CHROME_PX = 26;
/** p-4 padding around the scrolling canvas. */
const CANVAS_PADDING_PX = 32;
const CARD_GAP_PX = 16;

const LAYOUT_CLASSES: Record<LayoutMode, string> = {
  row: 'flex flex-nowrap items-start gap-4',
  wrap: 'flex flex-wrap items-start gap-4',
};

let devices: DevicePreset[] = [];
let settings: ViewerSettings = { ...DEFAULT_SETTINGS };
let currentUrl = '';
/** Dedupe/cooldown guard for frame-reported navigations. */
let navState: NavDedupeState = createNavDedupeState();
/** Latest frame-reported scroll ratios; re-applied to freshly loaded frames. */
let lastScrollRatios = { ratioX: 0, ratioY: 0 };
const cards = new Map<string, DeviceCard>();
let topbar: Topbar | null = null;
let canvas: HTMLElement | null = null;
let emptyNote: HTMLElement | null = null;
/** True while a screenshot capture (device or canvas) is running. */
let capturing = false;
/** Modal-dialog guards so keyboard shortcuts don't fire behind (or stack) dialogs. */
let presetsDialogOpen = false;
let helpDialogOpen = false;

function persist(promise: Promise<void>): void {
  promise.catch((error: unknown) => console.warn('[Resporeview] failed to persist state:', error));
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
      persist(saveDevices(devices));
    },
    onResize(width, height) {
      device.width = clampDeviceSize(width);
      device.height = clampDeviceSize(height);
      card()?.update(device);
      persist(saveDevices(devices));
    },
    onRotate() {
      const rotated = rotateSize(device);
      device.width = rotated.width;
      device.height = rotated.height;
      card()?.update(device);
      persist(saveDevices(devices));
    },
    onScreenshot() {
      const current = cards.get(device.id);
      if (current) void captureDevice(current, device, 'download');
    },
    onCopyScreenshot() {
      const current = cards.get(device.id);
      if (current) void captureDevice(current, device, 'clipboard');
    },
    onRemove() {
      card()?.el.remove();
      cards.delete(device.id);
      devices = devices.filter((candidate) => candidate.id !== device.id);
      persist(saveDevices(devices));
      updateEmptyNote();
    },
  };
}

function addCard(device: DevicePreset): void {
  if (cards.has(device.id)) return;
  // Frames start without a URL; loadUrlIntoFrames() sets src after the
  // background confirms this tab's DNR session rule.
  const card = createDeviceCard(device, settings.zoom, cardHandlers(device));
  cards.set(device.id, card);
  canvas?.append(card.el);
}

function renderCards(): void {
  for (const card of cards.values()) card.el.remove();
  cards.clear();
  for (const device of devices) addCard(device);
  updateEmptyNote();
}

function loadUrlIntoFrames(): void {
  for (const card of cards.values()) card.setUrl(currentUrl);
  document.title = currentUrl ? `${currentUrl} — Resporeview` : 'Resporeview';
}

/** Ask the background worker to (re)register this tab's frame rules before any iframe navigates. */
async function confirmDnrRules(): Promise<boolean> {
  try {
    const response = (await browser.runtime.sendMessage({
      type: ENSURE_VIEWER_RULES,
      mobileUa: settings.mobileUa,
    })) as ViewerMessageResponse | undefined;
    if (!response?.ok) {
      console.warn('[Resporeview] viewer frame rules were not confirmed:', response?.error);
      return false;
    }
    return true;
  } catch (error) {
    console.warn('[Resporeview] could not reach the background worker:', error);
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
function syncNavigation(url: string, excludeDeviceId: string | null): void {
  currentUrl = url;
  navState = rememberNavigation(url, Date.now());
  topbar?.setUrlError('');
  topbar?.setUrl(url);
  for (const [id, card] of cards) {
    if (id === excludeDeviceId) continue;
    card.setUrl(url);
  }
  document.title = `${url} — Resporeview`;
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
        syncScroll: settings.syncScroll,
        syncNav: settings.syncNav,
      });
      // Align freshly loaded frames with the group's current scroll position.
      if (settings.syncScroll) {
        entry.card.postMessage({
          type: FRAME_APPLY_SCROLL,
          ratioX: lastScrollRatios.ratioX,
          ratioY: lastScrollRatios.ratioY,
        });
      }
      // Redirect handling: the reporting frame landed somewhere else — sync
      // the group. Frames WE navigated report the same URL, which the
      // equality check (plus the NAV cooldown) keeps from re-triggering.
      if (settings.syncNav) {
        const normalized = normalizeUrl(data.url);
        if (normalized && normalized !== currentUrl) syncNavigation(normalized, entry.device.id);
      }
      return;
    }
    case FRAME_NAV: {
      if (!settings.syncNav) return;
      const entry = findCardEntry(data.deviceId);
      if (!entry || !entry.card.hasSource(event.source)) return;
      const normalized = normalizeUrl(data.url);
      if (!normalized || normalized === currentUrl) return;
      if (!shouldSyncNavigation(normalized, navState, Date.now())) return;
      syncNavigation(normalized, entry.device.id);
      return;
    }
    case FRAME_SCROLL: {
      lastScrollRatios = { ratioX: data.ratioX, ratioY: data.ratioY };
      if (!settings.syncScroll) return;
      const entry = findCardEntry(data.deviceId);
      if (!entry || !entry.card.hasSource(event.source)) return;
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
  topbar?.setUrlError('');
  topbar?.setUrl(parsed.href);
  currentUrl = parsed.href;
  navState = rememberNavigation(currentUrl, Date.now());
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
  });
  applyZoom(zoom);
  topbar?.setZoom(settings.zoom);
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
function broadcastSyncConfig(): void {
  const message = {
    type: FRAME_CONFIG,
    syncScroll: settings.syncScroll,
    syncNav: settings.syncNav,
  };
  for (const card of cards.values()) card.postMessage(message);
}

function toggleSyncScroll(): void {
  settings.syncScroll = !settings.syncScroll;
  topbar?.setSyncScroll(settings.syncScroll);
  broadcastSyncConfig();
  persist(saveSettings(settings));
}

function toggleSyncNav(): void {
  settings.syncNav = !settings.syncNav;
  topbar?.setSyncNav(settings.syncNav);
  broadcastSyncConfig();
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

async function captureDevice(card: DeviceCard, device: DevicePreset, mode: ScreenshotOutputMode): Promise<void> {
  if (capturing) return;
  capturing = true;
  updateCaptureUi();
  const toast: ToastHandle = showToast(mode === 'clipboard' ? 'Copying device PNG…' : 'Capturing device PNG…');
  try {
    const filename = await captureDeviceFrame({
      clipElement: card.getClipElement(),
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

async function captureCanvas(mode: ScreenshotOutputMode): Promise<void> {
  if (capturing || !canvas) return;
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
  void confirmDnrRules().then(() => {
    navState = rememberNavigation(currentUrl, Date.now());
    loadUrlIntoFrames();
  });
}

function exportPresets(): void {
  const payload = buildPresetExport(devices);
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  downloadBlob(blob, `resporeview-presets-${formatTimestamp(new Date())}.json`);
  showToast(`Exported ${devices.length} device preset(s)`, 4000);
}

function applyImport(imported: DevicePreset[], mode: 'merge' | 'replace'): void {
  if (mode === 'replace') {
    devices = imported.map((device) => ({ ...device }));
    persist(saveDevices(devices));
    renderCards();
    loadUrlIntoFrames();
    showToast(`Replaced devices — ${devices.length} preset(s) loaded`, 4000);
    return;
  }
  const result = mergePresetDevices(devices, imported);
  if (result.added === 0) {
    showToast('Nothing to merge — all presets already exist', 4000);
    return;
  }
  devices = result.devices;
  persist(saveDevices(devices));
  // mergePresetDevices only appends, so the new devices are the trailing entries.
  const added = result.devices.slice(result.devices.length - result.added);
  for (const device of added) {
    addCard(device);
    cards.get(device.id)?.setUrl(currentUrl);
  }
  updateEmptyNote();
  showToast(
    result.skipped > 0
      ? `Merged ${result.added} new device(s), skipped ${result.skipped} duplicate(s)`
      : `Merged ${result.added} new device(s)`,
    4000,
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
  if (capturing || presetsDialogOpen || helpDialogOpen) return;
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
    case 'toggle-layout':
      changeLayout(settings.layout === 'row' ? 'wrap' : 'row');
      return;
    case 'toggle-theme':
      toggleTheme();
      return;
    case 'toggle-mobile-ua':
      toggleMobileUa();
      return;
    case 'open-presets':
      openPresets();
      return;
    case 'show-help':
      showHelp();
      return;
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
    onZoomReset: () => {
      applyZoom(1);
      topbar?.setZoom(1);
      persist(saveSettings(settings));
    },
    onZoomFit,
    onLayoutChange: changeLayout,
    onToggleSyncScroll: toggleSyncScroll,
    onToggleSyncNav: toggleSyncNav,
    onToggleMobileUa: toggleMobileUa,
    onCaptureCanvas: (copyToClipboard) => void captureCanvas(copyToClipboard ? 'clipboard' : 'download'),
    onOpenPresets: openPresets,
    onShowHelp: showHelp,
    onAddDevice: () => {
      openAddDeviceDialog((device) => {
        devices.push(device);
        persist(saveDevices(devices));
        addCard(device);
        cards.get(device.id)?.setUrl(currentUrl);
        updateEmptyNote();
      });
    },
    onToggleTheme: toggleTheme,
  });

  window.addEventListener('message', onFrameMessage);
  window.addEventListener('keydown', onKeydown);

  canvas = el('main', '');
  emptyNote = el(
    'p',
    'hidden self-start rounded-sm border border-dashed border-zinc-300 px-4 py-6 text-xs text-zinc-500 dark:border-zinc-700 dark:text-zinc-400',
    'No device viewports. Use Add Device to create one.',
  );
  applyLayout();
  canvas.append(emptyNote);

  const shell = el('div', 'flex h-dvh flex-col overflow-hidden');
  shell.append(topbar.el, canvas);
  root.replaceChildren(shell);
}

async function boot(): Promise<void> {
  [devices, settings] = await Promise.all([loadDevices(), loadSettings()]);
  navState = createNavDedupeState();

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
  topbar?.setUrl(currentUrl);
  renderCards();

  // Confirm the session rule BEFORE any iframe navigates.
  await confirmDnrRules();
  loadUrlIntoFrames();

  if (!currentUrl) topbar?.focusUrlInput();
}

void boot();
