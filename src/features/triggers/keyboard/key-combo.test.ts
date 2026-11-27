import { describe, expect, it } from 'vitest';
import { displayCombo, keyCombo } from './key-combo';

const key = (k: string, mods: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey', boolean>> = {}) => ({
  key: k,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...mods,
});

describe('keyCombo / displayCombo', () => {
  it('construit un raccourci stable', () => {
    expect(keyCombo(key('Escape', { shiftKey: true }))).toBe('Shift+Escape');
    expect(keyCombo(key('k', { ctrlKey: true, altKey: true }))).toBe('Control+Alt+K');
    expect(keyCombo(key('Shift', { shiftKey: true }))).toBeNull();
    expect(displayCombo('Control+Shift+Escape')).toBe('Ctrl+Maj+Échap');
  });
});
