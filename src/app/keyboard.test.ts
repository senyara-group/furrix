import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { keyboardOpen, useKeyboardOpen } from './keyboard';

const initialWidth = window.innerWidth, initialHeight = window.innerHeight;
afterEach(() => {
  cleanup(); vi.unstubAllGlobals(); document.body.replaceChildren();
  Object.defineProperties(window, { innerWidth: { configurable: true, value: initialWidth }, innerHeight: { configurable: true, value: initialHeight } });
});

function viewport(width: number, height: number) {
  Object.defineProperties(window, { innerWidth: { configurable: true, value: width }, innerHeight: { configurable: true, value: height } });
  window.dispatchEvent(new Event('resize'));
}

function setup() {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));
  viewport(400, 900);
  const field = document.createElement('input'); document.body.append(field);
  const hook = renderHook(useKeyboardOpen);
  act(() => field.focus());
  return hook;
}

it('clavier ouvert seulement pendant une saisie qui réduit nettement la hauteur visible', () => {
  expect(keyboardOpen(578, 914, true)).toBe(true); // Android : clavier ouvert sur un champ
  expect(keyboardOpen(578, 914, false)).toBe(false); // hauteur réduite sans saisie (fenêtre partagée)
  expect(keyboardOpen(914, 914, true)).toBe(false); // Retour a fermé le clavier, le champ garde le focus
  expect(keyboardOpen(850, 914, true)).toBe(false); // simple barre d'outils
});

it('une rotation avec le champ encore sélectionné ne laisse pas les onglets masqués', () => {
  const { result } = setup();
  expect(result.current).toBe(false);
  act(() => viewport(900, 450));
  expect(result.current).toBe(false);
  act(() => viewport(900, 250));
  expect(result.current).toBe(true);
  act(() => viewport(900, 450));
  expect(result.current).toBe(false);
  act(() => viewport(400, 900));
  expect(result.current).toBe(false);
});

it('une rotation pendant la saisie garde le clavier détecté, puis rend les onglets à sa fermeture', () => {
  const { result } = setup();
  act(() => viewport(400, 500));
  expect(result.current).toBe(true);
  act(() => viewport(900, 250));
  expect(result.current).toBe(true);
  act(() => viewport(900, 450));
  expect(result.current).toBe(false);
});
