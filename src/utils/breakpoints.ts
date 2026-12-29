/**
 * Pure breakpoint logic: finds the widths where a page's CSS changes layout.
 * Rule lists are typed structurally, so this works on live stylesheets in a
 * frame, on parsed text in the viewer, and on plain objects in tests.
 */

import { MAX_DEVICE_SIZE, MIN_DEVICE_SIZE } from './device';

export interface Breakpoint {
  /** First whole-pixel width of the new layout; the old one ends at width - 1. */
  width: number;
  /** How many media conditions change at this width. */
  count: number;
}

export interface BreakpointReport {
  breakpoints: Breakpoint[];
  /** Stylesheets from other sites, which the frame itself may not read. */
  blockedSheets: string[];
}

export const MAX_BREAKPOINTS = 200;
export const MAX_BLOCKED_SHEETS = 20;
const MAX_URL_LENGTH = 2048;

/** Media queries resolve em and rem against the browser default, not the page. */
const PX_PER_EM = 16;
const LENGTH = String.raw`(\d*\.?\d+)(px|r?em)`;
const PREFIXED_RE = new RegExp(String.raw`\b(min|max)-width\s*:\s*${LENGTH}`, 'gi');
const WIDTH_FIRST_RE = new RegExp(String.raw`(?<![-\w])width\s*(<=|>=|<|>|=|:)\s*${LENGTH}`, 'gi');
const LENGTH_FIRST_RE = new RegExp(String.raw`${LENGTH}\s*(<=|>=|<|>|=)\s*width(?![-\w])`, 'gi');
const NOT_SCREEN_RE = /^\s*(only\s+)?(print|speech)\b/i;
const FLIPPED: Record<string, string> = { '<': '>', '>': '<', '<=': '>=', '>=': '<=', '=': '=' };

function toPx(value: string, unit: string): number {
  return Number(value) * (unit.toLowerCase() === 'px' ? 1 : PX_PER_EM);
}

/** First whole pixel on the far side of the edge described by `width <op> px`. */
function edgesFor(operator: string, px: number): number[] {
  switch (operator) {
    case '>=':
    case '<':
      return [Math.ceil(px)];
    case '>':
    case '<=':
      return [Math.floor(px) + 1];
    default: // an exact width starts and ends its own layout
      return Number.isInteger(px) ? [px, px + 1] : [];
  }
}

/** Widths at which a media query list starts or stops matching on screens. */
export function parseMediaWidths(mediaText: string): number[] {
  const widths: number[] = [];
  for (const query of mediaText.split(',')) {
    if (NOT_SCREEN_RE.test(query)) continue;
    for (const [, side, value, unit] of query.matchAll(PREFIXED_RE)) {
      widths.push(...edgesFor(side?.toLowerCase() === 'min' ? '>=' : '<=', toPx(value ?? '', unit ?? '')));
    }
    for (const [, operator, value, unit] of query.matchAll(WIDTH_FIRST_RE)) {
      widths.push(...edgesFor(operator ?? '', toPx(value ?? '', unit ?? '')));
    }
    for (const [, value, unit, operator] of query.matchAll(LENGTH_FIRST_RE)) {
      widths.push(...edgesFor(FLIPPED[operator ?? ''] ?? '', toPx(value ?? '', unit ?? '')));
    }
  }
  // Both sides of the edge must be sizes a device can have.
  return widths.filter((width) => width > MIN_DEVICE_SIZE && width <= MAX_DEVICE_SIZE);
}

export interface SheetLike {
  readonly href?: string | null;
  readonly disabled?: boolean;
  readonly media?: { readonly mediaText: string };
  /** Throws for stylesheets of another origin. */
  readonly cssRules: ArrayLike<RuleLike>;
}

export interface RuleLike {
  /** On every CSS rule; the fields below depend on the kind of rule. */
  readonly cssText?: string;
  /** @media and @import rules. */
  readonly media?: { readonly mediaText: string };
  /** Grouping rules, and style rules with nested CSS. */
  readonly cssRules?: ArrayLike<RuleLike>;
  /** @import rules. */
  readonly styleSheet?: SheetLike | null;
}

