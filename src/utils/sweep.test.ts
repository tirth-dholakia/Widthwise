import { describe, expect, it } from 'vitest';
import { planSweep, sweepWidths } from './sweep';

/** A fake page: an element of `content` px that only exists between two widths. */
function page(parts: Array<{ content: number; from?: number; to?: number; cause: string }>) {
  const measured: number[] = [];
  return {
    measured,
    measure: async (width: number) => {
      measured.push(width);
      let worst = { pagePx: 0, cause: '' };
      for (const { content, from = 0, to = Infinity, cause } of parts) {
        const px = width >= from && width <= to ? content - width : 0;
        if (px > worst.pagePx) worst = { pagePx: px, cause };
      }
      return worst;
    },
  };
}

describe('planSweep', () => {
  it('covers the range, its ends and both sides of breakpoints', () => {
    expect(planSweep(320, 345, 10, [335, 340, 9999])).toEqual([320, 330, 334, 335, 339, 340, 345]);
  });
});

describe('sweepWidths', () => {
  it('finds exact edges between samples', async () => {
    const { measure } = page([{ content: 743, cause: 'table' }]);
    expect(await sweepWidths({ measure })).toEqual([
      { from: 320, to: 742, worstWidth: 320, worstPx: 423, cause: 'table' },
    ]);
  });

  it('separates ranges and keeps the worst width and cause of each', async () => {
    const { measure } = page([
      { content: 400, cause: 'nav' },
      { content: 912, from: 768, cause: 'grid' },
    ]);
    expect(await sweepWidths({ measure, breakpoints: [768] })).toEqual([
      { from: 320, to: 399, worstWidth: 320, worstPx: 80, cause: 'nav' },
      { from: 768, to: 911, worstWidth: 768, worstPx: 144, cause: 'grid' },
    ]);
  });

  it('catches overflow narrower than a step when a breakpoint starts it', async () => {
    const { measure } = page([{ content: 772, from: 768, cause: 'grid' }]);
    const [range] = await sweepWidths({ measure, breakpoints: [768] });
    expect(range).toMatchObject({ from: 768, to: 771 });
  });

  it('reports nothing for a clean page, in few measurements', async () => {
    const { measure, measured } = page([]);
    expect(await sweepWidths({ measure })).toEqual([]);
    expect(measured.length).toBe(113);
  });

  it('stops as soon as it is aborted', async () => {
    const controller = new AbortController();
    let count = 0;
    const measure = async () => {
      if (++count === 5) controller.abort(new Error('stopped'));
      return { pagePx: 0, cause: '' };
    };
    await expect(sweepWidths({ measure, signal: controller.signal })).rejects.toThrow('stopped');
    expect(count).toBe(5);
  });
});
