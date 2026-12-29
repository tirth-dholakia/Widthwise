/**
 * Keyboard shortcut table + pure matching logic. The viewer wires matched
 * actions to behaviors; everything here is unit-testable without a browser.
 */

export type ShortcutAction =
  | 'download-canvas'
  | 'copy-canvas'
  | 'reload-all'
  | 'fit-zoom'
  | 'reset-zoom'
  | 'toggle-layout'
  | 'toggle-theme'
  | 'toggle-mobile-ua'
  | 'toggle-sync-scroll'
  | 'toggle-sync-nav'
  | 'toggle-overflow'
  | 'toggle-breakpoints'
  | 'sweep-widths'
  | 'toggle-mobile-checks'
  | 'open-presets'
  | 'add-device'
  | 'show-help';

export interface ShortcutDefinition {
  action: ShortcutAction;
  /** Normalized single-character key (lowercase). */
  key: string;
  /**
   * Shift requirement: true = Shift must be held, false = must not be held.
   * Omitted → matches with EITHER shift state (used for '?', whose shiftKey
   * varies across international keyboard layouts).
   */
  shift?: boolean;
  /** Cheat-sheet key label ("Shift + S", "R", "?"). */
  label: string;
  /** Cheat-sheet description. */
  description: string;
}

export const SHORTCUTS: ShortcutDefinition[] = [
  { action: 'download-canvas', key: 's', shift: true, label: 'Shift + S', description: 'Capture full canvas PNG (download)' },
  { action: 'copy-canvas', key: 'c', shift: true, label: 'Shift + C', description: 'Copy full canvas PNG to clipboard' },
  { action: 'reload-all', key: 'r', shift: false, label: 'R', description: 'Reload all frames' },
  { action: 'fit-zoom', key: 'f', shift: false, label: 'F', description: 'Fit all devices to the canvas width' },
  { action: 'reset-zoom', key: '0', shift: false, label: '0', description: 'Reset zoom to 100%' },
  { action: 'toggle-layout', key: 'l', shift: false, label: 'L', description: 'Toggle Row / Wrap layout' },
  { action: 'toggle-theme', key: 't', shift: false, label: 'T', description: 'Toggle light / dark canvas' },
  { action: 'toggle-mobile-ua', key: 'u', shift: false, label: 'U', description: 'Toggle mobile UA emulation' },
  { action: 'toggle-sync-scroll', key: 's', shift: false, label: 'S', description: 'Toggle Sync Scroll' },
  { action: 'toggle-sync-nav', key: 'n', shift: false, label: 'N', description: 'Toggle Sync Nav' },
  { action: 'toggle-overflow', key: 'o', shift: false, label: 'O', description: 'Find sideways overflow' },
  { action: 'toggle-breakpoints', key: 'b', shift: false, label: 'B', description: 'Show the page’s breakpoints' },
  { action: 'sweep-widths', key: 'w', shift: false, label: 'W', description: 'Sweep widths for overflow (or stop)' },
  { action: 'toggle-mobile-checks', key: 'm', shift: false, label: 'M', description: 'Check for mobile problems' },
  { action: 'open-presets', key: 'p', shift: false, label: 'P', description: 'Open device preset import / export' },
  { action: 'add-device', key: 'a', shift: false, label: 'A', description: 'Open Add Device dialog' },
  { action: 'show-help', key: '?', label: '?', description: 'Show this cheat sheet' },
];

/**
 * Input-focus guard: true while the user is typing into an input, textarea,
 * select, or a contenteditable element (duck-typed so it also works in tests).
 */
export function isEditableTarget(target: unknown): boolean {
  if (typeof target !== 'object' || target === null) return false;
  const candidate = target as { tagName?: unknown; isContentEditable?: unknown };
  if (candidate.isContentEditable === true) return true;
  return candidate.tagName === 'INPUT' || candidate.tagName === 'TEXTAREA' || candidate.tagName === 'SELECT';
}

export interface ShortcutMatch {
  action: ShortcutAction;
}

/**
 * Match a keydown against the shortcut table.
 *
 * - Ignored while typing into editable fields (input-focus guard).
 * - Ignored when Ctrl / Alt / Meta are held so browser shortcuts win.
 * - Shifted shortcuts (`shift: true`) require Shift; plain shortcuts
 *   (`shift: false`) must be unmodified; entries without a `shift` field
 *   match with either shift state.
 */
export function matchShortcut(
  event: { key: string; shiftKey: boolean; ctrlKey: boolean; altKey: boolean; metaKey: boolean },
  target: unknown,
): ShortcutMatch | null {
  if (event.ctrlKey || event.altKey || event.metaKey) return null;
  if (isEditableTarget(target)) return null;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  for (const shortcut of SHORTCUTS) {
    if (shortcut.key !== key) continue;
    if (shortcut.shift === true && !event.shiftKey) continue;
    if (shortcut.shift === false && event.shiftKey) continue;
    return { action: shortcut.action };
  }
  return null;
}
