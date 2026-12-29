import { describe, expect, it } from 'vitest';
import { normalizeSettings } from '../src/utils/settings';

describe('normalizeSettings', () => {
  it('returns Phase 2 defaults for empty/missing storage', () => {
    expect(normalizeSettings(null)).toEqual({
      layout: 'row',
      zoom: 1,
      theme: 'light',
      syncScroll: true,
      syncNav: true,
      mobileUa: false,
      findOverflow: false,
      showBreakpoints: false,
      mobileChecks: false,
    });
    expect(normalizeSettings(undefined)).toEqual(normalizeSettings(null));
    expect(normalizeSettings('junk')).toEqual(normalizeSettings(null));
  });

  it('keeps Phase 1 settings and defaults the new flags', () => {
    expect(normalizeSettings({ layout: 'wrap', zoom: 0.5, theme: 'dark' })).toEqual({
      layout: 'wrap',
      zoom: 0.5,
      theme: 'dark',
      syncScroll: true,
      syncNav: true,
      mobileUa: false,
      findOverflow: false,
      showBreakpoints: false,
      mobileChecks: false,
    });
  });

  it('respects persisted Phase 2 flags', () => {
    const settings = normalizeSettings({ syncScroll: false, syncNav: false, mobileUa: true });
    expect(settings.syncScroll).toBe(false);
    expect(settings.syncNav).toBe(false);
    expect(settings.mobileUa).toBe(true);
    expect(normalizeSettings({ findOverflow: true }).findOverflow).toBe(true);
    expect(normalizeSettings({ showBreakpoints: true }).showBreakpoints).toBe(true);
    expect(normalizeSettings({ mobileChecks: true }).mobileChecks).toBe(true);
  });

  it('repairs corrupt values field by field', () => {
    const settings = normalizeSettings({
      zoom: 9,
      layout: 'grid',
      theme: 'blue',
      syncScroll: 'yes',
      syncNav: 0,
      mobileUa: 1,
    });
    expect(settings.zoom).toBe(1);
    expect(settings.layout).toBe('row');
    expect(settings.theme).toBe('light');
    expect(settings.syncScroll).toBe(true);
    expect(settings.syncNav).toBe(true);
    expect(settings.mobileUa).toBe(false);
  });
});
