import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FurrixClient } from '../services/supabaseClient';
import { PaymentOperations, PaymentOperatorEntry } from './PaymentOperations';
import { finalAnswer, pendingResolution, plannedAction, runResolution, type PaymentDossier, type PaymentReview } from './operator';

const attempt = '20000000-0000-4000-8000-000000000002';
const review = (over: Partial<PaymentReview> = {}): PaymentReview => ({ attempt_id: attempt, sitting_id: 's1', reason: 'cancellation_interrupted', payment_state: 'prepared', cancellation_action: 'withdraw', cancellation_state: 'pending',
  sitting_status: 'accepted', service: 'visite', starts_at: '2026-12-20T09:00:00Z', amount_cents: 4000, prepared_at: 1765800000, expires_at: 1765803600, has_session: true,
  checkout_busy: false, cancellation_busy: false, resolution_busy: false, last_event_at: null, ...over });
const dossier = (over: Partial<PaymentDossier> = {}): PaymentDossier => ({ attempt_id: attempt, sitting_id: 's1', reason: 'cancellation_interrupted', payment_state: 'prepared', amount_cents: 4000, application_fee_cents: 500,
  commission_basis_points: 1250, units: 2, unit_price_cents: 2000, prepared_at: 1765800000, expires_at: 1765803600, paid_at: null, has_session: true, has_payment_intent: false, checkout_busy: false,
  sitting: { status: 'accepted', service: 'visite', starts_at: '2026-12-20T09:00:00Z', ends_at: '2026-12-21T09:00:00Z', paid_at: null },
  cancellation: { action: 'withdraw', result: 'pending', by: 'owner', created_at: '2026-12-15T10:00:00Z', busy: false }, events: [], resolutions: [], closure: null, ...over });

