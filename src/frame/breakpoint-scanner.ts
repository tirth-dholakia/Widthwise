/** Reads the page's stylesheets inside a device frame and reports its breakpoints. */

import { collectBreakpoints, type BreakpointReport } from '../utils/breakpoints';

const SCAN_DELAY_MS = 400;

export interface BreakpointScanner {
  /** Start scanning; always reports the current state once. */
  enable(): void;
  disable(): void;
}

function isStyleNode(node: Node | null): boolean {
  return node?.nodeName === 'STYLE' || node?.nodeName === 'LINK';
}

export function createBreakpointScanner(report: (result: BreakpointReport) => void): BreakpointScanner {
  let enabled = false;
  let lastReport = '';
  let timer: ReturnType<typeof setTimeout> | null = null;

  function scan(): void {
    const result = collectBreakpoints([...document.styleSheets, ...(document.adoptedStyleSheets ?? [])]);
    const serialized = JSON.stringify(result);
    if (serialized === lastReport) return;
    lastReport = serialized;
    report(result);
  }

  function scheduleScan(): void {
    if (timer !== null) return;
    timer = setTimeout(() => {
      timer = null;
      if (enabled) scan();
    }, SCAN_DELAY_MS);
  }

  /** Stylesheets apply when they finish loading, which may be after insertion. */
  function onLoad(event: Event): void {
    if (event.target === document || isStyleNode(event.target as Node | null)) scheduleScan();
  }

  const mutations = new MutationObserver((records) => {
    const stylesChanged = records.some(
      ({ target, addedNodes, removedNodes }) =>
        isStyleNode(target) || [...addedNodes, ...removedNodes].some((node) => isStyleNode(node)),
    );
    if (stylesChanged) scheduleScan();
  });

  return {
    enable() {
      lastReport = '';
      if (!enabled) {
        enabled = true;
        mutations.observe(document.documentElement, { subtree: true, childList: true });
        window.addEventListener('load', onLoad, true);
      }
      scan();
    },
    disable() {
      enabled = false;
      mutations.disconnect();
      window.removeEventListener('load', onLoad, true);
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}
