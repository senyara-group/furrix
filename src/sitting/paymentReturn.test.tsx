import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FurrixClient } from '../services/supabaseClient';
import * as service from './service';
import { CheckoutPanel } from './CheckoutPanel';
import { markCheckoutStart, PaymentReturnNotice, readCheckoutStart, returnKind, SETTLE_DELAYS, useCheckoutSettle } from './paymentReturn';
import { openSecureBrowser } from '../platform/secureBrowser';
import type { MySitting } from './types';
vi.mock('../platform/secureBrowser', () => ({ openSecureBrowser: vi.fn(async () => () => {}) }));

const id = '10000000-0000-4000-8000-000000000001';
const client = {} as FurrixClient;
const row = (over: Partial<MySitting> = {}): MySitting => ({ id, role: 'owner', owner_id: 'o', sitter_id: 's', other_name: 'Sam', sitter_kind: 'particulier', sitter_city: 'Lille', pet_id: 'p', pet_name: 'Pépite', pet_species: 'chien', pet_breed: null, pet_age: null, pet_weight: null, pet_photo: null, service: 'chez_gardien',
  starts_at: new Date(Date.now() + 2 * 86400000).toISOString(), ends_at: new Date(Date.now() + 3 * 86400000).toISOString(), units: 1, unit_price_cents: 2000, status: 'accepted', message: null, cancelled_by: null, cancel_note: null, responded_at: null, paid_at: null,
  created_at: '2026-11-19T10:00:00Z', updated_at: '2026-11-19T10:00:00Z', report_id: null, report_status: null, report_at: null, sitter_photo: null, ...over });
const total = SETTLE_DELAYS.reduce((a, b) => a + b, 0);
const flush = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const noRepay = () => {
  expect(screen.queryByRole('button', { name: /Ouvrir Stripe|Payer/ })).toBeNull();
  expect(document.body.textContent).not.toMatch(/a échoué|paiement refusé|Payer à nouveau/i);
};

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: false }); sessionStorage.clear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

it('repère de retour : identifiant seulement, expire après deux heures, refuse une valeur abîmée', () => {
  const now = Date.now();
  markCheckoutStart(id, now);
  expect(readCheckoutStart(now + 60_000)).toBe(id);
  expect(readCheckoutStart(now + 2 * 3600_000 + 1)).toBeNull();
  sessionStorage.setItem('furrix:checkout-return', '{"id":"https://checkout.stripe.com/x","at":1}');
  expect(readCheckoutStart()).toBeNull();
  sessionStorage.setItem('furrix:checkout-return', 'pas du json');
  expect(readCheckoutStart()).toBeNull();
});

it('paramètre de retour lu depuis l’adresse fixée par le serveur', () => {
  expect(returnKind('#/garde?vue=mes-gardes&paiement=retour')).toBe('retour');
  expect(returnKind('#/garde?vue=mes-gardes&paiement=interrompu')).toBe('interrompu');
  expect(returnKind('#/garde?vue=mes-gardes&paiement=paye')).toBeNull();
});

it('confirmation arrivée après quelques secondes : « en cours » puis « confirmé », sans invitation à repayer', async () => {
  markCheckoutStart(id);
  const read = vi.spyOn(service, 'listMySittings').mockResolvedValueOnce([row()]).mockResolvedValueOnce([row()]).mockResolvedValue([row({ status: 'confirmed', paid_at: new Date().toISOString() })]);
  const settled = vi.fn();
  render(<PaymentReturnNotice client={client} kind="retour" onSettled={settled} />);
  await flush();
  expect(screen.getByText('Paiement en cours de vérification')).toBeTruthy(); noRepay();
  await flush(SETTLE_DELAYS[0]! + SETTLE_DELAYS[1]!);
  expect(screen.getByText('Paiement confirmé')).toBeTruthy();
  expect(screen.getByText(/la garde de Pépite est réservée/)).toBeTruthy();
  expect(settled).toHaveBeenCalledTimes(1);
  // Arrêt des relectures dès la confirmation, et repère effacé.
  const calls = read.mock.calls.length;
  await flush(total);
  expect(read.mock.calls.length).toBe(calls);
  expect(readCheckoutStart()).toBeNull();
});

it('confirmation en retard : jamais « échec », pas de deuxième paiement proposé, actualisation possible', async () => {
  markCheckoutStart(id);
  const read = vi.spyOn(service, 'listMySittings').mockResolvedValue([row()]);
  render(<PaymentReturnNotice client={client} kind="retour" />);
  await flush(total + 1000);
  expect(screen.getByText('Vérification du paiement en cours')).toBeTruthy();
  expect(screen.getByText(/Ce n’est pas un échec/)).toBeTruthy();
  expect(screen.getByText(/Ne paie pas une deuxième fois/)).toBeTruthy();
  noRepay();
  expect(read).toHaveBeenCalledTimes(SETTLE_DELAYS.length + 1);
  // Le repère reste : un rechargement reprend la vérification.
  expect(readCheckoutStart()).toBe(id);
  read.mockResolvedValue([row({ status: 'confirmed' })]);
  await act(async () => { screen.getByRole('button', { name: 'Actualiser' }).click(); });
  await flush();
  expect(screen.getByText('Paiement confirmé')).toBeTruthy();
});

