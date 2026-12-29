import { describe, expect, it } from 'vitest';
import { isEditableTarget, matchShortcut, SHORTCUTS } from './shortcuts';

function keyEvent(overrides: Partial<{
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}> = {}): { key: string; shiftKey: boolean; ctrlKey: boolean; altKey: boolean; metaKey: boolean } {
  return { key: 'r', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, ...overrides };
}

describe('isEditableTarget', () => {
  it('detects form fields and contenteditables via duck typing', () => {
    expect(isEditableTarget({ tagName: 'INPUT' })).toBe(true);
    expect(isEditableTarget({ tagName: 'TEXTAREA' })).toBe(true);
    expect(isEditableTarget({ tagName: 'SELECT' })).toBe(true);
    expect(isEditableTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true);
    expect(isEditableTarget({ tagName: 'DIV' })).toBe(false);
    expect(isEditableTarget({ tagName: 'BODY' })).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
    expect(isEditableTarget('text')).toBe(false);
  });
});

describe('matchShortcut', () => {
  it('matches every shift-sensitive entry of the table exactly', () => {
    for (const shortcut of SHORTCUTS) {
      if (shortcut.shift === undefined) continue; // '?' is covered separately
      const match = matchShortcut(keyEvent({ key: shortcut.key, shiftKey: shortcut.shift }), null);
      expect(match).toEqual({ action: shortcut.action });
    }
  });

  it('matches ? regardless of shift state (international layouts)', () => {
    expect(matchShortcut(keyEvent({ key: '?', shiftKey: true }), null)).toEqual({ action: 'show-help' });
    expect(matchShortcut(keyEvent({ key: '?', shiftKey: false }), null)).toEqual({ action: 'show-help' });
  });

  it('still rejects ? when browser modifiers are held', () => {
    expect(matchShortcut(keyEvent({ key: '?', shiftKey: true, ctrlKey: true }), null)).toBeNull();
    expect(matchShortcut(keyEvent({ key: '?', altKey: true }), null)).toBeNull();
    expect(matchShortcut(keyEvent({ key: '?', metaKey: true }), null)).toBeNull();
  });

  it('covers the add-device / sync-toggle / reset-zoom bindings', () => {
    expect(matchShortcut(keyEvent({ key: 'a' }), null)).toEqual({ action: 'add-device' });
    expect(matchShortcut(keyEvent({ key: 's' }), null)).toEqual({ action: 'toggle-sync-scroll' });
    expect(matchShortcut(keyEvent({ key: 'n' }), null)).toEqual({ action: 'toggle-sync-nav' });
    expect(matchShortcut(keyEvent({ key: '0' }), null)).toEqual({ action: 'reset-zoom' });
  });

  it('keeps plain S (sync scroll) and Shift+S (canvas download) non-colliding', () => {
    expect(matchShortcut(keyEvent({ key: 's', shiftKey: false }), null)).toEqual({ action: 'toggle-sync-scroll' });
    expect(matchShortcut(keyEvent({ key: 'S', shiftKey: true }), null)).toEqual({ action: 'download-canvas' });
    expect(matchShortcut(keyEvent({ key: 's', shiftKey: true }), null)).toEqual({ action: 'download-canvas' });
    // Caps-lock style input: 'S' normalizes to 's', still the plain shortcut.
    expect(matchShortcut(keyEvent({ key: 'S', shiftKey: false }), null)).toEqual({ action: 'toggle-sync-scroll' });
  });

  it('matches shifted shortcuts when the event key is uppercase', () => {
    expect(matchShortcut(keyEvent({ key: 'C', shiftKey: true }), null)).toEqual({ action: 'copy-canvas' });
  });

  it('blocks shortcuts while typing in editable fields (input-focus guard)', () => {
    expect(matchShortcut(keyEvent(), { tagName: 'INPUT' })).toBeNull();
    expect(matchShortcut(keyEvent(), { tagName: 'TEXTAREA' })).toBeNull();
    expect(matchShortcut(keyEvent(), { tagName: 'DIV', isContentEditable: true })).toBeNull();
  });

  it('yields to browser shortcuts when Ctrl/Alt/Meta is held', () => {
    expect(matchShortcut(keyEvent({ ctrlKey: true }), null)).toBeNull();
    expect(matchShortcut(keyEvent({ altKey: true }), null)).toBeNull();
    expect(matchShortcut(keyEvent({ metaKey: true }), null)).toBeNull();
  });

  it('requires exact shift state for plain shortcuts', () => {
    expect(matchShortcut(keyEvent({ shiftKey: true }), null)).toBeNull(); // Shift + R
  });

  it('ignores non-shortcut keys', () => {
    expect(matchShortcut(keyEvent({ key: 'z' }), null)).toBeNull();
    expect(matchShortcut(keyEvent({ key: 'Escape' }), null)).toBeNull();
  });
});
