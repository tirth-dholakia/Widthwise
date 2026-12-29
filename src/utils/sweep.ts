/**
 * Width sweep: finds the exact width ranges in which a page scrolls sideways.
 * Pure control flow; the viewer supplies `measure`, which resizes a real frame.
 */

export const SWEEP_MIN_WIDTH = 320;
export const SWEEP_MAX_WIDTH = 1440;
/** Overflow that only exists between two samples closer than this can be missed. */
export const SWEEP_STEP = 10;

export interface SweepMeasurement {
  /** How far the page scrolls sideways, px; 0 = fine. */
  pagePx: number;
  /** Element reaching out furthest; '' when unknown. */
  cause: string;
}

export interface OverflowRange {
  /** First and last width with overflow, inclusive. */
  from: number;
  to: number;
  /** Width where the overflow is largest, with its size and cause. */
  worstWidth: number;
  worstPx: number;
  cause: string;
}

export interface SweepOptions {
  measure(width: number): Promise<SweepMeasurement>;
  /** Known breakpoints: both sides are always measured, as layouts jump there. */
  breakpoints?: readonly number[];
  min?: number;
  max?: number;
  step?: number;
  signal?: AbortSignal;
}

/** Widths of the first pass, ascending. */
export function planSweep(min: number, max: number, step: number, breakpoints: readonly number[]): number[] {
  const widths = new Set([max]);
  for (let width = min; width < max; width += step) widths.add(width);
  for (const breakpoint of breakpoints) widths.add(breakpoint - 1).add(breakpoint);
  return [...widths].filter((width) => width >= min && width <= max).sort((a, b) => a - b);
}

/** Rejects with the signal's reason when aborted. */
export async function sweepWidths(options: SweepOptions): Promise<OverflowRange[]> {
  const { measure, breakpoints = [], min = SWEEP_MIN_WIDTH, max = SWEEP_MAX_WIDTH, step = SWEEP_STEP, signal } = options;
  const results = new Map<number, SweepMeasurement>();

  const isBroken = async (width: number): Promise<boolean> => {
    signal?.throwIfAborted();
    const result = await measure(width);
    signal?.throwIfAborted();
    results.set(width, result);
    return result.pagePx > 0;
  };

  const plan = planSweep(min, max, step, breakpoints);
  const broken: boolean[] = [];
  for (const width of plan) broken.push(await isBroken(width));

  // Narrow every change between two samples down to a single pixel.
  for (let i = 1; i < plan.length; i++) {
    if (broken[i] === broken[i - 1]) continue;
    let low = plan[i - 1] ?? min;
    let high = plan[i] ?? max;
    while (high - low > 1) {
      const middle = Math.floor((low + high) / 2);
      if ((await isBroken(middle)) === broken[i]) high = middle;
      else low = middle;
    }
  }
  return toRanges(results);
}

/** Joins neighbouring broken widths; a measured good width ends a range. */
function toRanges(results: ReadonlyMap<number, SweepMeasurement>): OverflowRange[] {
  const ranges: OverflowRange[] = [];
  let current: OverflowRange | null = null;
  for (const [width, { pagePx, cause }] of [...results].sort(([a], [b]) => a - b)) {
    if (pagePx <= 0) {
      current = null;
      continue;
    }
    if (!current) {
      current = { from: width, to: width, worstWidth: width, worstPx: pagePx, cause };
      ranges.push(current);
      continue;
    }
    current.to = width;
    if (pagePx > current.worstPx) Object.assign(current, { worstWidth: width, worstPx: pagePx, cause });
  }
  return ranges;
}