it('coupure de connexion pendant la vérification : message neutre, pas d’échec annoncé', async () => {
  markCheckoutStart(id);
  vi.spyOn(service, 'listMySittings').mockRejectedValue(new Error('réseau'));
  render(<PaymentReturnNotice client={client} kind="retour" />);
  await flush(total);
  expect(screen.getByText(/La connexion semble interrompue/)).toBeTruthy();
  expect(screen.getByText(/Ce n’est pas un échec/)).toBeTruthy();
  noRepay();
});

it('confirmation reçue plusieurs fois : un seul passage à « confirmé »', async () => {
  markCheckoutStart(id);
  const confirmed = row({ status: 'confirmed' });
  vi.spyOn(service, 'listMySittings').mockResolvedValue([confirmed]);
  const settled = vi.fn();
  render(<PaymentReturnNotice client={client} kind="retour" onSettled={settled} />);
  await flush(total);
  expect(screen.getAllByText('Paiement confirmé')).toHaveLength(1);
  expect(settled).toHaveBeenCalledTimes(1);
});

it('demande close entre-temps : pas de paiement relancé', async () => {
  markCheckoutStart(id);
  vi.spyOn(service, 'listMySittings').mockResolvedValue([row({ status: 'withdrawn' })]);
  render(<PaymentReturnNotice client={client} kind="retour" />);
  await flush();
  expect(screen.getByText('Cette demande n’attend plus de paiement')).toBeTruthy(); noRepay();
});

it('retour « interrompu » : rien n’est confirmé, reprise de la même page proposée', async () => {
  markCheckoutStart(id);
  const read = vi.spyOn(service, 'listMySittings');
  render(<PaymentReturnNotice client={client} kind="interrompu" />);
  expect(screen.getByText('Paiement non terminé')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Revenir au paiement' }).getAttribute('href')).toBe(`#/garde?vue=paiement&demande=${id}`);
  expect(read).not.toHaveBeenCalled();
});

it('retour sans repère (autre appareil ou onglet) : consigne générale, aucune lecture supposée', () => {
  const read = vi.spyOn(service, 'listMySittings');
  render(<PaymentReturnNotice client={client} kind="retour" />);
  expect(screen.getByText(/ne paie pas une deuxième fois/)).toBeTruthy();
  expect(read).not.toHaveBeenCalled();
});

it('fermeture de l’écran : les relectures s’arrêtent', async () => {
  markCheckoutStart(id);
  const read = vi.spyOn(service, 'listMySittings').mockResolvedValue([row()]);
  const view = render(<PaymentReturnNotice client={client} kind="retour" />);
  await flush();
  view.unmount();
  const calls = read.mock.calls.length;
  await flush(total);
  expect(read.mock.calls.length).toBe(calls);
});

it('mobile : fermeture du navigateur Stripe → vérification sans bouton de paiement, puis réouverture seulement si la confirmation tarde', async () => {
  let closed!: () => void;
  vi.mocked(openSecureBrowser).mockImplementation(async (_url, onClose) => { closed = onClose; return () => {}; });
  const checkout = await import('./checkout');
  vi.spyOn(checkout, 'prepareSittingCheckout').mockResolvedValue('https://checkout.stripe.com/c/pay/cs_test_fictif');
  vi.spyOn(service, 'listMySittings').mockResolvedValue([row()]);
  render(<CheckoutPanel client={client} s={row()} onChange={vi.fn()} />);
  await act(async () => { screen.getByRole('button', { name: 'Ouvrir Stripe en mode test' }).click(); });
  await flush();
  await act(async () => { closed(); });
  await flush();
  expect(screen.getByText('Paiement en cours de vérification')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Ouvrir Stripe|Rouvrir/ })).toBeNull();
  await flush(total);
  expect(screen.getByText('Confirmation pas encore reçue')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Rouvrir la page de paiement' })).toBeTruthy();
});

