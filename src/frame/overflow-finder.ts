/**
 * Overflow finder, running inside a device frame: finds the elements that make
 * the page scroll sideways. Outlining and rescanning are shared: page-marker.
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
import { createPageMarker, type Box } from './page-marker';

const SCAN_INTERVAL_MS = 400;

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
  let overlayScrollbars = false;
  const marker = createPageMarker<OverflowResult>({
    scan() {
      const { pagePx, culprits } = findCulprits(overlayScrollbars);
      const listed = culprits.slice(0, MAX_OVERFLOW_ITEMS);
      return {
        marks: listed.map(({ element, label, px }) => ({ element, tag: `${label} +${px}px` })),
        result: { pagePx, total: culprits.length, items: listed.map(({ label, px }) => ({ label, px })) },
      };
    },
    report,
    box: visibleBox,
    color: '220,38,38',
    tags: 'all',
    scanIntervalMs: SCAN_INTERVAL_MS,
  });
  return {
    enable(nextOverlayScrollbars) {
      overlayScrollbars = nextOverlayScrollbars;
      marker.enable();
    },
    disable: marker.disable,
    reveal: marker.reveal,
  };
}
