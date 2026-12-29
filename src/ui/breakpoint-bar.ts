import type { DevicePreset } from '../types/device';
import { groupAdjacent, mostUsed, type Breakpoint } from '../utils/breakpoints';
import { SWEEP_MAX_WIDTH, SWEEP_MIN_WIDTH, type OverflowRange } from '../utils/sweep';
import { el } from './dom';

/** More than this is noise; the least used ones are left out. */
const MAX_SHOWN = 30;

export type SweepState =
  | { kind: 'idle' }
  | { kind: 'running'; deviceId: string }
  | { kind: 'done'; deviceId: string; ranges: readonly OverflowRange[] };

export interface BreakpointBarState {
  devices: readonly DevicePreset[];
  /** null = still reading the page's stylesheets. */
  breakpoints: readonly Breakpoint[] | null;
  hasPage: boolean;
  /** Stylesheets that could not be read. */
  unreadable: number;
  /** Devices currently away from their saved width. */
  jumpedIds: ReadonlySet<string>;
  sweep: SweepState;
}

export interface BreakpointBarCallbacks {
  onJump(deviceId: string, width: number): void;
  onReset(deviceId: string): void;
  /** Start a sweep, or stop the running one. */
  onSweep(deviceId: string): void;
  onShowRange(deviceId: string, range: OverflowRange): void;
}

export interface BreakpointBar {
  el: HTMLElement;
  setVisible(visible: boolean): void;
  render(state: BreakpointBarState): void;
  selectedDeviceId(): string;
}

/**
 * The page's own breakpoints. Each one is a pair of widths, the last pixel of
 * the old layout and the first of the new one, that resize the chosen device.
 * Also starts width sweeps for that device and lists what they found.
 */