type Rpc = (name: string, args?: unknown) => Promise<{ data: unknown; error: unknown }>;
function fake({ operator = true, rows = [review()], d = dossier(), invoke }: { operator?: boolean; rows?: PaymentReview[] | ((args: unknown) => PaymentReview[]); d?: PaymentDossier; invoke?: ReturnType<typeof vi.fn> } = {}) {
  const rpc = vi.fn<Rpc>(async (name, args) => {
    if (name === 'is_sitting_payment_operator') return { data: operator, error: null };
    if (!operator) return { data: null, error: { code: '42501' } };
    if (name === 'operator_sitting_payment_reviews') return { data: typeof rows === 'function' ? rows(args) : rows, error: null };
    if (name === 'operator_sitting_payment_dossier') return { data: d, error: null };
    return { data: null, error: { code: 'XX' } };
  });
  const fn = invoke ?? vi.fn(async () => ({ data: { status: 'done' }, error: null }));
  return { rpc, invoke: fn, client: { rpc, functions: { invoke: fn } } as unknown as FurrixClient };
}
beforeEach(() => { localStorage.clear(); window.location.hash = '#/compte'; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('entrée et écran cachés pour un compte non opérateur', async () => {
  const f = fake({ operator: false });
  const { container } = render(<PaymentOperatorEntry client={f.client} />);
  await waitFor(() => expect(f.rpc).toHaveBeenCalledWith('is_sitting_payment_operator'));
  expect(container.textContent).toBe('');
  render(<PaymentOperations client={f.client} dossier={null} />);
  expect(await screen.findByText('Accès réservé')).toBeTruthy();
  expect(f.rpc).not.toHaveBeenCalledWith('operator_sitting_payment_reviews', expect.anything());
});

it('base non migrée : l’entrée reste cachée, sans erreur', async () => {
  const rpc = vi.fn(async () => ({ data: null, error: { code: 'PGRST202' } }));
  const { container } = render(<PaymentOperatorEntry client={{ rpc } as unknown as FurrixClient} />);
  await waitFor(() => expect(rpc).toHaveBeenCalled());
  expect(container.textContent).toBe('');
});

it('liste : motif expliqué, lien vers le dossier, lecture seule', async () => {
  const f = fake();
  render(<PaymentOperations client={f.client} dossier={null} />);
  const link = await screen.findByRole('link', { name: /Retrait ou refus interrompu/ });
  expect(link.getAttribute('href')).toBe(`#/compte?vue=paiements&dossier=${attempt}`);
  expect(f.invoke).not.toHaveBeenCalled();
});

it('liste vide : message clair', async () => {
  render(<PaymentOperations client={fake({ rows: [] }).client} dossier={null} />);
  expect(await screen.findByText('Aucun dossier à vérifier')).toBeTruthy();
});

it('charger la suite : curseur de la dernière ligne et aucun doublon', async () => {
  const first = Array.from({ length: 50 }, (_, i) => review({ attempt_id: `20000000-0000-4000-8000-${String(i).padStart(12, '0')}`, prepared_at: 1765800000 + i }));
  const last = first[49]!;
  const second = [last, review({ attempt_id: '30000000-0000-4000-8000-000000000003', reason: 'creation_unknown', prepared_at: 1765900000 })];
  const f = fake({ rows: (args) => ((args as { p_after_id?: string }).p_after_id ? second : first) });
  render(<PaymentOperations client={f.client} dossier={null} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Charger la suite' }));
  await screen.findByRole('link', { name: /Création du paiement incertaine/ });
  expect(f.rpc).toHaveBeenLastCalledWith('operator_sitting_payment_reviews', { p_limit: 50, p_after_prepared_at: last.prepared_at, p_after_id: last.attempt_id });
  expect(screen.getAllByRole('link')).toHaveLength(51);
});

it.each<[string, Partial<PaymentDossier>, string]>([
  ['payé', { payment_state: 'paid', sitting: { ...dossier().sitting, status: 'confirmed' } }, 'none'],
  ['demande close', { sitting: { ...dossier().sitting, status: 'withdrawn' } }, 'none'],
  ['sans page Stripe', { has_session: false, reason: 'creation_unknown' }, 'none'],
  ['retrait déjà terminé', { cancellation: { ...dossier().cancellation!, result: 'expired' } }, 'none'],
  ['retrait en attente', {}, 'close'],
  ['sans retrait', { cancellation: null, reason: 'checkout_deadline_passed' }, 'inspect'],
])('action prévue (%s)', (_, over, kind) => { expect(plannedAction(dossier(over)).kind).toBe(kind); });

it('aucune action ne permet de déclarer un paiement réussi', () => {
  for (const d of [dossier(), dossier({ cancellation: null }), dossier({ has_session: false })]) {
    const p = plannedAction(d);
    expect(p.kind === 'none' ? '' : p.label).not.toMatch(/réussi|payé|confirmer le paiement/i);
  }
});

it('explication puis confirmation avant d’agir ; un seul appel malgré un double clic', async () => {
  let resolve!: (v: unknown) => void;
  const invoke = vi.fn(() => new Promise((r) => { resolve = r; }));
  const f = fake({ invoke });
  render(<PaymentOperations client={f.client} dossier={attempt} />);
  expect(await screen.findByText(/Si rien n’a été payé, il la ferme puis termine le retrait demandé par le propriétaire/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Terminer le retrait' }));
  expect(invoke).not.toHaveBeenCalled();
  const confirm = screen.getByRole('button', { name: 'Confirmer : terminer le retrait' });
  fireEvent.click(confirm); fireEvent.click(confirm);
  await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
  const body = (invoke.mock.calls[0] as unknown as [string, { body: { attempt_id: string; request_id: string } }])[1].body;
  expect(Object.keys(body).sort()).toEqual(['attempt_id', 'request_id']);
  expect(body.attempt_id).toBe(attempt);
  resolve({ data: { status: 'done' }, error: null });
  expect(await screen.findByText('Dossier clos')).toBeTruthy();
  expect(pendingResolution(attempt)).toBeNull();
});

it('coupure réseau : la reprise réutilise la même référence, même après fermeture de l’écran', async () => {
  const invoke = vi.fn(async () => { throw Error('réseau'); });
  const f = fake({ invoke });
  const view = render(<PaymentOperations client={f.client} dossier={attempt} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Terminer le retrait' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirmer : terminer le retrait' }));
  expect(await screen.findByText('Connexion interrompue')).toBeTruthy();
  const first = pendingResolution(attempt);
  expect(first).toMatch(/^[0-9a-f-]{36}$/);
  view.unmount();
  invoke.mockImplementation(async () => ({ data: { status: 'held' }, error: null }) as never);
  render(<PaymentOperations client={f.client} dossier={attempt} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Reprendre l’intervention' }));
  expect(await screen.findByText('Vérification enregistrée')).toBeTruthy();
  const ids = invoke.mock.calls.map((c) => (c as unknown as [string, { body: { request_id: string } }])[1].body.request_id);
  expect(ids).toEqual([first, first]);
  expect(pendingResolution(attempt)).toBeNull();
});

it('dossier sans page Stripe : pas de bouton d’action, procédure manuelle indiquée', async () => {
  render(<PaymentOperations client={fake({ d: dossier({ has_session: false, reason: 'creation_unknown', cancellation: null }) }).client} dossier={attempt} />);
  expect(await screen.findByText(/Furrix ne cherche jamais une page au hasard/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Vérifier chez Stripe|Terminer/ })).toBeNull();
});

it('traitement en cours : l’action reste bloquée', async () => {
  render(<PaymentOperations client={fake({ d: dossier({ checkout_busy: true }) }).client} dossier={attempt} />);
  expect((await screen.findByRole('button', { name: 'Terminer le retrait' }) as HTMLButtonElement).disabled).toBe(true);
});

it.each([
  [{ data: { status: 'held' }, error: null }, 'held'],
  [{ data: null, error: { name: 'FunctionsHttpError', context: new Response(JSON.stringify({ status: 'busy', detail: 'privé' }), { status: 409 }) } }, 'busy'],
  [{ data: null, error: { name: 'FunctionsHttpError', context: new Response('x', { status: 401 }) } }, 'unauthorized'],
  [{ data: null, error: { name: 'FunctionsFetchError' } }, 'network'],
  [{ data: { status: 'paid' }, error: null }, 'unavailable'],
])('réponse serveur %# traduite sans détail privé', async (reply, expected) => {
  const client = { functions: { invoke: vi.fn(async () => reply) } } as unknown as FurrixClient;
  expect(await runResolution(client, attempt, attempt)).toBe(expected);
});

it('seules les réponses définitives oublient la référence', () => {
  expect(['done', 'held', 'request_unavailable', 'forbidden', 'invalid'].every((a) => finalAnswer(a as never))).toBe(true);
  expect(['network', 'unavailable', 'busy', 'retry_required', 'unauthorized'].some((a) => finalAnswer(a as never))).toBe(false);
});
