import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import AuthApplication from './AuthApplication';
import { createFakeSupabase } from '../test/fakeSupabase';

afterEach(() => { cleanup(); window.history.replaceState(null, '', '/'); });

it.each(['retour', 'interrompu'])('retour Stripe hors application (%s) : consigne de fermer la page, pas d’invitation à repayer', async (kind) => {
  window.history.replaceState(null, '', `/#/garde?vue=mes-gardes&paiement=${kind}`);
  render(<AuthApplication client={createFakeSupabase().client} documents={null} privateBeta />);
  await screen.findByRole('heading', { name: 'Heureux de te retrouver.' });
  expect(screen.getByText('Retour de la page de paiement')).toBeTruthy();
  expect(screen.getByText(/ferme simplement cette page/)).toBeTruthy();
  expect(screen.getByText(/Ne paie pas une deuxième fois/)).toBeTruthy();
});

it('connexion ordinaire : pas de consigne de paiement', async () => {
  window.history.replaceState(null, '', '/#/garde?vue=mes-gardes');
  render(<AuthApplication client={createFakeSupabase().client} documents={null} privateBeta />);
  await screen.findByRole('heading', { name: 'Heureux de te retrouver.' });
  expect(screen.queryByText('Retour de la page de paiement')).toBeNull();
});
