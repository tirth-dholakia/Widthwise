import { describe, expect, it } from 'vitest';
import {
  describeElement,
  isOverflowResult,
  MAX_OVERFLOW_ITEMS,
  overflowPast,
  summarizeOverflow,
  viewportEdges,
} from './overflow';

const phone = { innerWidth: 390, clientWidth: 375, overlayScrollbars: true, rtl: false };

describe('viewportEdges + overflowPast', () => {
  it('lets 100vw elements pass on devices with overlay scrollbars', () => {
    expect(overflowPast({ left: 0, right: 390 }, viewportEdges(phone))).toBe(0);
    expect(overflowPast({ left: 0, right: 500 }, viewportEdges(phone))).toBe(110);
  });

  it('reports 100vw elements where the scrollbar takes space', () => {
    expect(overflowPast({ left: 0, right: 390 }, viewportEdges({ ...phone, overlayScrollbars: false }))).toBe(15);
  });

  it('ignores the side that cannot scroll and sub-pixel noise', () => {
    expect(overflowPast({ left: -200, right: 100 }, viewportEdges(phone))).toBe(0);
    expect(overflowPast({ left: 0, right: 390.9 }, viewportEdges(phone))).toBe(0);
  });

  it('measures the left side on right-to-left pages', () => {
    const edges = viewportEdges({ ...phone, rtl: true });
    expect(overflowPast({ left: -115, right: 375 }, edges)).toBe(100);
    expect(overflowPast({ left: 0, right: 900 }, edges)).toBe(0);
  });
});

describe('describeElement', () => {
  it('builds a short selector-like label', () => {
    expect(describeElement('DIV', 'hero', ['a', 'b', 'c', 'd'])).toBe('div#hero.a.b.c');
    expect(describeElement('IMG', '', [])).toBe('img');
    expect(describeElement('DIV', 'x'.repeat(200), []).length).toBe(60);
  });
});

describe('summarizeOverflow', () => {
  it('covers clean, found and unknown-cause pages', () => {
    expect(summarizeOverflow({ pagePx: 0, total: 0, items: [] })).toBe('No sideways scrolling');
    expect(summarizeOverflow({ pagePx: 12, total: 1, items: [] })).toBe('1 overflow, page is 12px too wide');
    expect(summarizeOverflow({ pagePx: 12, total: 3, items: [] })).toBe('3 overflows, page is 12px too wide');
    expect(summarizeOverflow({ pagePx: 12, total: 0, items: [] })).toBe('Cause not found, page is 12px too wide');
  });
});

describe('isOverflowResult', () => {
  const item = { label: 'div', px: 5 };

  it('accepts valid and rejects malformed or oversized results', () => {
    expect(isOverflowResult({ pagePx: 5, total: 1, items: [item] })).toBe(true);
    expect(isOverflowResult({ pagePx: '5', total: 1, items: [item] })).toBe(false);
    expect(isOverflowResult({ pagePx: 5, total: 1, items: [{ label: 'div' }] })).toBe(false);
    expect(isOverflowResult({ pagePx: 5, total: 1, items: [{ label: 'x'.repeat(61), px: 1 }] })).toBe(false);
    expect(isOverflowResult({ pagePx: 5, total: 99, items: Array(MAX_OVERFLOW_ITEMS + 1).fill(item) })).toBe(false);
  });
});
