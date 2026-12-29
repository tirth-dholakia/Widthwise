/**
 * Overflow finder, running inside a device frame: finds the elements that make
 * the page scroll sideways, outlines them, and reports them. Rescans when the
 * page or its size changes.
 */

import {
  describeElement,
  MAX_OVERFLOW_ITEMS,
  OVERFLOW_TOLERANCE_PX,
  overflowPast,
  viewportEdges,
  type OverflowResult,
} from '../utils/overflow';
import type { SweepMeasurement } from '../utils/sweep';

/** Scans are throttled, so constantly animating pages stay responsive. */
const SCAN_INTERVAL_MS = 400;

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface Culprit {
  element: Element;
  px: number;
  label: string;
}

export interface OverflowFinder {
  /** Start (or update) scanning; always reports the current state once. */
  enable(overlayScrollbars: boolean): void;
  disable(): void;
  /** Scroll the page to a reported element. */
  reveal(index: number): void;
}

function clipsSideways(style: CSSStyleDeclaration): boolean {
  return style.overflowX !== 'visible' || /paint|strict|content/.test(style.contain);
}

/** An element without its own positioning context does not hold absolute children. */
function holdsAbsolute(style: CSSStyleDeclaration): boolean {
  return style.position !== 'static' || style.transform !== 'none' || /paint|layout|strict|content/.test(style.contain);
}

/** The element's box, widened to text that spills out of it (long words, URLs). */
function visibleBox(element: Element): Box {
  const { left, right, top, bottom } = element.getBoundingClientRect();
  const box = { left, right, top, bottom };
  if (element.clientWidth === 0 || element.scrollWidth <= element.clientWidth + OVERFLOW_TOLERANCE_PX) return box;
  const texts = [...element.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE && node.nodeValue?.trim());
  if (texts.length === 0 || getComputedStyle(element).overflowX !== 'visible') return box;
  const range = document.createRange();
  for (const text of texts) {
    range.selectNodeContents(text);
    const rect = range.getBoundingClientRect();
    if (rect.width === 0) continue;
    box.left = Math.min(box.left, rect.left);
    box.right = Math.max(box.right, rect.right);
  }
  return box;
}

/** True when the overflow never reaches the page: fixed, or cut off / scrolled by an ancestor. */
function isContained(element: Element, bodyIsViewport: boolean): boolean {
  let position = getComputedStyle(element).position;
  for (let parent = element.parentElement; parent && parent !== document.documentElement; parent = parent.parentElement) {
    if (position === 'fixed') return true;
    const style = getComputedStyle(parent);
    if (position === 'absolute' && !holdsAbsolute(style)) continue;
    if (clipsSideways(style) && !(parent === document.body && bodyIsViewport)) return true;
    position = style.position;
  }
  return position === 'fixed';
}

function findCulprits(overlayScrollbars: boolean): { pagePx: number; culprits: Culprit[] } {
  const none = { pagePx: 0, culprits: [] };
  const root = document.documentElement;
  if (!document.body) return none;

  // The viewport takes its overflow from <html>, or from <body> when <html> is visible.
  const rootStyle = getComputedStyle(root);
  const bodyIsViewport = rootStyle.overflowX === 'visible';
  const viewportOverflow = bodyIsViewport ? getComputedStyle(document.body).overflowX : rootStyle.overflowX;
  if (viewportOverflow === 'hidden' || viewportOverflow === 'clip') return none;

  const edges = viewportEdges({
    innerWidth: window.innerWidth,
    clientWidth: root.clientWidth,
    overlayScrollbars,
    rtl: rootStyle.direction === 'rtl',
  });
  const pagePx = root.scrollWidth - (edges.right - edges.left);
  if (pagePx <= OVERFLOW_TOLERANCE_PX) return none;

  const culprits: Culprit[] = [];
  /** Overflow already explained by an element, for skipping its descendants. */
  const explained = new Map<Element, number>();
  for (const element of [document.body, ...document.body.querySelectorAll('*')]) {
    if (element instanceof SVGElement && element.ownerSVGElement) continue;
    const box = visibleBox(element);
    if (box.right <= box.left || box.bottom <= box.top) continue;
    const px = overflowPast({ left: box.left + window.scrollX, right: box.right + window.scrollX }, edges);
    if (px === 0 || isContained(element, bodyIsViewport)) continue;

    let parent = element.parentElement;
    while (parent && !explained.has(parent)) parent = parent.parentElement;
    const parentPx = parent ? (explained.get(parent) ?? 0) : 0;
    explained.set(element, Math.max(px, parentPx));
    // Content that merely fills an overflowing parent is not a separate cause.
    if (px <= parentPx + OVERFLOW_TOLERANCE_PX) continue;
    culprits.push({ element, px, label: describeElement(element.tagName, element.id, [...element.classList]) });
  }
  return { pagePx, culprits };
}

