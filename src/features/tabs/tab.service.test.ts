import { describe, expect, it } from 'vitest';
import { normalizeUrl } from './tab.service';

describe('normalizeUrl', () => {
  it('complète un domaine nu en https', () => {
    expect(normalizeUrl(' amazon.fr ', { anyScheme: false })).toBe('https://amazon.fr');
    expect(normalizeUrl('localhost:5678/x')).toBe('https://localhost:5678/x');
  });

  it('garde les URL http(s) complètes', () => {
    expect(normalizeUrl('http://example.com/a?b=1')).toBe('http://example.com/a?b=1');
    expect(normalizeUrl('HTTPS://example.com')).toBe('HTTPS://example.com');
  });

  const dangerous = ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x', 'chrome://settings'];

  it('prod : refuse les schémas dangereux (injection de prompt via une page)', () => {
    for (const url of dangerous) expect(() => normalizeUrl(url, { anyScheme: false }), url).toThrow(/Adresse refusée/);
  });

  it('dev : accepte tous les schémas (fichiers locaux…)', () => {
    for (const url of dangerous) expect(normalizeUrl(url, { anyScheme: true })).toBe(url);
  });
});
