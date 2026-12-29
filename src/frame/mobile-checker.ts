/**
 * Mobile checks, running inside a phone or tablet frame: finds problems that
 * real phones have but a desktop preview hides. Rules are in utils/mobile-checks.
 */

import {
  checkViewport,
  findCrowdedTargets,
  isSmallTarget,
  MAX_ITEMS_PER_KIND,
  MIN_INPUT_FONT_PX,
  MIN_TEXT_PX,
  nameElement,
  type MobileCheckMode,
  type MobileIssue,
  type MobileIssueKind,
} from '../utils/mobile-checks';
import { describeElement } from '../utils/overflow';
import { createPageMarker, type Box, type Mark } from './page-marker';

const SCAN_INTERVAL_MS = 1000;

const ROLES = ['button', 'link', 'checkbox', 'radio', 'switch', 'tab', 'menuitem', 'option', 'combobox'];
const TARGET_SELECTOR = ['a[href]', 'button', 'input', 'select', 'textarea', 'summary', ...ROLES.map((role) => `[role="${role}"]`)].join(
  ',',
);
/** Input types that open no keyboard, so iPhones do not zoom. */
const NO_KEYBOARD_TYPES = new Set([
  'hidden', 'checkbox', 'radio', 'button', 'submit', 'reset', 'image', 'file', 'range', 'color',
]);
/** Browsers draw untouched checkboxes and radio buttons at 13px; WCAG exempts them. */
const NATIVE_CHECKBOX_PX = 13;
const HAS_WORDS_RE = /[\p{L}\p{N}]/u;

export interface MobileChecker {
  setMode(mode: MobileCheckMode): void;
  reveal(index: number): void;
}

interface Found {
  element: Element;
  label: string;
  detail: string;
}

function toBox({ left, right, top, bottom }: Box): Box {
  return { left, right, top, bottom };
}

/** Where a tap works: links also react on what they contain, inputs on their label. */
function tapBox(element: Element): Box {
  const box = toBox(element.getBoundingClientRect());
  const labels = element instanceof HTMLInputElement ? [...(element.labels ?? [])] : [];
  for (const part of [...element.querySelectorAll('*'), ...labels]) {
    const rect = part.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    box.left = Math.min(box.left, rect.left);
    box.right = Math.max(box.right, rect.right);
    box.top = Math.min(box.top, rect.top);
    box.bottom = Math.max(box.bottom, rect.bottom);
  }
  // Common trick: an invisible ::before / ::after enlarges the tap area.
  for (const pseudo of ['::before', '::after']) {
    const style = getComputedStyle(element, pseudo);
    if (style.content === 'none' || style.position !== 'absolute' || style.pointerEvents === 'none') continue;
    const growX = ((Number.parseFloat(style.width) || 0) - (box.right - box.left)) / 2;
    const growY = ((Number.parseFloat(style.height) || 0) - (box.bottom - box.top)) / 2;
    if (growX > 0) [box.left, box.right] = [box.left - growX, box.right + growX];
    if (growY > 0) [box.top, box.bottom] = [box.top - growY, box.bottom + growY];
  }
  return box;
}

/** False for hidden, screen-reader-only and off-page elements, and those in collapsed containers. */
function isShown(element: Element): boolean {
  if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) return false;
  const rect = element.getBoundingClientRect();
  if (rect.width <= 1 || rect.height <= 1) return false;
  if (rect.right + window.scrollX <= 0 || rect.bottom + window.scrollY <= 0) return false;
  for (let parent: Element | null = element; parent && parent !== document.body; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    if (/^rect\((0(px)?|1px)[, ]/.test(style.clip) || /inset\((50|100)%/.test(style.clipPath)) return false;
    if (parent === element || !/hidden|clip/.test(style.overflow)) continue;
    const outer = parent.getBoundingClientRect();
    const width = Math.min(rect.right, outer.right) - Math.max(rect.left, outer.left);
    const height = Math.min(rect.bottom, outer.bottom) - Math.max(rect.top, outer.top);
    if (width <= 1 || height <= 1) return false;
  }
  return true;
}

function nearestBlock(node: Node): Element | null {
  let parent = node.parentElement;
  while (parent && /^(inline|contents)/.test(getComputedStyle(parent).display)) parent = parent.parentElement;
  return parent;
}

/** A link inside running text, or a footnote mark: its height follows the line, so WCAG exempts it. */
function isInSentence(element: Element): boolean {
  if (element.closest('sup, sub')) return true;
  if (getComputedStyle(element).display !== 'inline') return false;
  const block = nearestBlock(element);
  if (!block) return false;
  const texts = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const text = texts.currentNode;
    if (!HAS_WORDS_RE.test(text.nodeValue ?? '') || text.parentElement?.closest(TARGET_SELECTOR)) continue;
    if (nearestBlock(text) === block) return true;
  }
  return false;
}

