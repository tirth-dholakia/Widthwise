import type { DevicePreset } from '../types/device';
import { mostUsed, type Breakpoint } from '../utils/breakpoints';
import { el } from './dom';

/** More than this is noise; the least used ones are left out. */
const MAX_SHOWN = 30;

export interface BreakpointBarState {
  devices: readonly DevicePreset[];
  /** null = still reading the page's stylesheets. */
  breakpoints: readonly Breakpoint[] | null;
  hasPage: boolean;
  /** Stylesheets that could not be read. */
  unreadable: number;
  /** Devices currently away from their saved width. */
  jumpedIds: ReadonlySet<string>;
}

export interface BreakpointBarCallbacks {
  onJump(deviceId: string, width: number): void;
  onReset(deviceId: string): void;
}

export interface BreakpointBar {
  el: HTMLElement;
  setVisible(visible: boolean): void;
  render(state: BreakpointBarState): void;
}

/**
 * The page's own breakpoints. Each one is a pair of widths, the last pixel of
 * the old layout and the first of the new one, that resize the chosen device.
 */
export function createBreakpointBar(callbacks: BreakpointBarCallbacks): BreakpointBar {
  const bar = el(
    'section',
    'hidden h-10 shrink-0 items-center gap-2 border-b border-zinc-300 bg-white px-3 text-xs dark:border-zinc-700 dark:bg-zinc-900',
  );
  bar.setAttribute('aria-label', 'Page breakpoints');

  const pickerLabel = el('label', 'flex shrink-0 items-center gap-2 text-zinc-600 dark:text-zinc-300', 'Resize');
  const picker = el('select', 'field max-w-40');
  pickerLabel.append(picker, document.createTextNode('to'));
  const status = el('p', 'shrink-0 text-zinc-500 dark:text-zinc-400');
  status.setAttribute('role', 'status');
  const pairs = el('div', 'flex min-w-0 items-center gap-2 overflow-x-auto py-1');
  const resetBtn = el('button', 'btn ml-auto', 'Reset width');
  resetBtn.type = 'button';
  resetBtn.addEventListener('click', () => callbacks.onReset(picker.value));
  bar.append(pickerLabel, pairs, status, resetBtn);

  let state: BreakpointBarState | null = null;
  let pickerKey = '';
  let pairsKey = '';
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
      ...breakpoints.map(({ width, count }) => {
        const pair = el(
          'div',
          'flex shrink-0 divide-x divide-zinc-300 overflow-hidden rounded-sm border border-zinc-300 dark:divide-zinc-700 dark:border-zinc-700',
        );
        const uses = `${count} media ${count === 1 ? 'query' : 'queries'}`;
        pair.append(
          widthButton(width - 1, `just before the layout changes (${uses})`),
          widthButton(width, `just after the layout changes (${uses})`),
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

  function render(next: BreakpointBarState): void {
    state = next;
    const breakpoints = next.hasPage && next.devices.length > 0 ? mostUsed(next.breakpoints ?? [], MAX_SHOWN) : [];
    renderPicker(next.devices);
    renderPairs(breakpoints);
    pickerLabel.classList.toggle('hidden', breakpoints.length === 0);
    status.textContent = statusText(next);

    const current = next.devices.find(({ id }) => id === picker.value)?.width;
    for (const { button, width } of widthButtons) {
      button.classList.toggle('btn-active', width === current);
      button.setAttribute('aria-pressed', String(width === current));
    }
    resetBtn.classList.toggle('hidden', !next.jumpedIds.has(picker.value));
  }

  picker.addEventListener('change', () => {
    if (state) render(state);
  });

  return {
    el: bar,
    setVisible(visible) {
      bar.classList.toggle('hidden', !visible);
      bar.classList.toggle('flex', visible);
    },
    render,
  };
}