/** One-off measurement without outlines, for width sweeps. */
export function measureOverflow(overlayScrollbars: boolean): SweepMeasurement {
  const { pagePx, culprits } = findCulprits(overlayScrollbars);
  const worst = culprits.reduce<Culprit | null>((max, item) => (max && max.px >= item.px ? max : item), null);
  return { pagePx, cause: worst?.label ?? '' };
}

export function createOverflowFinder(report: (result: OverflowResult) => void): OverflowFinder {
  let enabled = false;
  let overlayScrollbars = false;
  let shown: Culprit[] = [];
  let outlines: HTMLElement[] = [];
  let lastReport = '';
  let scanTimer: ReturnType<typeof setTimeout> | null = null;
  let placePending = false;
  let host: HTMLElement | null = null;

  // Fixed + clipped, so the outlines never add to the overflow being measured;
  // in a closed shadow root, so page styles and scripts do not affect them.
  function ensureLayer(): ShadowRoot {
    host?.remove();
    host = document.createElement('widthwise-overflow');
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
      const box = visibleBox(element);
      outline.style.left = `${box.left}px`;
      outline.style.top = `${box.top}px`;
      outline.style.width = `${box.right - box.left}px`;
      outline.style.height = `${box.bottom - box.top}px`;
      // Keep the label readable when the element starts left of the viewport.
      const tag = outline.firstElementChild as HTMLElement;
      tag.style.marginLeft = `${Math.max(0, -box.left)}px`;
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
    for (const { label, px } of shown) {
      const outline = document.createElement('div');
      outline.style.cssText =
        'position:absolute;box-sizing:border-box;border:3px solid #dc2626;background:rgba(220,38,38,.12)';
      const tag = document.createElement('span');
      tag.style.cssText =
        'display:inline-block;background:#dc2626;color:#fff;font:600 12px/18px system-ui,sans-serif;padding:0 6px;white-space:nowrap';
      tag.textContent = `${label} +${px}px`;
      outline.append(tag);
      layer.append(outline);
      outlines.push(outline);
    }
    placeOutlines();
  }

  function scan(): void {
    const { pagePx, culprits } = findCulprits(overlayScrollbars);
    shown = culprits.slice(0, MAX_OVERFLOW_ITEMS);
    drawOutlines();
    const result: OverflowResult = {
      pagePx,
      total: culprits.length,
      items: shown.map(({ label, px }) => ({ label, px })),
    };
    const serialized = JSON.stringify(result);
    if (serialized === lastReport) return;
    lastReport = serialized;
    report(result);
  }

  function scheduleScan(): void {
    if (scanTimer !== null) return;
    scanTimer = setTimeout(() => {
      scanTimer = null;
      if (enabled) scan();
    }, SCAN_INTERVAL_MS);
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
    [...record.addedNodes, ...record.removedNodes].every((node) => node.nodeName === 'WIDTHWISE-OVERFLOW');
  const mutations = new MutationObserver((records) => {
    if (!records.every(isOwnChange)) scheduleScan();
  });
  const resizes = new ResizeObserver(scheduleScan);
  /** Late images, and movement that ends after the change that started it. */
  const settleEvents = ['load', 'transitionend', 'animationend'] as const;

  return {
    enable(nextOverlayScrollbars) {
      overlayScrollbars = nextOverlayScrollbars;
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
      drawOutlines();
    },
    reveal(index) {
      shown[index]?.element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    },
  };
}
