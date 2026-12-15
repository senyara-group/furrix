import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
const native = vi.hoisted(() => ({ back: null as null | (() => void), exit: vi.fn(async () => {}), remove: vi.fn(async () => {}) }));
vi.mock('@capacitor/core', async (original) => ({ ...(await original<typeof import('@capacitor/core')>()), Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' } }));
vi.mock('@capacitor/app', () => ({ App: {
  addListener: vi.fn(async (event: string, callback: () => void) => { if (event === 'backButton') native.back = callback; return { remove: native.remove }; }),
  exitApp: native.exit, getLaunchUrl: vi.fn(async () => undefined), getState: vi.fn(async () => ({ isActive: true })),
} }));
// L'initialisation mobile (liens profonds, rafraîchissement de session) n'est pas l'objet de ce test.
vi.mock('../platform/nativeAuth', () => ({ startNativeAuth: vi.fn(async () => () => {}) }));
import AuthApplication from './AuthApplication';
import { createFakeSupabase } from '../test/fakeSupabase';

afterEach(() => { cleanup(); native.back = null; native.exit.mockClear(); window.history.replaceState(null, '', '/'); });

it('Retour Android hors connexion : « Créer un compte » ramène à la connexion, puis Retour quitte l’appli', async () => {
  const fake = createFakeSupabase();
  render(<AuthApplication client={fake.client} documents={null} privateBeta />);
  await screen.findByRole('heading', { name: 'Heureux de te retrouver.' });
  await waitFor(() => expect(native.back).not.toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'Créer un compte' }));
  await screen.findByRole('heading', { name: 'Bienvenue chez Furrix.' });
  native.back!();
  await screen.findByRole('heading', { name: 'Heureux de te retrouver.' });
  expect(native.exit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Mot de passe oublié ?' }));
  await screen.findByRole('heading', { name: 'Retrouvons ton compte.' });
  native.back!();
  await screen.findByRole('heading', { name: 'Heureux de te retrouver.' });
  native.back!();
  expect(native.exit).toHaveBeenCalledTimes(1);
});
