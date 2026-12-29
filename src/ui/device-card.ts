import type { DeviceCategory, DevicePreset } from '../types/device';
import { mobileContent, type MobileIssue } from '../utils/mobile-checks';
import { overflowContent, type OverflowResult } from '../utils/overflow';
import { computeClipBox } from '../utils/scaling';
import { isFragmentNavigation, isWithinSettleWindow } from '../utils/sync';
import type { CaptureStage } from './capture';
import { el } from './dom';
import { createIcon, type IconName } from './icons';
import { createResultsPanel } from './results-panel';

/**
 * Deliberately omits allow-top-navigation so page frame-busters cannot escape.
 */
const IFRAME_SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-popups';

const CATEGORY_ICONS: Record<DeviceCategory, IconName> = {
  mobile: 'smartphone',
  tablet: 'tablet',
  desktop: 'desktop_windows',
};

const CATEGORY_LABELS: Record<DeviceCategory, string> = {
  mobile: 'Mobile device',
  tablet: 'Tablet',
  desktop: 'Desktop',
};

export interface DeviceCardHandlers {
  onRename(name: string): void;
  onResize(width: number, height: number): void;
  onRotate(): void;
  onScreenshot(): void;
  onCopyScreenshot(): void;
  /** copyToClipboard is true for Shift+Click. */
  onFullPageScreenshot(copyToClipboard: boolean): void;
  onRemove(): void;
  /** Scroll this device to an element listed in its overflow results. */
  onRevealOverflow(index: number): void;
  /** Same, for an element listed in its mobile checks. */
  onRevealMobileIssue(index: number): void;
}

export interface DeviceCard {
  el: HTMLElement;
  /** Sync header inputs + clip box after the device object changed. */
  update(device: DevicePreset): void;
  /** zoom is a fraction (0.25–1). Updates styles in place — frames never reload. */
  setZoom(zoom: number): void;
  /** '' clears the frame and shows a placeholder; otherwise navigates, always with a fresh load. */
  loadUrl(url: string): void;
  /** Follow another frame to `url`; a fragment change keeps the current document. */
  followUrl(url: string): void;
  /** Reloads the page this frame is currently on. */
  reload(): void;
  /** The page this frame is on, including navigations it made itself. */
  getUrl(): string;
  /** True between a viewer-initiated navigation and the frame reporting READY. */
  isLoading(): boolean;
  /**
   * Record a document load reported by the frame. Returns true when it belongs
   * to a viewer-initiated load (or its redirects) and must not be synced.
   */
  noteLoaded(url: string, now: number): boolean;
  /** Same, for an in-page or link navigation reported by the frame. */
  noteNavigated(url: string, userInitiated: boolean, now: number): boolean;
  /** Post a sync message into this card's iframe contentWindow. */
  postMessage(message: unknown): void;
  /** True when `source` is this card's iframe contentWindow. */
  hasSource(source: MessageEventSource | null): boolean;
  /** The iframe clip container — the capture rect for per-device screenshots. */
  getClipElement(): HTMLElement;
  /** Show this device's frame alone, unscaled, over the whole window. */
  openCaptureStage(): CaptureStage;
  /** Enable/disable this card's screenshot control while a capture runs. */
  setCaptureBusy(busy: boolean): void;
  /** Show or hide the overflow results strip. */
  setFindOverflow(active: boolean): void;
  setOverflowResult(result: OverflowResult): void;
  /** Show or hide the mobile checks strip; desktop devices never have one. */
  setMobileChecks(active: boolean): void;
  setMobileIssues(issues: MobileIssue[]): void;
}

/**
 * One device viewport card.
 *
 * True media-query scaling: the <iframe> is rendered at the exact device
 * width × height while the clipping box is sized to (width × zoom) ×
 * (height × zoom) and the frame is transform: scale(zoom) — so CSS
 * @media queries and matchMedia() evaluate against the real device width.
 */
