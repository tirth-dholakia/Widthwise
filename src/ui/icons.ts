/**
 * Inline Material Symbols Sharp icon factory.
 * Glyphs are bundled locally in src/ui/icons.gen.ts — no external font/CDN
 * requests at runtime (MV3 compliant).
 */

import { ICON_GLYPHS, type IconName } from './icons.gen';

export type { IconName } from './icons.gen';

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Build an inline SVG icon.
 * The markup comes exclusively from our bundled, generated glyph table —
 * never from user input.
 */
export function createIcon(name: IconName, className = 'h-[18px] w-[18px]'): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', ICON_GLYPHS[name].viewBox);
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', className);
  svg.innerHTML = ICON_GLYPHS[name].markup;
  return svg;
}