/** Collects breakpoints from stylesheets, following @import and nested rules. */
export function collectBreakpoints(sheets: Iterable<SheetLike>): BreakpointReport {
  const counts = new Map<number, number>();
  const blocked = new Set<string>();
  const seen = new Set<SheetLike>();

  const addMedia = (media: { readonly mediaText: string } | undefined): void => {
    if (!media?.mediaText) return;
    for (const width of new Set(parseMediaWidths(media.mediaText))) counts.set(width, (counts.get(width) ?? 0) + 1);
  };
  const visitRules = (rules: ArrayLike<RuleLike>): void => {
    for (let i = 0; i < rules.length; i++) {
      const rule = rules[i];
      if (!rule) continue;
      addMedia(rule.media);
      if (rule.styleSheet) visitSheet(rule.styleSheet, false);
      if (rule.cssRules?.length) visitRules(rule.cssRules);
    }
  };
  /** An imported sheet shares its media list with the @import rule: count it once. */
  const visitSheet = (sheet: SheetLike, countMedia: boolean): void => {
    if (seen.has(sheet) || sheet.disabled) return;
    seen.add(sheet);
    if (countMedia) addMedia(sheet.media);
    let rules: ArrayLike<RuleLike>;
    try {
      rules = sheet.cssRules;
    } catch {
      if (sheet.href && sheet.href.length <= MAX_URL_LENGTH) blocked.add(sheet.href);
      return;
    }
    visitRules(rules);
  };

  for (const sheet of sheets) visitSheet(sheet, true);
  return {
    breakpoints: mostUsed([...counts].map(([width, count]) => ({ width, count })), MAX_BREAKPOINTS),
    blockedSheets: [...blocked].slice(0, MAX_BLOCKED_SHEETS),
  };
}

/** The `limit` most used breakpoints, in width order. */
export function mostUsed(breakpoints: readonly Breakpoint[], limit: number): Breakpoint[] {
  return [...breakpoints]
    .sort((a, b) => b.count - a.count || a.width - b.width)
    .slice(0, limit)
    .sort((a, b) => a.width - b.width);
}

/**
 * Groups breakpoints one pixel apart, so shared widths are not listed twice.
 * They are common: `max-width: 640px` changes at 641, `min-width: 640px` at 640.
 */
export function groupAdjacent(breakpoints: readonly Breakpoint[]): Breakpoint[][] {
  const groups: Breakpoint[][] = [];
  for (const breakpoint of breakpoints) {
    const group = groups.at(-1);
    if (group?.at(-1)?.width === breakpoint.width - 1) group.push(breakpoint);
    else groups.push([breakpoint]);
  }
  return groups;
}

/** Adds up lists that describe different stylesheets of one page. */
export function sumBreakpoints(lists: Iterable<readonly Breakpoint[]>): Breakpoint[] {
  return combine(lists, (a, b) => a + b);
}

/** Merges lists from several devices showing the same page, without double counting. */
export function unionBreakpoints(lists: Iterable<readonly Breakpoint[]>): Breakpoint[] {
  return combine(lists, Math.max);
}

function combine(lists: Iterable<readonly Breakpoint[]>, merge: (a: number, b: number) => number): Breakpoint[] {
  const counts = new Map<number, number>();
  for (const list of lists) {
    for (const { width, count } of list) counts.set(width, merge(counts.get(width) ?? 0, count));
  }
  return [...counts].map(([width, count]) => ({ width, count })).sort((a, b) => a.width - b.width);
}

const PRIVATE_HOST_RE =
  /^(localhost|.*\.(localhost|local|internal)|127\..*|10\..*|192\.168\..*|169\.254\..*|172\.(1[6-9]|2\d|3[01])\..*|0\.0\.0\.0|\[.*\])$/i;

/**
 * Whether the viewer may fetch a stylesheet a frame could not read. Frame
 * messages can be forged by the page, so a public page must not be able to
 * point the extension at the user's own network.
 */
export function mayFetchSheet(sheetUrl: string, pageUrl: string): boolean {
  try {
    const sheet = new URL(sheetUrl);
    const page = new URL(pageUrl);
    if (sheet.protocol !== 'https:' && sheet.protocol !== 'http:') return false;
    return !PRIVATE_HOST_RE.test(sheet.hostname) || PRIVATE_HOST_RE.test(page.hostname);
  } catch {
    return false;
  }
}

export function isBreakpointReport(value: Record<string, unknown>): boolean {
  const { breakpoints, blockedSheets } = value;
  return (
    Array.isArray(breakpoints) &&
    breakpoints.length <= MAX_BREAKPOINTS &&
    breakpoints.every((item: unknown) => {
      if (typeof item !== 'object' || item === null) return false;
      const { width, count } = item as Record<string, unknown>;
      return (
        Number.isInteger(width) &&
        (width as number) > MIN_DEVICE_SIZE &&
        (width as number) <= MAX_DEVICE_SIZE &&
        Number.isInteger(count) &&
        (count as number) > 0
      );
    }) &&
    Array.isArray(blockedSheets) &&
    blockedSheets.length <= MAX_BLOCKED_SHEETS &&
    blockedSheets.every((url: unknown) => typeof url === 'string' && url.length <= MAX_URL_LENGTH)
  );
}
