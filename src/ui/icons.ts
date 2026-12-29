/**
 * Inline Material Symbols Sharp icon factory.
 * Glyphs are bundled locally in src/ui/icons.gen.ts — no external font/CDN
 * requests at runtime (MV3 compliant). Icons drawn for this project live here,
 * because fetch-icons.mjs overwrites the generated file.
 */

import { ICON_GLYPHS, type IconGlyph, type IconName as MaterialIconName } from './icons.gen';

const OWN_GLYPHS = {
  /** A width arrow pushing against both viewport edges. */
  overflow: {
    viewBox: '0 0 24 24',
    markup: '<path d="M2 4h2v16H2V4Zm18 0h2v16h-2V4ZM6 12l4-4v3h4V8l4 4-4 4v-3h-4v3l-4-4Z"/>',
  },
  /** A ruler. */
  breakpoints: {
    viewBox: '0 0 24 24',
    markup:
      '<path fill-rule="evenodd" d="M2 7h20v10H2V7Zm2 2v6h16V9h-2v3h-1.5V9h-3.75v4h-1.5V9H7.5v3H6V9H4Z"/>',
  },
  /** A phone with a check mark. */
  mobile_checks: {
    viewBox: '0 0 24 24',
    markup:
      '<path fill-rule="evenodd" d="M5 1h14v22H5V1Zm2 3v15h10V4H7Zm3.9 11.3-3-3 1.3-1.3 1.7 1.7 3.9-3.9 1.3 1.3-5.2 5.2Z"/>',
  },
  /** A page with an arrow running down it. */
  full_page: {
    viewBox: '0 0 24 24',
    markup: '<path fill-rule="evenodd" d="M5 2h14v20H5V2Zm2 2v16h10V4H7Zm4 2h2v7h2.5L12 17.5 8.5 13H11V6Z"/>',
  },
} satisfies Record<string, IconGlyph>;

export type IconName = MaterialIconName | keyof typeof OWN_GLYPHS;

const GLYPHS: Record<IconName, IconGlyph> = { ...ICON_GLYPHS, ...OWN_GLYPHS };

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Build an inline SVG icon.
 * The markup comes exclusively from our bundled glyph tables —
 * never from user input.
 */
export function createIcon(name: IconName, className = 'h-[18px] w-[18px]'): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', GLYPHS[name].viewBox);
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', className);
  svg.innerHTML = GLYPHS[name].markup;
  return svg;
}
