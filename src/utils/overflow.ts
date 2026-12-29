/**
 * Pure helpers for the overflow finder. The DOM side lives in
 * src/frame/overflow-finder.ts; results travel to the viewer via utils/sync.
 */

import type { ResultsContent, ResultsRow } from './results';

/** Sub-pixel layout noise below this is not reported. */
export const OVERFLOW_TOLERANCE_PX = 1;
/** Elements outlined and listed per device; the total is still reported. */
export const MAX_OVERFLOW_ITEMS = 20;
export const MAX_LABEL_LENGTH = 60;

export interface OverflowItem {
  /** Short CSS-like description, e.g. `div#hero.wide`. */
  label: string;
  /** How far the element reaches past the viewport edge, px. */
  px: number;
}

export interface OverflowResult {
  /** How far the page scrolls sideways, px; 0 = no overflow. */
  pagePx: number;
  /** Elements found, which can exceed items.length. */
  total: number;
  items: OverflowItem[];
}

export interface ViewportEdges {
  /** Document x of the left / right edge content must stay within. */
  left: number;
  right: number;
  /** Right-to-left pages scroll towards the left. */
  rtl: boolean;
}

/**
 * Viewport edges in document coordinates. Phones and tablets draw their
 * scrollbar over the page, while a desktop iframe reserves space for it: with
 * overlayScrollbars that strip counts as usable width, so `100vw` elements are
 * not reported on devices where they fit.
 */
export function viewportEdges(params: {
  innerWidth: number;
  clientWidth: number;
  overlayScrollbars: boolean;
  rtl: boolean;
}): ViewportEdges {
  const { innerWidth, clientWidth, overlayScrollbars, rtl } = params;
  const extra = overlayScrollbars ? Math.max(0, innerWidth - clientWidth) : 0;
  return rtl
    ? { left: -extra, right: clientWidth, rtl }
    : { left: 0, right: clientWidth + extra, rtl };
}

/** Px a box reaches past the scrollable edge; the other side never scrolls. */
export function overflowPast(box: { left: number; right: number }, edges: ViewportEdges): number {
  const px = edges.rtl ? edges.left - box.left : box.right - edges.right;
  return px > OVERFLOW_TOLERANCE_PX ? Math.round(px) : 0;
}

export function describeElement(tag: string, id: string, classes: readonly string[]): string {
  const label = [tag.toLowerCase(), id && `#${id}`, ...classes.slice(0, 3).map((name) => `.${name}`)].join('');
  return label.length > MAX_LABEL_LENGTH ? `${label.slice(0, MAX_LABEL_LENGTH - 1)}…` : label;
}

/** One-line summary for a device card. */
export function summarizeOverflow(result: OverflowResult): string {
  if (result.pagePx <= 0) return 'No sideways scrolling';
  const amount = `page is ${result.pagePx}px too wide`;
  if (result.total === 0) return `Cause not found, ${amount}`;
  return `${result.total} ${result.total === 1 ? 'overflow' : 'overflows'}, ${amount}`;
}

/** What a device card shows; null = the page has not reported yet. */
export function overflowContent(result: OverflowResult | null): ResultsContent {
  if (!result) return { summary: 'Waiting for the page…', tone: 'neutral', rows: [] };
  const rows: ResultsRow[] = result.items.map(({ label, px }, revealIndex) => ({
    type: 'item',
    label,
    detail: `+${px}px`,
    revealIndex,
  }));
  if (result.total > result.items.length) rows.push({ type: 'more', count: result.total - result.items.length });
  return { summary: summarizeOverflow(result), tone: result.pagePx > 0 ? 'error' : 'neutral', rows };
}

export function isOverflowResult(value: Record<string, unknown>): boolean {
  return (
    Number.isFinite(value.pagePx) &&
    Number.isFinite(value.total) &&
    Array.isArray(value.items) &&
    value.items.length <= MAX_OVERFLOW_ITEMS &&
    value.items.every(
      (item: unknown) =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as OverflowItem).label === 'string' &&
        (item as OverflowItem).label.length <= MAX_LABEL_LENGTH &&
        Number.isFinite((item as OverflowItem).px),
    )
  );
}
