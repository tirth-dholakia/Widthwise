import type { LayoutMode } from '../types/device';
import { el } from './dom';
import { createIcon, type IconName } from './icons';
import { MAX_ZOOM, MIN_ZOOM } from '../utils/scaling';

export interface TopbarCallbacks {
  onLoadUrl(raw: string): void;
  onReloadAll(): void;
  /** Live updates while the slider is dragged; zoom is a percent (25–100). */
  onZoomInput(zoomPercent: number): void;
  /** Persist settings once the slider commit lands. */
  onZoomCommit(): void;
  onZoomReset(): void;
  onZoomFit(): void;
  onLayoutChange(mode: LayoutMode): void;
  onToggleSyncScroll(): void;
  onToggleSyncNav(): void;
  onToggleMobileUa(): void;
  onToggleOverflow(): void;
  onToggleBreakpoints(): void;
  onToggleMobileChecks(): void;
  /** copyToClipboard is true for Shift+Click on the canvas capture button. */
  onCaptureCanvas(copyToClipboard: boolean): void;
  onOpenPresets(): void;
  onShowHelp(): void;
  onAddDevice(): void;
  onToggleTheme(): void;
}

export interface Topbar {
  el: HTMLElement;
  /** zoom is a fraction (0.25–1). */
  setZoom(zoom: number): void;
  setLayout(mode: LayoutMode): void;
  setTheme(theme: 'light' | 'dark'): void;
  setSyncScroll(active: boolean): void;
  setSyncNav(active: boolean): void;
  setMobileUa(active: boolean): void;
  setFindOverflow(active: boolean): void;
  setShowBreakpoints(active: boolean): void;
  setMobileChecks(active: boolean): void;
  setCaptureBusy(busy: boolean): void;
  setUrl(url: string): void;
  setUrlError(message: string): void;
  focusUrlInput(): void;
}

