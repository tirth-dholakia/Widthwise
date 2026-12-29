import type { ResultsContent, ResultsRow } from '../utils/results';
import { el } from './dom';

export interface ResultsPanel {
  el: HTMLElement;
  setVisible(visible: boolean): void;
  setContent(content: ResultsContent): void;
}

const TONE_CLASSES: Record<ResultsContent['tone'], string> = {
  neutral: 'text-zinc-500 dark:text-zinc-400',
  warning: 'text-amber-700 dark:text-amber-400',
  error: 'text-red-700 dark:text-red-400',
};

/**
 * Results strip under a device card's header. The summary expands to what was
 * found; picking an element scrolls that device to it. Labels come from the
 * previewed page, so they are only ever set as text.
 */
export function createResultsPanel(label: string, onReveal: (index: number) => void): ResultsPanel {
  // w-0 + min-w-full: take the card's width without ever widening it.
  const panel = el(
    'details',
    'hidden w-0 min-w-full border-b border-zinc-300 bg-white text-xs dark:border-zinc-700 dark:bg-zinc-900',
  );
  panel.setAttribute('aria-label', label);
  const summary = el('summary');
  const list = el('ul', 'max-h-40 overflow-y-auto border-t border-zinc-200 py-1 dark:border-zinc-800');
  panel.append(summary, list);
  // Nothing to expand unless something was found.
  summary.addEventListener('click', (event) => {
    if (list.childElementCount === 0) event.preventDefault();
  });

  function createRow(row: ResultsRow): HTMLElement {
    if (row.type === 'heading') {
      return el('li', 'px-2 pb-0.5 pt-1.5 font-medium text-zinc-800 dark:text-zinc-100', row.text);
    }
    if (row.type === 'more') return el('li', 'px-2 py-1 text-zinc-500 dark:text-zinc-400', `and ${row.count} more`);
    const { revealIndex } = row;
    const layout = 'flex w-full items-center justify-between gap-3 px-2 py-1 text-left text-zinc-700 dark:text-zinc-300';
    const texts = [el('span', 'truncate font-mono', row.label), el('span', 'shrink-0 tabular-nums', row.detail)];
    const item = el('li');
    if (revealIndex === null) {
      const text = el('div', layout);
      text.append(...texts);
      item.append(text);
      return item;
    }
    const button = el('button', `${layout} hover:bg-zinc-100 dark:hover:bg-zinc-800`);
    button.type = 'button';
    button.title = 'Scroll to this element';
    button.append(...texts);
    button.addEventListener('click', () => onReveal(revealIndex));
    item.append(button);
    return item;
  }

  return {
    el: panel,
    setVisible(visible) {
      panel.classList.toggle('hidden', !visible);
    },
    setContent({ summary: text, tone, rows }) {
      summary.textContent = text;
      summary.className = `truncate px-2 py-1.5 font-medium ${TONE_CLASSES[tone]} ${rows.length > 0 ? 'cursor-pointer' : 'list-none'}`;
      // Rescans must not jump the list back to the top while it is being read.
      const { scrollTop } = list;
      list.replaceChildren(...rows.map(createRow));
      list.scrollTop = scrollTop;
      if (rows.length === 0) panel.open = false;
    },
  };
}