function isNativeCheckbox(element: Element): boolean {
  if (!(element instanceof HTMLInputElement) || !/^(checkbox|radio)$/.test(element.type)) return false;
  return getComputedStyle(element).appearance !== 'none' && element.offsetWidth === NATIVE_CHECKBOX_PX;
}

function labelOf(element: Element): string {
  const text = element.getAttribute('aria-label') ?? (element instanceof HTMLElement ? element.innerText : '');
  return nameElement(element.tagName, text, describeElement(element.tagName, element.id, [...element.classList]));
}

function findTapTargets(): Found[] {
  const targets = [...document.querySelectorAll(TARGET_SELECTOR)].filter(
    (element) =>
      !element.matches(':disabled, [aria-disabled="true"], [type="hidden"]') &&
      !element.closest('[inert]') &&
      isShown(element) &&
      getComputedStyle(element).pointerEvents !== 'none',
  );
  const boxes = targets.map((element) => {
    const { left, right, top, bottom } = tapBox(element);
    return { left, top, width: right - left, height: bottom - top };
  });
  const sameJob = (a: number, b: number): boolean => {
    const [first, second] = [targets[a], targets[b]];
    if (!first || !second) return false;
    if (first.contains(second) || second.contains(first)) return true;
    // An icon and a title often link to the same page side by side.
    return first instanceof HTMLAnchorElement && second instanceof HTMLAnchorElement && first.href === second.href;
  };
  return findCrowdedTargets(boxes, sameJob).flatMap((index) => {
    const element = targets[index];
    const box = boxes[index];
    if (!element || !box || !isSmallTarget(box) || isInSentence(element) || isNativeCheckbox(element)) return [];
    return [{ element, label: labelOf(element), detail: `${Math.round(box.width)}×${Math.round(box.height)}px` }];
  });
}

const formatPx = (px: number): string => `${Math.round(px * 10) / 10}px`;

function findZoomingInputs(): Found[] {
  const found: Found[] = [];
  for (const element of document.querySelectorAll<HTMLElement>('input, select, textarea')) {
    if (element instanceof HTMLInputElement && NO_KEYBOARD_TYPES.has(element.type)) continue;
    if (element.matches(':disabled')) continue;
    const size = Number.parseFloat(getComputedStyle(element).fontSize);
    if (size >= MIN_INPUT_FONT_PX || !isShown(element)) continue;
    const hint = element.getAttribute('aria-label') ?? element.getAttribute('placeholder') ?? '';
    const fallback = describeElement(element.tagName, element.id, [...element.classList]);
    found.push({ element, label: nameElement(element.tagName, hint, fallback), detail: formatPx(size) });
  }
  return found;
}

function findSmallText(): Found[] {
  const found: Found[] = [];
  const seen = new Set<Element>();
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const text = texts.currentNode;
    const element = text.parentElement;
    if (!element || seen.has(element) || !HAS_WORDS_RE.test(text.nodeValue ?? '')) continue;
    seen.add(element);
    const size = Number.parseFloat(getComputedStyle(element).fontSize);
    // Footnote marks are meant to be small, and text in graphics scales with them.
    if (size >= MIN_TEXT_PX - 0.05 || element.closest('sup, sub, svg, script, style, noscript, template')) continue;
    if (!isShown(element)) continue;
    found.push({ element, label: labelOf(element), detail: formatPx(size) });
  }
  return found;
}

function scanPage(mode: MobileCheckMode): { marks: Mark[]; result: MobileIssue[] } {
  if (!document.body) return { marks: [], result: [] };
  // With several tags, browsers use the last one.
  const viewport = [...document.querySelectorAll('meta[name="viewport" i]')].at(-1);
  const result = checkViewport(viewport ? (viewport.getAttribute('content') ?? '') : null);
  const marks: Mark[] = [];
  const add = (kind: MobileIssueKind, found: Found[]): void => {
    if (found.length === 0) return;
    const listed = found.slice(0, MAX_ITEMS_PER_KIND);
    marks.push(...listed.map(({ element, detail }) => ({ element, tag: detail })));
    result.push({ kind, total: found.length, items: listed.map(({ label, detail }) => ({ label, detail })) });
  };
  add('tap-target', findTapTargets());
  if (mode === 'phone') add('input-zoom', findZoomingInputs()); // iPads do not zoom
  add('small-text', findSmallText());
  return { marks, result };
}

export function createMobileChecker(report: (issues: MobileIssue[]) => void): MobileChecker {
  let mode: MobileCheckMode = 'off';
  const marker = createPageMarker<MobileIssue[]>({
    scan: () => scanPage(mode),
    report,
    box: (element) => toBox(element.getBoundingClientRect()),
    color: '180,83,9',
    tags: 'picked',
    scanIntervalMs: SCAN_INTERVAL_MS,
  });
  return {
    setMode(nextMode) {
      mode = nextMode;
      if (mode === 'off') marker.disable();
      else marker.enable();
    },
    reveal: marker.reveal,
  };
}
