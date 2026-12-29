import { summarizeOverflow, type OverflowResult } from '../utils/overflow';
import { el } from './dom';

export interface OverflowPanel {
  el: HTMLElement;
  setVisible(visible: boolean): void;
  /** null = the page has not reported yet. */
  setResult(result: OverflowResult | null): void;
}

/**
 * Overflow results strip under a device card's header. The summary expands to
 * the elements found; picking one scrolls that device to it. Labels come from
 * the previewed page, so they are only ever set as text.
 */
export function createOverflowPanel(onReveal: (index: number) => void): OverflowPanel {
  // w-0 + min-w-full: take the card's width without ever widening it.
  const panel = el(
    'details',
    'hidden w-0 min-w-full border-b border-zinc-300 bg-white text-xs dark:border-zinc-700 dark:bg-zinc-900',
  );
  const summary = el('summary', 'truncate px-2 py-1.5 font-medium');
  const list = el('ul', 'max-h-40 overflow-y-auto border-t border-zinc-200 py-1 dark:border-zinc-800');
  panel.append(summary, list);
  // Nothing to expand unless elements were found.
  summary.addEventListener('click', (event) => {
    if (list.childElementCount === 0) event.preventDefault();
  });

  function setResult(result: OverflowResult | null): void {
    const items = result?.items ?? [];
    const failing = result !== null && result.pagePx > 0;
    summary.textContent = result ? summarizeOverflow(result) : 'Waiting for the page…';
    summary.classList.toggle('list-none', items.length === 0);
    summary.classList.toggle('cursor-pointer', items.length > 0);
    summary.classList.toggle('text-red-700', failing);
    summary.classList.toggle('dark:text-red-400', failing);
    summary.classList.toggle('text-zinc-500', !failing);
    summary.classList.toggle('dark:text-zinc-400', !failing);

    list.replaceChildren(
      ...items.map((item, index) => {
        const row = el('li');
        const button = el(
          'button',
          'flex w-full items-center justify-between gap-3 px-2 py-1 text-left text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800',
        );
        button.type = 'button';
        button.title = 'Scroll to this element';
        button.append(
          el('span', 'truncate font-mono', item.label),
          el('span', 'shrink-0 tabular-nums', `+${item.px}px`),
        );
        button.addEventListener('click', () => onReveal(index));
        row.append(button);
        return row;
      }),
    );
    if (result && result.total > items.length) {
      list.append(el('li', 'px-2 py-1 text-zinc-500 dark:text-zinc-400', `and ${result.total - items.length} more`));
    }
    if (items.length === 0) panel.open = false;
  }

  setResult(null);
  return {
    el: panel,
    setVisible: (visible) => {
      panel.classList.toggle('hidden', !visible);
    },
    setResult,
  };
}
