import { describe, expect, it } from 'vitest';
import { resolveAppEntry } from './entry';

describe('entrée publique de l’application', () => {
  it('affiche le nouveau parcours sans variable de sélection', () => {
    expect(resolveAppEntry(undefined, false)).toBe('product');
    expect(resolveAppEntry('', false)).toBe('product');
    expect(resolveAppEntry('auth', false)).toBe('product');
  });
  it('renvoie une ancienne configuration (prototypes retirés) vers le produit, même en développement', () => {
    expect(resolveAppEntry('mvp', false)).toBe('product');
    expect(resolveAppEntry('legacy', false)).toBe('product');
    expect(resolveAppEntry('mvp', true)).toBe('product');
    expect(resolveAppEntry('legacy', true)).toBe('product');
  });
  it('ne permet pas à un aperçu de contourner la session en production', () => {
    expect(resolveAppEntry('home-preview', false)).toBe('unavailable');
    expect(resolveAppEntry('home-preview', true)).toBe('home-preview');
    expect(resolveAppEntry('typo', false)).toBe('unavailable');
    expect(resolveAppEntry('platform-check', false)).toBe('platform-check');
  });
});