export function createDeviceCard(
  device: DevicePreset,
  zoom: number,
  handlers: DeviceCardHandlers,
): DeviceCard {
  let currentZoom = zoom;
  let currentUrl = '';
  let loading = false;
  let viewerLoadedAt = Number.NEGATIVE_INFINITY;
  let findOverflow = false;
  let mobileChecks = false;

  const card = el('article', 'card w-fit');

  // ── Header ────────────────────────────────────────────────────────────────
  const header = el(
    'header',
    'flex h-9 items-center gap-1 border-b border-zinc-300 bg-white px-1.5 dark:border-zinc-700 dark:bg-zinc-900',
  );

  const badge = el(
    'span',
    'flex h-5 w-5 shrink-0 items-center justify-center text-zinc-400 dark:text-zinc-500',
  );
  badge.setAttribute('aria-hidden', 'true');
  function renderBadge(category: DeviceCategory): void {
    badge.replaceChildren(createIcon(CATEGORY_ICONS[category], 'h-4 w-4'));
    badge.title = CATEGORY_LABELS[category];
  }

  const nameInput = el(
    'input',
    'w-24 min-w-0 flex-1 rounded-sm border border-transparent bg-transparent px-1 text-xs font-medium text-zinc-800 hover:border-zinc-300 focus:border-zinc-400 focus:bg-white focus:outline-none dark:text-zinc-100 dark:hover:border-zinc-700 dark:focus:border-zinc-600 dark:focus:bg-zinc-900',
  );
  nameInput.type = 'text';
  nameInput.spellcheck = false;
  nameInput.value = device.name;
  nameInput.setAttribute('aria-label', 'Device name');
  nameInput.addEventListener('change', () => handlers.onRename(nameInput.value));

  function sizeNumberInput(value: number, label: string): HTMLInputElement {
    const input = el('input', 'field size-input w-14 text-center');
    input.type = 'number';
    input.min = '100';
    input.max = '4096';
    input.step = '1';
    input.value = String(value);
    input.title = label;
    input.setAttribute('aria-label', label);
    return input;
  }

  const widthInput = sizeNumberInput(device.width, 'Width (px)');
  const heightInput = sizeNumberInput(device.height, 'Height (px)');
  const times = el('span', 'px-0.5 text-xs text-zinc-400 dark:text-zinc-500', '×');
  const sizeWrap = el('div', 'flex shrink-0 items-center gap-0.5');
  sizeWrap.append(widthInput, times, heightInput);

  /** An empty or invalid field keeps the current size. */
  function readSize(input: HTMLInputElement, current: number): number {
    const value = Number(input.value);
    return input.value.trim() === '' || !Number.isFinite(value) ? current : value;
  }

  function commitSize(): void {
    handlers.onResize(readSize(widthInput, device.width), readSize(heightInput, device.height));
  }
  widthInput.addEventListener('change', commitSize);
  heightInput.addEventListener('change', commitSize);

  function iconButton(icon: IconName, title: string, onClick: (event: MouseEvent) => void): HTMLButtonElement {
    const button = el('button', 'icon-btn');
    button.type = 'button';
    button.title = title;
    button.setAttribute('aria-label', title);
    button.append(createIcon(icon));
    button.addEventListener('click', onClick);
    return button;
  }

  const rotateBtn = iconButton('rotate_right', 'Rotate (swap width and height)', () =>
    handlers.onRotate(),
  );
  const screenshotBtn = iconButton('photo_camera', 'Capture device PNG', () => handlers.onScreenshot());
  const copyBtn = iconButton('content_copy', 'Copy device PNG to clipboard', () => handlers.onCopyScreenshot());
  const fullPageBtn = iconButton(
    'full_page',
    'Capture full page PNG — Shift+Click to copy to clipboard',
    (event) => handlers.onFullPageScreenshot(event.shiftKey),
  );
  const removeBtn = iconButton('close', 'Remove device', () => handlers.onRemove());

  header.append(badge, nameInput, sizeWrap, rotateBtn, screenshotBtn, copyBtn, fullPageBtn, removeBtn);

  // ── Scaled viewport ───────────────────────────────────────────────────────
  const overflowPanel = createResultsPanel('Overflow', (index) => handlers.onRevealOverflow(index));
  const mobilePanel = createResultsPanel('Mobile checks', (index) => handlers.onRevealMobileIssue(index));
  const body = el('div', 'canvas-grid bg-zinc-100 p-3 dark:bg-zinc-950');
  const clip = el('div', 'overflow-hidden rounded-sm border border-zinc-400/60 dark:border-zinc-700');
  const frame = document.createElement('iframe');
  frame.className = 'block origin-top-left border-0 bg-white';
  frame.setAttribute('sandbox', IFRAME_SANDBOX);
  frame.setAttribute('loading', 'eager');
  frame.setAttribute('title', `Preview — ${device.name}`);
  const placeholder = el(
    'div',
    'flex items-center justify-center text-xs text-zinc-400 dark:text-zinc-500',
    'No URL loaded',
  );
  clip.append(placeholder);
  body.append(clip);
  card.append(header, overflowPanel.el, mobilePanel.el, body);

  function layout(): void {
    const box = computeClipBox(device, currentZoom);
    clip.style.width = `${box.width}px`;
    clip.style.height = `${box.height}px`;
    // The iframe keeps the TRUE device size; only the visual scale changes.
    frame.style.width = `${device.width}px`;
    frame.style.height = `${device.height}px`;
    frame.style.transform = `scale(${currentZoom})`;
    placeholder.style.width = `${box.width}px`;
    placeholder.style.height = `${box.height}px`;
  }

  function renderPanels(): void {
    overflowPanel.setVisible(findOverflow && currentUrl !== '');
    mobilePanel.setVisible(mobileChecks && currentUrl !== '' && (device.category ?? 'desktop') !== 'desktop');
  }

  function clearResults(): void {
    overflowPanel.setContent(overflowContent(null));
    mobilePanel.setContent(mobileContent(null));
  }

  function navigate(url: string, forceLoad: boolean): void {
    const fragmentOnly = isFragmentNavigation(currentUrl, url);
    currentUrl = url;
    renderPanels();
    if (!url) {
      loading = false;
      frame.removeAttribute('src');
      frame.remove();
      if (placeholder.parentElement !== clip) clip.append(placeholder);
      return;
    }
    placeholder.remove();
    // Setting src to the same document + #fragment only scrolls; re-inserting
    // the iframe is what forces a real load.
    if (fragmentOnly && forceLoad) frame.remove();
    loading = !fragmentOnly || forceLoad;
    if (loading) clearResults();
    frame.setAttribute('src', url);
    if (frame.parentElement !== clip) clip.append(frame);
  }

  const api: DeviceCard = {
    el: card,
    update(next) {
      nameInput.value = next.name;
      widthInput.value = String(next.width);
      heightInput.value = String(next.height);
      renderBadge(next.category ?? 'desktop');
      frame.setAttribute('title', `Preview — ${next.name}`);
      layout();
    },
    setZoom(zoomValue) {
      currentZoom = zoomValue;
      layout();
    },
    loadUrl(url) {
      navigate(url, true);
    },
    followUrl(url) {
      navigate(url, false);
    },
    reload() {
      if (currentUrl) navigate(currentUrl, true);
    },
    getUrl() {
      return currentUrl;
    },
    isLoading() {
      return loading;
    },
    noteLoaded(url, now) {
      const viewerInitiated = loading || isWithinSettleWindow(viewerLoadedAt, now);
      if (loading) viewerLoadedAt = now;
      loading = false;
      currentUrl = url;
      clearResults(); // a new document reports its own results
      return viewerInitiated;
    },
    noteNavigated(url, userInitiated, now) {
      if (userInitiated) {
        // The user took over: whatever follows is no longer our load.
        loading = false;
        viewerLoadedAt = Number.NEGATIVE_INFINITY;
        currentUrl = url;
        return false;
      }
      // The old document is still talking while its replacement loads.
      if (loading) return true;
      currentUrl = url;
      return isWithinSettleWindow(viewerLoadedAt, now);
    },
    postMessage(message) {
      // '*' is safe: sync messages carry no secrets, and the receiving content
      // script authenticates every message (origin === extension origin and
      // source === window.top) before acting on it.
      frame.contentWindow?.postMessage(message, '*');
    },
    hasSource(source) {
      return frame.contentWindow !== null && frame.contentWindow === source;
    },
    getClipElement() {
      return clip;
    },
    openCaptureStage() {
      // Restyled, never moved in the DOM: that would reload the page. The body
      // keeps its size, so the canvas behind does not shift.
      const { width, height } = body.getBoundingClientRect();
      const before = [body, clip, frame].map((element) => [element, element.style.cssText] as const);
      body.style.cssText += `;box-sizing:border-box;width:${width}px;height:${height}px`;
      clip.style.cssText += ';position:fixed;inset:0;width:auto;height:auto;border:0;border-radius:0;z-index:40;background:#fff';
      const pan = (x: number, y: number): void => {
        frame.style.transform = `translate(${-x}px, ${-y}px)`;
      };
      // Until the first photo, shrink the device to fit: pages only load lazy
      // content that is inside the browser window, not just inside the frame.
      const fit = Math.min(1, window.innerWidth / frame.offsetWidth, window.innerHeight / frame.offsetHeight);
      frame.style.transform = `scale(${fit})`;
      return {
        pan,
        end() {
          for (const [element, css] of before) element.style.cssText = css;
        },
      };
    },
    setCaptureBusy(busy) {
      screenshotBtn.disabled = busy;
      copyBtn.disabled = busy;
      fullPageBtn.disabled = busy;
    },
    setFindOverflow(active) {
      if (active && !findOverflow) overflowPanel.setContent(overflowContent(null));
      findOverflow = active;
      renderPanels();
    },
    setOverflowResult(result) {
      overflowPanel.setContent(overflowContent(result));
    },
    setMobileChecks(active) {
      if (active && !mobileChecks) mobilePanel.setContent(mobileContent(null));
      mobileChecks = active;
      renderPanels();
    },
    setMobileIssues(issues) {
      mobilePanel.setContent(mobileContent(issues));
    },
  };

  const reloadBtn = iconButton('refresh', 'Reload this frame', () => api.reload());
  header.insertBefore(reloadBtn, removeBtn);

  renderBadge(device.category ?? 'desktop');
  clearResults();
  layout();
  return api;
}
