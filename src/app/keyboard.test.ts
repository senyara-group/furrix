import { expect, it } from 'vitest';
import { keyboardOpen } from './keyboard';

it('clavier ouvert seulement pendant une saisie qui réduit nettement la hauteur visible', () => {
  expect(keyboardOpen(578, 914, true)).toBe(true); // Android : clavier ouvert sur un champ
  expect(keyboardOpen(578, 914, false)).toBe(false); // hauteur réduite sans saisie (fenêtre partagée)
  expect(keyboardOpen(914, 914, true)).toBe(false); // Retour a fermé le clavier, le champ garde le focus
  expect(keyboardOpen(850, 914, true)).toBe(false); // simple barre d'outils
});
