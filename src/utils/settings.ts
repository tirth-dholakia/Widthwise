/** Pure settings normalization — repairs legacy, partial, or corrupt values. */

import type { ViewerSettings } from '../types/device';
import { DEFAULT_SETTINGS } from '../types/device';
import { clampZoom } from './scaling';

/**
 * Merge stored (possibly Phase 1 / corrupt) settings onto defaults.
 * Phase 1 records missing `syncScroll` / `syncNav` / `mobileUa` migrate
 * cleanly to the Phase 2 defaults (true / true / false).
 */
export function normalizeSettings(stored: unknown): ViewerSettings {
  const value =
    typeof stored === 'object' && stored !== null ? (stored as Record<string, unknown>) : {};
  const layout = value.layout === 'row' || value.layout === 'wrap' ? value.layout : DEFAULT_SETTINGS.layout;
  const theme = value.theme === 'light' || value.theme === 'dark' ? value.theme : DEFAULT_SETTINGS.theme;
  return {
    layout,
    zoom: clampZoom(typeof value.zoom === 'number' ? value.zoom : DEFAULT_SETTINGS.zoom),
    theme,
    syncScroll:
      typeof value.syncScroll === 'boolean' ? value.syncScroll : DEFAULT_SETTINGS.syncScroll,
    syncNav: typeof value.syncNav === 'boolean' ? value.syncNav : DEFAULT_SETTINGS.syncNav,
    mobileUa: typeof value.mobileUa === 'boolean' ? value.mobileUa : DEFAULT_SETTINGS.mobileUa,
    findOverflow:
      typeof value.findOverflow === 'boolean' ? value.findOverflow : DEFAULT_SETTINGS.findOverflow,
    showBreakpoints:
      typeof value.showBreakpoints === 'boolean' ? value.showBreakpoints : DEFAULT_SETTINGS.showBreakpoints,
    mobileChecks: typeof value.mobileChecks === 'boolean' ? value.mobileChecks : DEFAULT_SETTINGS.mobileChecks,
  };
}
