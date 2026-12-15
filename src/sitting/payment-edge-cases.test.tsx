import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createFakeSupabase } from '../test/fakeSupabase';
import type { FurrixClient } from '../services/supabaseClient';
import { CheckoutPanel } from './CheckoutPanel';
import * as checkout from './checkout';
import { openSecureBrowser } from '../platform/secureBrowser';
import type { MySitting } from './types';
vi.mock('../platform/secureBrowser', () => ({ openSecureBrowser: vi.fn(async () => () => {}) }));

/** Cas limites côté application, en complément des tests serveur et de concurrence PostgreSQL existants. */
const id = '10000000-0000-4000-8000-000000000001';
const link = 'https://checkout.stripe.com/c/pay/cs_test_fictif';
const row = (over: Partial<MySitting> = {}): MySitting => ({ id, role: 'owner', owner_id: 'o', sitter_id: 's', other_name: 'Sam', sitter_kind: 'particulier', sitter_city: 'Lille', pet_id: 'p', pet_name: 'Pépite', pet_species: 'chien', pet_breed: null, pet_age: null, pet_weight: null, pet_photo: null, service: 'chez_gardien',
  starts_at: new Date(Date.now() + 2 * 86400000).toISOString(), ends_at: new Date(Date.now() + 3 * 86400000).toISOString(), units: 1, unit_price_cents: 2000, status: 'accepted', message: null, cancelled_by: null, cancel_note: null, responded_at: null, paid_at: null,
  created_at: '2026-11-19T10:00:00Z', updated_at: '2026-11-19T10:00:00Z', report_id: null, report_status: null, report_at: null, sitter_photo: null, ...over });
afterEach(() => { cleanup(); sessionStorage.clear(); vi.restoreAllMocks(); vi.mocked(openSecureBrowser).mockReset(); vi.mocked(openSecureBrowser).mockResolvedValue(() => {}); });

it('deux onglets lancent le paiement en même temps : le second voit « préparation en cours », sans lien ouvert', async () => {
  const fake = (data: unknown, error: unknown) => ({ functions: { invoke: vi.fn(async () => ({ data, error })) } }) as unknown as FurrixClient;
  const first = fake({ status: 'checkout_ready', url: link }, null);
  const second = fake(null, { name: 'FunctionsHttpError', context: new Response(JSON.stringify({ status: 'busy' }), { status: 409 }) });
  await expect(checkout.prepareSittingCheckout(first, id)).resolves.toBe(link);
  await expect(checkout.prepareSittingCheckout(second, id)).rejects.toMatchObject({ problem: 'busy' });
  vi.spyOn(checkout, 'prepareSittingCheckout').mockRejectedValue(new checkout.SittingCheckoutError('busy'));
  render(<CheckoutPanel client={createFakeSupabase().client} s={row()} onChange={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Ouvrir Stripe en mode test' }));
  expect(await screen.findByText('Préparation déjà en cours')).toBeTruthy();
  expect(openSecureBrowser).not.toHaveBeenCalled();
});

it('session déjà payée dans un autre onglet : rapprochement, jamais de nouvelle page ni de relance', async () => {
  vi.spyOn(checkout, 'prepareSittingCheckout').mockRejectedValue(new checkout.SittingCheckoutError('reconciliation_required'));
  render(<CheckoutPanel client={createFakeSupabase().client} s={row()} onChange={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Ouvrir Stripe en mode test' }));
  expect(await screen.findByText('Vérification du paiement nécessaire')).toBeTruthy();
  expect(screen.getByText(/Ne recommence pas le paiement/)).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Réessayer la préparation' }) as HTMLButtonElement).disabled).toBe(true);
  expect(openSecureBrowser).not.toHaveBeenCalled();
});

it('coupure pendant la préparation puis reprise : même demande envoyée, aucune donnée de paiement côté client', async () => {
  const invoke = vi.fn().mockRejectedValueOnce(new Error('réseau')).mockResolvedValue({ data: { status: 'checkout_ready', url: link }, error: null });
  const client = { functions: { invoke } } as unknown as FurrixClient;
  await expect(checkout.prepareSittingCheckout(client, id)).rejects.toMatchObject({ problem: 'network' });
  await expect(checkout.prepareSittingCheckout(client, id)).resolves.toBe(link);
  expect(invoke.mock.calls.map((c) => c[1])).toEqual([{ body: { request_id: id } }, { body: { request_id: id } }]);
});

it('demande devenue confirmée pendant l’affichage (paiement fait ailleurs) : plus de bouton actif', async () => {
  const { rerender } = render(<CheckoutPanel client={createFakeSupabase().client} s={row()} onChange={vi.fn()} />);
  rerender(<CheckoutPanel client={createFakeSupabase().client} s={row({ status: 'confirmed', paid_at: new Date().toISOString() })} onChange={vi.fn()} />);
  await waitFor(() => expect(screen.getByText(/n’est pas payable/)).toBeTruthy());
  expect((screen.getByRole('button', { name: 'Ouvrir Stripe en mode test' }) as HTMLButtonElement).disabled).toBe(true);
});
