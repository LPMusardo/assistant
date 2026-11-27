import { describe, expect, it } from 'vitest';
import { truncate } from './text';

describe('truncate', () => {
  it('laisse passer un texte court ou une limite à 0', () => {
    expect(truncate('abc', 10)).toBe('abc');
    expect(truncate('abcdef', 0)).toBe('abcdef');
  });
  it('tronque et indique le reste', () => {
    expect(truncate('abcdef', 3)).toBe('abc\n… [contenu tronqué, 3 caractères de plus — faites défiler]');
  });
});
