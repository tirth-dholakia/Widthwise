/**
 * Prepares a page for a full-page screenshot, inside its device frame. The
 * viewer photographs the page one scroll position at a time; this side scrolls,
 * and keeps floating elements from being repeated in every photo. Everything it
 * changes is inline style, undone by end().
 */

const LAZY_SCROLL_WAIT_MS = 80;
/** At the bottom, allow this long for more content to be added. */
const LAZY_BOTTOM_WAIT_MS = 500;
const IMAGES_TIMEOUT_MS = 3000;
const PAINT_TIMEOUT_MS = 300;

export interface PageCapture {
  /** Loads lazy content by scrolling through the page. Resolves with its height, at most `maxHeight`. */
  start(maxHeight: number): Promise<number>;
  /** Resolves with the scroll position actually reached, once painted. */
  scrollTo(y: number, isFirst: boolean, isLast: boolean): Promise<number>;
  end(): void;
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function painted(): Promise<void> {
  const twoFrames = new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
  return Promise.race([twoFrames, wait(PAINT_TIMEOUT_MS)]);
}

function jumpTo(y: number): void {
  window.scrollTo({ left: 0, top: y, behavior: 'instant' });
}

async function imagesLoaded(): Promise<void> {
  const pending = [...document.images].filter((image) => !image.complete);
  const settled = pending.map(
    (image) =>
      new Promise<void>((resolve) => {
        image.addEventListener('load', () => resolve(), { once: true });
        image.addEventListener('error', () => resolve(), { once: true });
      }),
  );
  await Promise.race([Promise.all(settled), wait(IMAGES_TIMEOUT_MS)]);
}

export function createPageCapture(): PageCapture {
  let undo: Array<() => void> = [];
  let started = false;
  let original = { x: 0, y: 0 };
  /** Fixed elements already sorted into top (first photo) or bottom (last photo). */
  let fixed = new Map<HTMLElement, 'top' | 'bottom'>();
  let sticky = new Set<HTMLElement>();

  function override(element: HTMLElement, property: string, value: string): void {
    const before = element.style.getPropertyValue(property);
    const priority = element.style.getPropertyPriority(property);
    undo.push(() => {
      if (before) element.style.setProperty(property, before, priority);
      else element.style.removeProperty(property);
    });
    element.style.setProperty(property, value, 'important');
  }

  /** Runs at every stop, because headers often only become fixed after scrolling. */
  function findFloating(): void {
    for (const element of document.body.querySelectorAll<HTMLElement>('*')) {
      if (!(element instanceof HTMLElement) || fixed.has(element) || sticky.has(element)) continue;
      const { position } = getComputedStyle(element);
      if (position === 'sticky') {
        sticky.add(element);
        // Back into the normal flow, where sticky elements already have their space.
        override(element, 'position', 'relative');
        override(element, 'inset', 'auto');
      } else if (position === 'fixed') {
        const { top, bottom } = element.getBoundingClientRect();
        fixed.set(element, (top + bottom) / 2 > window.innerHeight / 2 ? 'bottom' : 'top');
        override(element, 'transition', 'none');
        override(element, 'opacity', element.style.opacity);
      }
    }
  }

  return {
    async start(maxHeight) {
      this.end();
      started = true;
      original = { x: window.scrollX, y: window.scrollY };
      const root = document.documentElement;
      override(root, 'scrollbar-width', 'none');
      for (const scroller of [root, document.body]) override(scroller, 'scroll-snap-type', 'none');

      for (let y = 0; y < Math.min(root.scrollHeight, maxHeight); y += window.innerHeight) {
        jumpTo(y);
        const atBottom = y + window.innerHeight >= root.scrollHeight;
        await wait(atBottom ? LAZY_BOTTOM_WAIT_MS : LAZY_SCROLL_WAIT_MS);
        if (!started) return 0;
      }
      await imagesLoaded();
      jumpTo(0);
      await painted();
      if (!started) return 0;
      findFloating();
      return Math.min(Math.max(root.scrollHeight, window.innerHeight), maxHeight);
    },
    async scrollTo(y, isFirst, isLast) {
      jumpTo(y);
      await painted();
      if (!started) return window.scrollY;
      findFloating();
      for (const [element, edge] of fixed) {
        const visible = edge === 'top' ? isFirst : isLast;
        if (visible) element.style.removeProperty('opacity');
        else element.style.setProperty('opacity', '0', 'important');
      }
      await painted();
      return window.scrollY;
    },
    end() {
      if (!started) return;
      started = false;
      for (const restore of undo.reverse()) restore();
      undo = [];
      fixed = new Map();
      sticky = new Set();
      window.scrollTo({ left: original.x, top: original.y, behavior: 'instant' });
    },
  };
}
