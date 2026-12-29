/** Lightweight non-blocking status toasts (bottom-right, flat 1px border, theme-aware). */

import { el } from './dom';

let container: HTMLElement | null = null;

function ensureContainer(): HTMLElement {
  if (container && container.isConnected) return container;
  const host = el('div', 'pointer-events-none fixed bottom-3 right-3 z-50 flex w-72 flex-col items-end gap-2');
  document.body.append(host);
  container = host;
  return host;
}

/** Hide or show all toasts at once, to keep every one out of captured pixels. */
export function setToastsVisible(visible: boolean): void {
  container?.classList.toggle('invisible', !visible);
}

export interface ToastHandle {
  setMessage(message: string): void;
  /** Toggle without removing — used to keep feedback out of captured pixels. */
  setVisible(visible: boolean): void;
  close(): void;
}

export function showToast(message: string, autoCloseMs?: number): ToastHandle {
  const toast = el(
    'div',
    'pointer-events-auto rounded-sm border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200',
  );
  toast.setAttribute('role', 'status');
  toast.textContent = message;
  const host = ensureContainer();
  host.append(toast);

  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    toast.remove();
    if (host.childElementCount === 0) {
      host.remove();
      if (container === host) container = null;
    }
  };

  if (autoCloseMs !== undefined) setTimeout(close, autoCloseMs);
  return {
    setMessage: (next) => {
      toast.textContent = next;
    },
    setVisible: (visible) => {
      toast.classList.toggle('invisible', !visible);
    },
    close,
  };
}
