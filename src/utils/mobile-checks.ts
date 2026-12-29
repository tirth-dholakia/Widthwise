/**
 * Rules of the mobile checks: phone problems a desktop preview does not show.
 * Pure; the DOM side lives in src/frame/mobile-checker.ts.
 */

import { MAX_LABEL_LENGTH } from './overflow';
import type { ResultsContent, ResultsRow } from './results';

/** WCAG 2.2 AA, 2.5.8 Target Size (Minimum). */
export const MIN_TARGET_PX = 24;
/** Safari on iPhone zooms in on fields with smaller text. */
export const MIN_INPUT_FONT_PX = 16;
/** Rule of thumb, not a standard; reported as a hint. */
export const MIN_TEXT_PX = 12;
/** WCAG 2.2 AA, 1.4.4: text must be zoomable to 200%. */
const MIN_ZOOM_ALLOWED = 2;

/** Elements listed and outlined per kind; totals are still reported. */
export const MAX_ITEMS_PER_KIND = 20;
export const MAX_DETAIL_LENGTH = 20;

/** In display order. `page` kinds concern the page itself, not elements in it. */
const KINDS = {
  'viewport-missing': { title: 'No viewport tag: phones show a shrunken desktop page', page: true, hint: false },
  'viewport-fixed': { title: 'Page width is fixed instead of following the device', page: true, hint: false },
  'zoom-blocked': { title: 'Zooming in is blocked or limited', page: true, hint: false },
  'tap-target': { title: `Tap targets under ${MIN_TARGET_PX}×${MIN_TARGET_PX}px and too close together`, page: false, hint: false },
  'input-zoom': { title: `iPhones zoom in on these fields (text under ${MIN_INPUT_FONT_PX}px)`, page: false, hint: false },
  'small-text': { title: `Hint: text under ${MIN_TEXT_PX}px`, page: false, hint: true },
} as const;

export type MobileIssueKind = keyof typeof KINDS;

export interface MobileIssueItem {
  /** Short description of the element, or the offending setting. */
  label: string;
  /** Measurement, e.g. `40×18px`; may be empty. */
  detail: string;
}

export interface MobileIssue {
  kind: MobileIssueKind;
  /** Number found, which can exceed items.length. */
  total: number;
  items: MobileIssueItem[];
}

/** Phones and tablets differ in a few checks; desktops are not checked. */
export type MobileCheckMode = 'off' | 'phone' | 'tablet';

export function isMobileCheckMode(value: unknown): value is MobileCheckMode {
  return value === 'off' || value === 'phone' || value === 'tablet';
}

/** Problems in the page's viewport tag; `content` is null when there is none. */
export function checkViewport(content: string | null): MobileIssue[] {
  if (content === null) return [{ kind: 'viewport-missing', total: 1, items: [] }];
  const issues: MobileIssue[] = [];
  const add = (kind: MobileIssueKind, label: string): void => {
    issues.push({ kind, total: 1, items: [{ label: label.slice(0, MAX_LABEL_LENGTH), detail: '' }] });
  };

  // Browsers accept commas, semicolons and spaces between settings.
  const settings = new Map<string, string>();
  for (const part of content.toLowerCase().replace(/\s*=\s*/g, '=').split(/[,;\s]+/)) {
    const [name, value] = part.split('=');
    if (name && value) settings.set(name, value);
  }

  const width = settings.get('width');
  const pixels = Number.parseFloat(width ?? '');
  if (width !== undefined && pixels > 0) add('viewport-fixed', `width=${width}`);
  // initial-scale alone also makes the page follow the device width.
  else if (width !== 'device-width' && !settings.has('initial-scale')) issues.push({ kind: 'viewport-missing', total: 1, items: [] });

  const scalable = settings.get('user-scalable');
  const maxScale = settings.get('maximum-scale');
  const maxScaleValue = Number.parseFloat(maxScale ?? '');
  if (scalable === 'no' || Math.abs(Number.parseFloat(scalable ?? '')) < 1) add('zoom-blocked', `user-scalable=${scalable}`);
  else if (maxScaleValue >= 0 && maxScaleValue < MIN_ZOOM_ALLOWED) add('zoom-blocked', `maximum-scale=${maxScale}`);
  return issues;
}

