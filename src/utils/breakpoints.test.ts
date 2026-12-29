import { describe, expect, it } from 'vitest';
import {
  collectBreakpoints,
  groupAdjacent,
  isBreakpointReport,
  mayFetchSheet,
  mostUsed,
  parseMediaWidths,
  sumBreakpoints,
  unionBreakpoints,
  type SheetLike,
} from './breakpoints';

describe('parseMediaWidths', () => {
  it('puts both sides of one breakpoint at the same width', () => {
    for (const query of [
      '(min-width: 768px)',
      '(max-width: 767px)',
      '(max-width: 767.98px)',
      'screen and (min-width: 48em)',
      '(min-width:48rem)',
      '(width >= 768px)',
      '(width < 768px)',
      '(width > 767px)',
      '(768px <= width)',
      'not all and (min-width: 768px)',
    ]) {
      expect(parseMediaWidths(query), query).toEqual([768]);
    }
    expect(parseMediaWidths('(max-width: 768px)')).toEqual([769]);
  });

  it('reads ranges, lists and exact widths', () => {
    expect(parseMediaWidths('(min-width: 600px) and (max-width: 899px)')).toEqual([600, 900]);
    expect(parseMediaWidths('(400px <= width <= 700px)').sort()).toEqual([400, 701]);
    expect(parseMediaWidths('(min-width: 600px), (min-width: 900px)')).toEqual([600, 900]);
    expect(parseMediaWidths('(width: 500px)')).toEqual([500, 501]);
  });

  it('ignores print, other features and impossible sizes', () => {
    expect(parseMediaWidths('print and (min-width: 600px)')).toEqual([]);
    expect(parseMediaWidths('(min-device-width: 600px)')).toEqual([]);
    expect(parseMediaWidths('(max-height: 600px) and (prefers-color-scheme: dark)')).toEqual([]);
    expect(parseMediaWidths('(min-width: 0px), (min-width: 9999px)')).toEqual([]);
  });
});

describe('collectBreakpoints', () => {
  const media = (mediaText: string) => ({ mediaText });

  it('follows nested rules and imports, and reports unreadable sheets', () => {
    const blocked = {
      href: 'https://cdn.example/x.css',
      get cssRules(): never {
        throw new Error('SecurityError');
      },
    };
    const imported: SheetLike = { media: media('(min-width: 900px)'), cssRules: [{ media: media('(min-width: 600px)') }] };
    const sheets: SheetLike[] = [
      {
        media: media('(min-width: 1200px)'),
        cssRules: [
          { media: media('(min-width: 600px)'), cssRules: [{ cssRules: [{ media: media('(max-width: 599px)') }] }] },
          { media: media('(min-width: 900px)'), styleSheet: imported },
        ],
      },
      blocked,
      { disabled: true, cssRules: [{ media: media('(min-width: 333px)') }] },
    ];
    expect(collectBreakpoints(sheets)).toEqual({
      breakpoints: [
        { width: 600, count: 3 },
        { width: 900, count: 1 },
        { width: 1200, count: 1 },
      ],
      blockedSheets: ['https://cdn.example/x.css'],
    });
  });
});

describe('merging', () => {
  const a = [{ width: 600, count: 2 }];
  const b = [{ width: 600, count: 5 }, { width: 400, count: 1 }];

  it('sums sheets, but does not double count devices', () => {
    expect(sumBreakpoints([a, b])).toEqual([{ width: 400, count: 1 }, { width: 600, count: 7 }]);
    expect(unionBreakpoints([a, b])).toEqual([{ width: 400, count: 1 }, { width: 600, count: 5 }]);
  });

  it('groups breakpoints one pixel apart', () => {
    const list = [600, 601, 602, 640, 900, 901].map((width) => ({ width, count: 1 }));
    expect(groupAdjacent(list).map((group) => group.map(({ width }) => width))).toEqual([[600, 601, 602], [640], [900, 901]]);
  });

  it('keeps the most used ones in width order', () => {
    const list = [{ width: 300, count: 1 }, { width: 600, count: 9 }, { width: 900, count: 4 }];
    expect(mostUsed(list, 2).map(({ width }) => width)).toEqual([600, 900]);
  });
});

describe('mayFetchSheet', () => {
  it('never lets a public page reach the local network', () => {
    expect(mayFetchSheet('https://cdn.example/a.css', 'https://shop.example/')).toBe(true);
    for (const host of ['localhost:3000', '127.0.0.1', '192.168.1.1', '10.0.0.1', '172.16.0.1', '[::1]', 'nas.local']) {
      expect(mayFetchSheet(`http://${host}/a.css`, 'https://shop.example/'), host).toBe(false);
    }
    expect(mayFetchSheet('http://localhost:5173/a.css', 'http://localhost:3000/')).toBe(true);
    expect(mayFetchSheet('file:///c:/a.css', 'http://localhost:3000/')).toBe(false);
    expect(mayFetchSheet('nope', 'https://shop.example/')).toBe(false);
  });
});

describe('isBreakpointReport', () => {
  it('rejects malformed reports', () => {
    const ok = { breakpoints: [{ width: 600, count: 1 }], blockedSheets: ['https://a/b.css'] };
    expect(isBreakpointReport(ok)).toBe(true);
    expect(isBreakpointReport({ ...ok, breakpoints: [{ width: 9, count: 1 }] })).toBe(false);
    expect(isBreakpointReport({ ...ok, breakpoints: [null] })).toBe(false);
    expect(isBreakpointReport({ ...ok, blockedSheets: [1] })).toBe(false);
    expect(isBreakpointReport({ breakpoints: [] })).toBe(false);
  });
});
