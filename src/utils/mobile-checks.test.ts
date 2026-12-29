import { describe, expect, it } from 'vitest';
import { checkViewport, findCrowdedTargets, mobileContent, nameElement } from './mobile-checks';

const kinds = (content: string | null) => checkViewport(content).map(({ kind }) => kind);

describe('checkViewport', () => {
  it('accepts the usual tags', () => {
    expect(kinds('width=device-width, initial-scale=1')).toEqual([]);
    expect(kinds('WIDTH = device-width; initial-scale=1.0')).toEqual([]);
    expect(kinds('initial-scale=1')).toEqual([]);
    expect(kinds('width=device-width, maximum-scale=5, user-scalable=yes')).toEqual([]);
  });

  it('finds missing and fixed widths', () => {
    expect(kinds(null)).toEqual(['viewport-missing']);
    expect(kinds('')).toEqual(['viewport-missing']);
    expect(kinds('viewport-fit=cover')).toEqual(['viewport-missing']);
    expect(checkViewport('width=1024')).toEqual([
      { kind: 'viewport-fixed', total: 1, items: [{ label: 'width=1024', detail: '' }] },
    ]);
  });

  it('finds blocked zoom once', () => {
    expect(kinds('width=device-width, user-scalable=no')).toEqual(['zoom-blocked']);
    expect(kinds('width=device-width, user-scalable=0, maximum-scale=1')).toEqual(['zoom-blocked']);
    expect(kinds('width=device-width, maximum-scale=1.0')).toEqual(['zoom-blocked']);
    expect(kinds('width=device-width, maximum-scale=2')).toEqual([]);
  });
});

describe('findCrowdedTargets', () => {
  const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height });

  it('passes small targets with space around them', () => {
    expect(findCrowdedTargets([box(0, 0, 16, 16), box(24, 0, 16, 16)])).toEqual([]);
    expect(findCrowdedTargets([box(0, 0, 10, 10)])).toEqual([]);
  });

  it('reports small targets that are too close to any other', () => {
    expect(findCrowdedTargets([box(0, 0, 16, 16), box(20, 0, 16, 16)])).toEqual([0, 1]);
    // Only the small one is at fault next to a big one.
    expect(findCrowdedTargets([box(0, 0, 100, 16), box(0, 18, 100, 40)])).toEqual([0]);
  });

  it('never reports big enough targets', () => {
    expect(findCrowdedTargets([box(0, 0, 24, 24), box(24, 0, 24, 23.9)])).toEqual([]);
  });

  it('skips pairs that belong together', () => {
    expect(findCrowdedTargets([box(0, 0, 16, 16), box(17, 0, 90, 16)], () => true)).toEqual([]);
  });
});

describe('nameElement', () => {
  it('prefers visible text and stays short', () => {
    expect(nameElement('A', '  Log \n in ', 'a.x')).toBe('a “Log in”');
    expect(nameElement('A', ' ', 'a.x')).toBe('a.x');
    expect(nameElement('A', 'w'.repeat(100), 'a')).toHaveLength(60);
  });
});

describe('mobileContent', () => {
  it('counts problems and hints apart, and numbers only elements', () => {
    const item = { label: 'x', detail: '' };
    const content = mobileContent([
      { kind: 'zoom-blocked', total: 1, items: [item] },
      { kind: 'tap-target', total: 5, items: [item, item] },
      { kind: 'small-text', total: 1, items: [item] },
    ]);
    expect(content.summary).toBe('6 mobile problems, 1 hint');
    expect(content.tone).toBe('warning');
    expect(content.rows.flatMap((row) => (row.type === 'item' ? [row.revealIndex] : []))).toEqual([null, 0, 1, 2]);
    expect(content.rows).toContainEqual({ type: 'more', count: 3 });
  });

  it('describes a clean page', () => {
    expect(mobileContent([])).toEqual({ summary: 'No mobile problems', tone: 'neutral', rows: [] });
  });
});
