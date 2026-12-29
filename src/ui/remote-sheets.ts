/**
 * Breakpoints of stylesheets hosted on another site than the page, such as a
 * CDN. A frame may not read those, but the viewer's host permission allows
 * fetching them. Only widths are kept; nothing is sent back to the page.
 */

import { collectBreakpoints, type Breakpoint } from '../utils/breakpoints';

const MAX_SHEET_LENGTH = 5_000_000;
const FETCH_TIMEOUT_MS = 10_000;

const cache = new Map<string, Promise<Breakpoint[] | null>>();

async function load(url: string): Promise<Breakpoint[] | null> {
  try {
    const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!response.ok || !response.headers.get('content-type')?.includes('css')) return null;
    const text = await response.text();
    if (text.length > MAX_SHEET_LENGTH) return null;
    // Parsed but never applied; constructed sheets load no further resources.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(text);
    return collectBreakpoints([sheet]).breakpoints;
  } catch {
    return null;
  }
}

/** Resolves to null when the stylesheet cannot be read. */
export function loadSheetBreakpoints(url: string): Promise<Breakpoint[] | null> {
  let result = cache.get(url);
  if (!result) {
    result = load(url);
    cache.set(url, result);
  }
  return result;
}

/** Forget fetched stylesheets, so a reload picks up edited CSS. */
export function clearSheetCache(): void {
  cache.clear();
}
