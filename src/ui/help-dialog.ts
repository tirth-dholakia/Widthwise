import { el } from './dom';
import { createIcon } from './icons';
import { SHORTCUTS } from '../utils/shortcuts';

export interface HelpDialogCallbacks {
  onDismiss(): void;
}

const KBD_CLASSES =
  'rounded-sm border border-zinc-300 bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300';

/** Compact `?` cheat-sheet dialog listing every keyboard shortcut. */
export function openShortcutsHelp(callbacks: HelpDialogCallbacks): void {
  const dialog = document.createElement('dialog');
  dialog.className =
    'w-80 rounded-sm border border-zinc-300 bg-white p-4 text-sm text-zinc-900 backdrop:bg-black/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100';

  const headingRow = el('div', 'mb-3 flex items-center justify-between');
  headingRow.append(el('h2', 'text-sm font-semibold', 'Keyboard shortcuts'));
  const closeBtn = el('button', 'icon-btn -mr-1');
  closeBtn.type = 'button';
  closeBtn.title = 'Close';
  closeBtn.setAttribute('aria-label', 'Close');
  closeBtn.append(createIcon('close'));
  closeBtn.addEventListener('click', () => dialog.close());
  headingRow.append(closeBtn);

  const list = el('ul', 'flex flex-col gap-1.5');
  for (const shortcut of SHORTCUTS) {
    const row = el('li', 'flex items-center justify-between gap-3');
    row.append(el('span', 'text-xs text-zinc-600 dark:text-zinc-300', shortcut.description));
    const keys = el('span', 'flex shrink-0 gap-1');
    for (const part of shortcut.label.split(' + ')) {
      keys.append(el('kbd', KBD_CLASSES, part));
    }
    row.append(keys);
    list.append(row);
  }

  const hint = el(
    'p',
    'mt-3 text-xs text-zinc-400 dark:text-zinc-500',
    'Shortcuts are ignored while typing in a field.',
  );

  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close(); // backdrop click
  });
  dialog.addEventListener('close', () => {
    callbacks.onDismiss();
    dialog.remove();
  });

  dialog.append(headingRow, list, hint);
  document.body.append(dialog);
  dialog.showModal();
}