export interface TargetBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function isSmallTarget({ width, height }: TargetBox): boolean {
  // Layout produces fractions such as 23.99.
  return width < MIN_TARGET_PX - 0.5 || height < MIN_TARGET_PX - 0.5;
}

/**
 * Indexes of targets that are too small AND too close to another one. As in
 * WCAG 2.5.8, a small target passes when a 24px circle on its centre touches
 * neither another target nor another small target's circle.
 * `ignorePair` skips targets that do the same thing or contain each other.
 */
export function findCrowdedTargets(
  boxes: readonly TargetBox[],
  ignorePair: (a: number, b: number) => boolean = () => false,
): number[] {
  const radius = MIN_TARGET_PX / 2;
  const targets = boxes.map((box) => ({
    box,
    small: isSmallTarget(box),
    x: box.left + box.width / 2,
    y: box.top + box.height / 2,
  }));
  const crowded: number[] = [];
  targets.forEach((target, index) => {
    if (!target.small) return;
    const isClose = targets.some((other, otherIndex) => {
      if (otherIndex === index) return false;
      // Distance from the centre to the nearest point of the other target.
      const dx = Math.max(other.box.left - target.x, 0, target.x - other.box.left - other.box.width);
      const dy = Math.max(other.box.top - target.y, 0, target.y - other.box.top - other.box.height);
      const touches =
        Math.hypot(dx, dy) < radius ||
        (other.small && Math.hypot(other.x - target.x, other.y - target.y) < MIN_TARGET_PX);
      return touches && !ignorePair(index, otherIndex);
    });
    if (isClose) crowded.push(index);
  });
  return crowded;
}

/** `a “Log in”`: the visible text says more than classes when there is any. */
export function nameElement(tag: string, text: string, fallback: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return fallback;
  const label = `${tag.toLowerCase()} “${clean}”`;
  return label.length > MAX_LABEL_LENGTH ? `${label.slice(0, MAX_LABEL_LENGTH - 2)}…”` : label;
}

/** What a device card shows for a report; null = the page has not reported yet. */
export function mobileContent(issues: readonly MobileIssue[] | null): ResultsContent {
  if (!issues) return { summary: 'Waiting for the page…', tone: 'neutral', rows: [] };
  let problems = 0;
  let hints = 0;
  let revealIndex = 0;
  const rows: ResultsRow[] = [];
  for (const { kind, total, items } of issues) {
    if (KINDS[kind].hint) hints += total;
    else problems += total;
    rows.push({ type: 'heading', text: KINDS[kind].title });
    for (const { label, detail } of items) {
      rows.push({ type: 'item', label, detail, revealIndex: KINDS[kind].page ? null : revealIndex++ });
    }
    if (items.length > 0 && total > items.length) rows.push({ type: 'more', count: total - items.length });
  }
  const hintText = `${hints} ${hints === 1 ? 'hint' : 'hints'}`;
  const problemText = problems === 0 ? 'No mobile problems' : `${problems} mobile ${problems === 1 ? 'problem' : 'problems'}`;
  return {
    summary: hints > 0 ? `${problemText}, ${hintText}` : problemText,
    tone: problems > 0 ? 'warning' : 'neutral',
    rows,
  };
}

export function isMobileIssueList(value: unknown): value is MobileIssue[] {
  if (!Array.isArray(value) || value.length > Object.keys(KINDS).length) return false;
  return value.every((entry: unknown) => {
    if (typeof entry !== 'object' || entry === null) return false;
    const { kind, total, items } = entry as Record<string, unknown>;
    return (
      typeof kind === 'string' &&
      Object.hasOwn(KINDS, kind) &&
      Number.isInteger(total) &&
      (total as number) >= 0 &&
      Array.isArray(items) &&
      items.length <= MAX_ITEMS_PER_KIND &&
      items.every(
        (item: unknown) =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as MobileIssueItem).label === 'string' &&
          (item as MobileIssueItem).label.length <= MAX_LABEL_LENGTH &&
          typeof (item as MobileIssueItem).detail === 'string' &&
          (item as MobileIssueItem).detail.length <= MAX_DETAIL_LENGTH,
      )
    );
  });
}
