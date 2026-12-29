/**
 * Shared engine of the in-page finders (overflow, mobile checks): scans the
 * page, outlines what was found, reports it, and rescans when the page or its
 * size changes.
 */

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface Mark {
  element: Element;
  /** Text of the tag on the outline. */
  tag: string;
}

export interface PageMarkerOptions<Result> {
  scan(): { marks: Mark[]; result: Result };
  /** Called after a scan, only when the result changed. */
  report(result: Result): void;
  box(element: Element): Box;
  /** CSS colour as "r,g,b". */
  color: string;
  /** Tag every outline, or only the one picked last (for many small elements). */
  tags: 'all' | 'picked';
  /** Scans are throttled, so constantly animating pages stay responsive. */
  scanIntervalMs: number;
}

export interface PageMarker {
  /** Start scanning, or scan again; always reports the current state once. */
  enable(): void;
  disable(): void;
  /** Scroll the page to a reported element. */
  reveal(index: number): void;
}

/** One name for all finders, so none of them reacts to another's outlines. */
const LAYER_TAG = 'widthwise-outlines';

export function createPageMarker<Result>(options: PageMarkerOptions<Result>): PageMarker {
  const { color } = options;
  let enabled = false;
  let shown: Mark[] = [];
  let outlines: HTMLElement[] = [];
  let picked: Element | null = null;
  let lastReport = '';
  let scanTimer: ReturnType<typeof setTimeout> | null = null;
  let placePending = false;
  let host: HTMLElement | null = null;

  // Fixed + clipped, so the outlines never add to the overflow being measured;
  // in a closed shadow root, so page styles and scripts do not affect them.
  function ensureLayer(): ShadowRoot {
    host?.remove();
    host = document.createElement(LAYER_TAG);
    host.style.cssText =
      'all:initial!important;position:fixed!important;inset:0!important;overflow:hidden!important;pointer-events:none!important;z-index:2147483647!important';
    host.setAttribute('aria-hidden', 'true');
    document.documentElement.append(host);
    return host.attachShadow({ mode: 'closed' });
  }

  function placeOutlines(): void {
    shown.forEach(({ element }, index) => {
      const outline = outlines[index];
      if (!outline) return;
      const box = options.box(element);
      outline.style.left = `${box.left}px`;
      outline.style.top = `${box.top}px`;
      outline.style.width = `${box.right - box.left}px`;
      outline.style.height = `${box.bottom - box.top}px`;
      const tag = outline.firstElementChild as HTMLElement;
      // Keep the label readable when the element starts left of the viewport.
      tag.style.marginLeft = `${Math.max(0, -box.left)}px`;
      if (options.tags === 'all') return;
      const isPicked = element === picked;
      tag.style.display = isPicked ? 'inline-block' : 'none';
      outline.style.background = `rgba(${color},${isPicked ? 0.35 : 0.12})`;
    });
  }

  function drawOutlines(): void {
    outlines = [];
    if (shown.length === 0) {
      host?.remove();
      host = null;
      return;
    }
    const layer = ensureLayer();
    for (const mark of shown) {
      const outline = document.createElement('div');
      outline.style.cssText = `position:absolute;box-sizing:border-box;border:${options.tags === 'all' ? 3 : 2}px solid rgb(${color});background:rgba(${color},.12)`;
      const tag = document.createElement('span');
      tag.style.cssText = `display:inline-block;background:rgb(${color});color:#fff;font:600 12px/18px system-ui,sans-serif;padding:0 6px;white-space:nowrap`;
      // Small elements: the tag goes underneath instead of covering them.
      if (options.tags === 'picked') tag.style.cssText += ';position:absolute;left:-2px;top:100%';
      tag.textContent = mark.tag;
      outline.append(tag);
      layer.append(outline);
      outlines.push(outline);
    }
    placeOutlines();
  }

  function scan(): void {
    const { marks, result } = options.scan();
    shown = marks;
    drawOutlines();
    const serialized = JSON.stringify(result);
    if (serialized === lastReport) return;
    lastReport = serialized;
    options.report(result);
  }

  function scheduleScan(): void {
    if (scanTimer !== null) return;
    scanTimer = setTimeout(() => {
      scanTimer = null;
      if (enabled) scan();
    }, options.scanIntervalMs);
  }

  function onScroll(): void {
    if (placePending || shown.length === 0) return;
    placePending = true;
    requestAnimationFrame(() => {
      placePending = false;
      placeOutlines();
    });
  }

  const isOwnChange = (record: MutationRecord): boolean =>
    record.type === 'childList' &&
    [...record.addedNodes, ...record.removedNodes].every((node) => node.nodeName.toLowerCase() === LAYER_TAG);
  const mutations = new MutationObserver((records) => {
    if (!records.every(isOwnChange)) scheduleScan();
  });
  const resizes = new ResizeObserver(scheduleScan);
  /** Late images, and movement that ends after the change that started it. */
  const settleEvents = ['load', 'transitionend', 'animationend'] as const;

  return {
    enable() {
      lastReport = '';
      if (!enabled) {
        enabled = true;
        const root = document.documentElement;
        mutations.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
        resizes.observe(root);
        if (document.body) resizes.observe(document.body);
        window.addEventListener('resize', scheduleScan);
        window.addEventListener('scroll', onScroll, { passive: true, capture: true });
        for (const type of settleEvents) window.addEventListener(type, scheduleScan, true);
        void document.fonts.ready.then(() => {
          if (enabled) scheduleScan();
        });
      }
      scan();
    },
    disable() {
      if (!enabled) return;
      enabled = false;
      mutations.disconnect();
      resizes.disconnect();
      window.removeEventListener('resize', scheduleScan);
      window.removeEventListener('scroll', onScroll, { capture: true });
      for (const type of settleEvents) window.removeEventListener(type, scheduleScan, true);
      if (scanTimer !== null) clearTimeout(scanTimer);
      scanTimer = null;
      shown = [];
      picked = null;
      drawOutlines();
    },
    reveal(index) {
      const mark = shown[index];
      if (!mark) return;
      picked = mark.element;
      mark.element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      placeOutlines();
    },
  };
}