export function createTopbar(callbacks: TopbarCallbacks): Topbar {
  const header = el(
    'header',
    'flex h-12 shrink-0 items-center gap-2 border-b border-zinc-300 bg-white px-2 dark:border-zinc-700 dark:bg-zinc-900',
  );

  const brand = el('span', 'shrink-0 select-none px-1 text-sm font-semibold tracking-tight', 'Widthwise');

  // URL input with normalization + Enter-to-load.
  const urlWrap = el('div', 'relative min-w-0 flex-1');
  const urlInput = el('input', 'field w-full');
  urlInput.type = 'text';
  urlInput.spellcheck = false;
  urlInput.setAttribute('autocomplete', 'off');
  urlInput.placeholder = 'Enter a URL and press Enter — e.g. example.com';
  urlInput.setAttribute('aria-label', 'URL to preview');
  const urlError = el(
    'p',
    'absolute left-0 top-full z-10 mt-1 hidden max-w-md rounded-sm border border-red-300 bg-white px-2 py-1 text-xs text-red-600 dark:border-red-900 dark:bg-zinc-900 dark:text-red-400',
  );
  urlError.setAttribute('role', 'alert');
  urlWrap.append(urlInput, urlError);
  urlInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') callbacks.onLoadUrl(urlInput.value);
  });

  const reloadBtn = el('button', 'icon-btn');
  reloadBtn.type = 'button';
  reloadBtn.title = 'Reload all frames';
  reloadBtn.setAttribute('aria-label', 'Reload all frames');
  reloadBtn.append(createIcon('refresh'));
  reloadBtn.addEventListener('click', () => callbacks.onReloadAll());

  const captureCanvasBtn = el('button', 'icon-btn');
  captureCanvasBtn.type = 'button';
  captureCanvasBtn.title = 'Capture full canvas PNG — Shift+Click to copy to clipboard';
  captureCanvasBtn.setAttribute('aria-label', captureCanvasBtn.title);
  captureCanvasBtn.append(createIcon('photo_camera'));
  captureCanvasBtn.addEventListener('click', (event) => callbacks.onCaptureCanvas(event.shiftKey));

  function divider(): HTMLElement {
    return el('div', 'h-5 w-px shrink-0 bg-zinc-300 dark:bg-zinc-700');
  }

  // Zoom: slider (25–100) + 100% / Fit resets.
  const zoomSlider = el('input', 'w-24 shrink-0 accent-zinc-700 dark:accent-zinc-300');
  zoomSlider.type = 'range';
  zoomSlider.min = String(Math.round(MIN_ZOOM * 100));
  zoomSlider.max = String(Math.round(MAX_ZOOM * 100));
  zoomSlider.step = '1';
  zoomSlider.setAttribute('aria-label', 'Zoom level');
  zoomSlider.addEventListener('input', () => callbacks.onZoomInput(Number(zoomSlider.value)));
  zoomSlider.addEventListener('change', () => callbacks.onZoomCommit());

  const zoomLabel = el('span', 'w-10 shrink-0 text-right text-xs tabular-nums text-zinc-500 dark:text-zinc-400', '100%');

  const zoomResetBtn = el('button', 'btn', '100%');
  zoomResetBtn.type = 'button';
  zoomResetBtn.title = 'Reset zoom to 100% (0)';
  zoomResetBtn.addEventListener('click', () => callbacks.onZoomReset());

  const zoomFitBtn = el('button', 'btn', 'Fit');
  zoomFitBtn.type = 'button';
  zoomFitBtn.title = 'Zoom so all devices fit side-by-side';
  zoomFitBtn.addEventListener('click', () => callbacks.onZoomFit());

  // Layout toggle: horizontal row vs wrap grid.
  const layoutToggle = el('div', 'flex shrink-0 overflow-hidden rounded-sm border border-zinc-300 dark:border-zinc-700');
  const rowBtn = el('button', 'icon-btn rounded-none');
  rowBtn.type = 'button';
  rowBtn.title = 'Row layout — devices in one horizontal row';
  rowBtn.setAttribute('aria-label', rowBtn.title);
  rowBtn.append(createIcon('table_rows'));
  rowBtn.addEventListener('click', () => callbacks.onLayoutChange('row'));
  const wrapBtn = el('button', 'icon-btn rounded-none');
  wrapBtn.type = 'button';
  wrapBtn.title = 'Wrap layout — devices flow onto new lines';
  wrapBtn.setAttribute('aria-label', wrapBtn.title);
  wrapBtn.append(createIcon('grid_view'));
  wrapBtn.addEventListener('click', () => callbacks.onLayoutChange('wrap'));
  layoutToggle.append(rowBtn, wrapBtn);

  // Phase 2 toggles: sync scroll, sync nav, mobile UA (aria-pressed + active state).
  function createToggleButton(
    icon: IconName,
    title: string,
    onClick: () => void,
  ): { button: HTMLButtonElement; setActive(active: boolean): void } {
    const button = el('button', 'icon-btn');
    button.type = 'button';
    button.title = title;
    button.setAttribute('aria-label', title);
    button.append(createIcon(icon));
    button.addEventListener('click', onClick);
    function setActive(active: boolean): void {
      button.classList.toggle('btn-active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    return { button, setActive };
  }

  const scrollSyncToggle = createToggleButton(
    'swap_vert',
    'Sync scrolling across devices (S)',
    () => callbacks.onToggleSyncScroll(),
  );
  const navSyncToggle = createToggleButton(
    'sync_alt',
    'Sync navigation across devices (N)',
    () => callbacks.onToggleSyncNav(),
  );
  const mobileUaToggle = createToggleButton(
    'smartphone',
    'Emulate a mobile user agent for all frames',
    () => callbacks.onToggleMobileUa(),
  );
  const overflowToggle = createToggleButton(
    'overflow',
    'Find elements that cause sideways scrolling (O)',
    () => callbacks.onToggleOverflow(),
  );
  const breakpointsToggle = createToggleButton(
    'breakpoints',
    'Show the page’s breakpoints (B)',
    () => callbacks.onToggleBreakpoints(),
  );
  const mobileChecksToggle = createToggleButton(
    'mobile_checks',
    'Check phones and tablets for mobile problems (M)',
    () => callbacks.onToggleMobileChecks(),
  );
  scrollSyncToggle.setActive(true);
  navSyncToggle.setActive(true);
  mobileUaToggle.setActive(false);
  overflowToggle.setActive(false);
  breakpointsToggle.setActive(false);
  mobileChecksToggle.setActive(false);

  const addBtn = el('button', 'btn');
  addBtn.type = 'button';
  addBtn.title = 'Add a device viewport (A)';
  addBtn.replaceChildren(createIcon('add'), document.createTextNode('Add Device'));
  addBtn.addEventListener('click', () => callbacks.onAddDevice());

  const presetsBtn = el('button', 'icon-btn');
  presetsBtn.type = 'button';
  presetsBtn.title = 'Device presets — import / export JSON (P)';
  presetsBtn.setAttribute('aria-label', presetsBtn.title);
  presetsBtn.append(createIcon('tune'));
  presetsBtn.addEventListener('click', () => callbacks.onOpenPresets());

  const helpBtn = el('button', 'icon-btn');
  helpBtn.type = 'button';
  helpBtn.title = 'Keyboard shortcuts (?)';
  helpBtn.setAttribute('aria-label', helpBtn.title);
  helpBtn.append(createIcon('keyboard'));
  helpBtn.addEventListener('click', () => callbacks.onShowHelp());

  const themeBtn = el('button', 'icon-btn');
  themeBtn.type = 'button';
  themeBtn.addEventListener('click', () => callbacks.onToggleTheme());

  header.append(
    brand,
    urlWrap,
    reloadBtn,
    captureCanvasBtn,
    divider(),
    zoomSlider,
    zoomLabel,
    zoomResetBtn,
    zoomFitBtn,
    divider(),
    layoutToggle,
    scrollSyncToggle.button,
    navSyncToggle.button,
    mobileUaToggle.button,
    overflowToggle.button,
    breakpointsToggle.button,
    mobileChecksToggle.button,
    addBtn,
    presetsBtn,
    helpBtn,
    themeBtn,
  );

  function setZoom(zoom: number): void {
    const percent = Math.round(zoom * 100);
    zoomSlider.value = String(percent);
    zoomLabel.textContent = `${percent}%`;
  }

  function setLayout(mode: LayoutMode): void {
    rowBtn.classList.toggle('btn-active', mode === 'row');
    wrapBtn.classList.toggle('btn-active', mode === 'wrap');
    rowBtn.setAttribute('aria-pressed', String(mode === 'row'));
    wrapBtn.setAttribute('aria-pressed', String(mode === 'wrap'));
  }

  function setTheme(theme: 'light' | 'dark'): void {
    themeBtn.replaceChildren(createIcon(theme === 'light' ? 'dark_mode' : 'light_mode'));
    themeBtn.title = theme === 'light' ? 'Switch to dark canvas' : 'Switch to light canvas';
    themeBtn.setAttribute('aria-label', themeBtn.title);
  }

  function setUrl(url: string): void {
    urlInput.value = url;
  }

  function setUrlError(message: string): void {
    urlError.textContent = message;
    urlError.classList.toggle('hidden', message === '');
    urlInput.classList.toggle('border-red-500', message !== '');
    urlInput.classList.toggle('dark:border-red-500', message !== '');
  }

  function focusUrlInput(): void {
    urlInput.focus();
    urlInput.select();
  }

  setZoom(1);
  setLayout('row');
  setTheme('light');

  return {
    el: header,
    setZoom,
    setLayout,
    setTheme,
    setSyncScroll: scrollSyncToggle.setActive,
    setSyncNav: navSyncToggle.setActive,
    setMobileUa: mobileUaToggle.setActive,
    setFindOverflow: overflowToggle.setActive,
    setShowBreakpoints: breakpointsToggle.setActive,
    setMobileChecks: mobileChecksToggle.setActive,
    setCaptureBusy: (busy: boolean) => {
      captureCanvasBtn.disabled = busy;
    },
    setUrl,
    setUrlError,
    focusUrlInput,
  };
}