it('application fermée puis rouverte sur le paiement : la vérification reprend d’elle-même', async () => {
  markCheckoutStart(id);
  vi.spyOn(service, 'listMySittings').mockResolvedValue([row()]);
  render(<CheckoutPanel client={client} s={row()} onChange={vi.fn()} />);
  await flush();
  expect(screen.getByText('Paiement en cours de vérification')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Ouvrir Stripe en mode test' })).toBeNull();
});

it('application remise au premier plan sans événement de fermeture : une relecture confirme uniquement depuis la base', async () => {
  markCheckoutStart(id);
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  vi.spyOn(service, 'listMySittings')
    .mockResolvedValueOnce([row()])
    .mockResolvedValue([row({ status: 'confirmed', paid_at: new Date().toISOString() })]);
  render(<CheckoutPanel client={client} s={row()} onChange={vi.fn()} />);
  await flush();
  hidden.mockReturnValue(false);
  document.dispatchEvent(new Event('visibilitychange'));
  await flush();
  expect(screen.getByText('Paiement confirmé')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Ouvrir Stripe|Rouvrir/ })).toBeNull();
  hidden.mockRestore();
});

it('retour au premier plan sans repère Stripe : aucune relecture et le paiement reste disponible', async () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  const read = vi.spyOn(service, 'listMySittings');
  render(<CheckoutPanel client={client} s={row()} onChange={vi.fn()} />);
  hidden.mockReturnValue(false);
  document.dispatchEvent(new Event('visibilitychange'));
  await flush();
  expect(read).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Ouvrir Stripe en mode test' })).toBeTruthy();
  hidden.mockRestore();
});

it('téléphone : le repère survit à la fermeture de l’application (localStorage), même contenu minimal', async () => {
  const { Capacitor } = await import('@capacitor/core');
  const native = vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
  localStorage.clear();
  markCheckoutStart(id);
  expect(sessionStorage.length).toBe(0);
  expect(Object.keys(JSON.parse(localStorage.getItem('furrix:checkout-return')!)).sort()).toEqual(['at', 'id']);
  expect(readCheckoutStart()).toBe(id);
  native.mockRestore();
  localStorage.clear();
});

const otherId = '10000000-0000-4000-8000-000000000002';

it('une réponse tardive de la garde A ne modifie pas le suivi de la garde B', async () => {
  let resolve!: (rows: MySitting[]) => void;
  const read = vi.spyOn(service, 'listMySittings').mockImplementationOnce(() => new Promise(r => { resolve = r; }));
  const notify = vi.fn();
  markCheckoutStart(id);
  const hook = renderHook(({ requestId }) => useCheckoutSettle(client, requestId, notify), { initialProps: { requestId: id } });
  act(() => hook.result.current.start());
  hook.rerender({ requestId: otherId });
  markCheckoutStart(otherId);
  await act(async () => { resolve([row({ status: 'confirmed' })]); });
  expect(hook.result.current.phase).toBe('idle');
  expect(hook.result.current.sitting).toBeNull();
  expect(notify).not.toHaveBeenCalled();
  expect(readCheckoutStart()).toBe(otherId);
  await flush(total);
  expect(read).toHaveBeenCalledTimes(1);
});

it('la confirmation de A ne supprime pas le repère plus récent de B', async () => {
  let resolve!: (rows: MySitting[]) => void;
  vi.spyOn(service, 'listMySittings').mockImplementationOnce(() => new Promise(r => { resolve = r; }));
  markCheckoutStart(id);
  render(<PaymentReturnNotice client={client} kind="retour" />);
  markCheckoutStart(otherId);
  await act(async () => { resolve([row({ status: 'confirmed' })]); });
  expect(screen.getByText('Paiement confirmé')).toBeTruthy();
  expect(readCheckoutStart()).toBe(otherId);
});

it('une demande introuvable après Stripe bloque toute nouvelle préparation de paiement', async () => {
  markCheckoutStart(id);
  const read = vi.spyOn(service, 'listMySittings').mockResolvedValue([]);
  const checkout = await import('./checkout');
  const prepare = vi.spyOn(checkout, 'prepareSittingCheckout');
  render(<CheckoutPanel client={client} s={row()} onChange={vi.fn()} />);
  await flush();
  expect(screen.getByText('Paiement indisponible')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Ouvrir Stripe|Rouvrir|Réessayer la préparation/ })).toBeNull();
  await act(async () => { screen.getByRole('button', { name: 'Actualiser le suivi du paiement' }).click(); });
  await flush();
  expect(read).toHaveBeenCalledTimes(2);
  expect(prepare).not.toHaveBeenCalled();
});

it('deux échecs réseau après une demande introuvable ne permettent pas de relancer Stripe', async () => {
  markCheckoutStart(id);
  vi.spyOn(service, 'listMySittings').mockResolvedValueOnce([]).mockRejectedValue(new Error('réseau'));
  render(<CheckoutPanel client={client} s={row()} onChange={vi.fn()} />);
  await flush();
  await act(async () => { screen.getByRole('button', { name: 'Actualiser le suivi du paiement' }).click(); });
  await flush(total);
  expect(screen.getByText('Confirmation pas encore reçue')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Ouvrir Stripe|Rouvrir|Réessayer la préparation/ })).toBeNull();
});