export function createBreakpointBar(callbacks: BreakpointBarCallbacks): BreakpointBar {
  const section = el(
    'section',
    'hidden shrink-0 border-b border-zinc-300 bg-white px-3 text-xs dark:border-zinc-700 dark:bg-zinc-900',
  );
  section.setAttribute('aria-label', 'Page breakpoints');
  const bar = el('div', 'flex h-10 items-center gap-2');

  const pickerLabel = el('label', 'flex shrink-0 items-center gap-2 text-zinc-600 dark:text-zinc-300', 'Device');
  const picker = el('select', 'field max-w-40');
  pickerLabel.append(picker);
  const status = el('p', 'shrink-0 text-zinc-500 dark:text-zinc-400');
  status.setAttribute('role', 'status');
  const pairs = el('div', 'flex h-full min-w-0 items-center gap-2 overflow-x-auto [scrollbar-width:thin]');
  const resetBtn = el('button', 'btn ml-auto', 'Reset width');
  resetBtn.type = 'button';
  resetBtn.addEventListener('click', () => callbacks.onReset(picker.value));
  const sweepBtn = el('button', 'btn');
  sweepBtn.type = 'button';
  sweepBtn.addEventListener('click', () => callbacks.onSweep(picker.value));
  bar.append(pickerLabel, pairs, status, resetBtn, sweepBtn);

  const resultRow = el('div', 'hidden min-h-9 flex-wrap items-center gap-2 border-t border-zinc-200 py-1.5 dark:border-zinc-800');
  const resultText = el('p', 'text-zinc-600 dark:text-zinc-300');
  resultText.setAttribute('role', 'status');
  const rangeList = el('div', 'contents');
  resultRow.append(resultText, rangeList);
  section.append(bar, resultRow);

  let state: BreakpointBarState | null = null;
  let pickerKey = '';
  let pairsKey = '';
  let shownRanges: readonly OverflowRange[] | null = null;
  const widthButtons: Array<{ button: HTMLButtonElement; width: number }> = [];

  function widthButton(width: number, hint: string): HTMLButtonElement {
    const button = el('button', 'width-btn', String(width));
    button.type = 'button';
    button.title = hint;
    button.setAttribute('aria-label', `${width}px, ${hint}`);
    button.addEventListener('click', () => callbacks.onJump(picker.value, width));
    widthButtons.push({ button, width });
    return button;
  }

  /** Rebuilt only when the list changes, so clicking a width keeps keyboard focus. */
  function renderPairs(breakpoints: readonly Breakpoint[]): void {
    const key = breakpoints.map(({ width, count }) => `${width}:${count}`).join();
    if (key === pairsKey) return;
    pairsKey = key;
    widthButtons.length = 0;
    pairs.replaceChildren(
      ...groupAdjacent(breakpoints).map((group) => {
        const pair = el(
          'div',
          'flex shrink-0 divide-x divide-zinc-300 overflow-hidden rounded-sm border border-zinc-300 dark:divide-zinc-700 dark:border-zinc-700',
        );
        const uses = (count: number) => `${count} media ${count === 1 ? 'query' : 'queries'}`;
        const [first] = group;
        if (first) pair.append(widthButton(first.width - 1, `just before the layout changes (${uses(first.count)})`));
        pair.append(
          ...group.map(({ width, count }) => widthButton(width, `just after the layout changes (${uses(count)})`)),
        );
        return pair;
      }),
    );
  }

  function renderPicker(devices: readonly DevicePreset[]): void {
    const key = JSON.stringify(devices.map(({ id, name }) => [id, name]));
    if (key === pickerKey) return;
    pickerKey = key;
    const selected = picker.value;
    picker.replaceChildren(
      ...devices.map(({ id, name }) => {
        const option = el('option', '', name);
        option.value = id;
        return option;
      }),
    );
    if (devices.some(({ id }) => id === selected)) picker.value = selected;
  }

  function statusText({ devices, breakpoints, hasPage, unreadable }: BreakpointBarState): string {
    if (devices.length === 0) return 'Add a device to use breakpoints';
    if (!hasPage) return 'Load a page to see its breakpoints';
    if (breakpoints === null) return 'Reading stylesheets…';
    const notes: string[] = [];
    if (breakpoints.length === 0) notes.push('No width breakpoints found in this page’s CSS');
    if (breakpoints.length > MAX_SHOWN) notes.push(`${MAX_SHOWN} most used of ${breakpoints.length}`);
    if (unreadable > 0) notes.push(`${unreadable} ${unreadable === 1 ? 'stylesheet' : 'stylesheets'} could not be read`);
    return notes.join(' · ');
  }

  function renderSweep({ sweep, devices, hasPage }: BreakpointBarState): void {
    const running = sweep.kind === 'running';
    sweepBtn.textContent = running ? 'Stop sweep' : 'Sweep widths';
    sweepBtn.title = `Resize this device from ${SWEEP_MIN_WIDTH} to ${SWEEP_MAX_WIDTH}px and list where the page scrolls sideways (W)`;
    sweepBtn.classList.toggle('hidden', !hasPage || devices.length === 0);
    resultRow.classList.toggle('hidden', sweep.kind === 'idle');
    resultRow.classList.toggle('flex', sweep.kind !== 'idle');

    const ranges = sweep.kind === 'done' ? sweep.ranges : null;
    if (sweep.kind !== 'idle') {
      const name = devices.find(({ id }) => id === sweep.deviceId)?.name ?? 'Device';
      const span = `${SWEEP_MIN_WIDTH} to ${SWEEP_MAX_WIDTH}px`;
      const text = running
        ? `Sweeping ${name}, ${span}…`
        : ranges?.length
          ? `${name} scrolls sideways at:`
          : `${name} never scrolls sideways from ${span}`;
      // Only on change, so screen readers are not interrupted at every step.
      if (resultText.textContent !== text) resultText.textContent = text;
    }
    if (ranges === shownRanges) return;
    shownRanges = ranges;
    rangeList.replaceChildren(
      ...(ranges ?? []).map((range) => {
        const span = range.from === range.to ? `${range.from}px` : `${range.from}–${range.to}px`;
        const button = el('button', 'btn max-w-80');
        button.type = 'button';
        button.title = `Show the worst case: ${range.worstPx}px too wide at ${range.worstWidth}px`;
        button.append(
          el('span', 'tabular-nums text-red-700 dark:text-red-400', span),
          el('span', 'truncate font-mono font-normal', range.cause || 'cause not found'),
        );
        button.addEventListener('click', () => {
          if (state?.sweep.kind !== 'done') return;
          picker.value = state.sweep.deviceId;
          callbacks.onShowRange(state.sweep.deviceId, range);
        });
        return button;
      }),
    );
  }

  function render(next: BreakpointBarState): void {
    state = next;
    const breakpoints = next.hasPage && next.devices.length > 0 ? mostUsed(next.breakpoints ?? [], MAX_SHOWN) : [];
    renderPicker(next.devices);
    renderPairs(breakpoints);
    pickerLabel.classList.toggle('hidden', !next.hasPage || next.devices.length === 0);
    picker.disabled = next.sweep.kind === 'running';
    renderSweep(next);
    status.textContent = statusText(next);

    const current = next.devices.find(({ id }) => id === picker.value)?.width;
    for (const { button, width } of widthButtons) {
      button.classList.toggle('btn-active', width === current);
      button.setAttribute('aria-pressed', String(width === current));
    }
    resetBtn.classList.toggle('hidden', next.sweep.kind === 'running' || !next.jumpedIds.has(picker.value));
    sweepBtn.classList.toggle('ml-auto', resetBtn.classList.contains('hidden'));
  }

  picker.addEventListener('change', () => {
    if (state) render(state);
  });

  return {
    el: section,
    setVisible(visible) {
      section.classList.toggle('hidden', !visible);
    },
    render,
    selectedDeviceId: () => picker.value,
  };
}
