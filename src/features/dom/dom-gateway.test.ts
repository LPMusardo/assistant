import { describe, expect, it } from 'vitest';
import { isNavigationError } from './dom-gateway';

describe('isNavigationError', () => {
  it.each([
    'The message port closed before a response was received.',
    'A listener indicated an asynchronous response by returning true, but the message channel closed before a response was received',
    'The page keeping the extension port is moved into back/forward cache, so the message channel is closed.',
    'Could not establish connection. Receiving end does not exist.',
    'Extension context invalidated.',
  ])('reconnaît une navigation : %s', (msg) => {
    expect(isNavigationError(msg)).toBe(true);
  });

  it('ne masque pas les vraies erreurs', () => {
    expect(isNavigationError('Élément 12 introuvable')).toBe(false);
  });
});
