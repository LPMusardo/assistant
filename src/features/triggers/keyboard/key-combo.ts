/** Raccourci d'un événement clavier, ex. "Control+Shift+K". Null pour une touche de modification seule. */
export function keyCombo(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>): string | null {
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return null;
  const key = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  return [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Meta', key].filter(Boolean).join('+');
}

const KEY_LABEL: Record<string, string> = { Control: 'Ctrl', Shift: 'Maj', Escape: 'Échap', Meta: 'Cmd', ' ': 'Espace' };

/** Affichage en français : "Shift+Escape" → "Maj+Échap". */
export const displayCombo = (combo: string) =>
  combo
    .split('+')
    .map((k) => KEY_LABEL[k] ?? k)
    .join('+');
