import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase } from '../test/fakeSupabase';
import * as service from './service';
import { hoursOn, SittingPlanning } from './Planning';
import type { MySitting } from './types';

const base = {
  owner_id: 'moi', sitter_id: 'g', sitter_kind: 'particulier', sitter_city: 'Lille', pet_id: 'p', pet_species: 'chien', pet_breed: null, pet_age: null, pet_weight: null,
  pet_photo: null, service: 'chez_gardien', units: 1, unit_price_cents: 2000, message: 'Message privé à ne pas afficher', cancelled_by: null, cancel_note: null, responded_at: null,
  paid_at: null, created_at: '2030-11-20T10:00:00Z', updated_at: '2030-11-20T10:00:00Z', report_id: null, report_status: null, report_at: null, sitter_photo: null,
} as const;
const at = (s: string) => new Date(s).toISOString();
const sitting = (id: string, over: Partial<MySitting>): MySitting => ({ ...base, id, role: 'owner', other_name: 'Paul', pet_name: 'Luna', status: 'confirmed',
  starts_at: at('2030-12-02T09:00'), ends_at: at('2030-12-02T18:00'), ...over } as MySitting);
const list = [
  sitting('confiee', {}),
  sitting('accueillie', { role: 'sitter', owner_id: 'o', sitter_id: 'moi', other_name: 'Marie', pet_name: 'Rex', status: 'accepted', service: 'visite', starts_at: at('2030-12-02T14:00'), ends_at: at('2030-12-02T15:00') }),
  sitting('longue', { pet_name: 'Milo', starts_at: at('2030-12-01T18:00'), ends_at: at('2030-12-04T10:00') }),
  sitting('refusee', { pet_name: 'Nala', status: 'declined', starts_at: at('2030-12-02T10:00'), ends_at: at('2030-12-02T11:00') }),
];

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2030-12-01T08:00:00')); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });
const show = (props: Partial<Parameters<typeof SittingPlanning>[0]> = {}) =>
  render(<SittingPlanning client={createFakeSupabase().client} period="jour" date="2030-12-02" onPeriod={vi.fn()} {...props} />);

describe('planning des gardes', () => {
  it('distingue confiées et accueillies, avec le statut réel ; une demande acceptée n’est pas confirmée', async () => {
    vi.spyOn(service, 'listMySittings').mockResolvedValue(list);
    show();
    const day = await screen.findByRole('list', { name: /2 décembre/ });
    const items = within(day).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    const rex = items.find((i) => i.textContent?.includes('Rex'))!;
    expect(within(rex).getByText('Accueillie · de Marie')).toBeTruthy();
    expect(within(rex).getByText('Acceptée · paiement attendu')).toBeTruthy();
    expect(within(rex).getByText(/Pas encore confirmée/)).toBeTruthy();
    expect(within(rex).queryByText('Confirmée')).toBeNull();
    const luna = items.find((i) => i.textContent?.includes('Luna'))!;
    expect(within(luna).getByText('Confiée à Paul')).toBeTruthy();
    expect(within(luna).getByText('Confirmée')).toBeTruthy();
    expect(within(luna).getByText('09:00 → 18:00')).toBeTruthy();
    expect(screen.queryByText(/Message privé/)).toBeNull();
  });

  it('chaque garde ouvre son suivi existant, avec le retour vers la même période', async () => {
    vi.spyOn(service, 'listMySittings').mockResolvedValue(list);
    show({ period: 'semaine' });
    const luna = await screen.findAllByRole('link', { name: /Luna/ });
    expect(luna[0]!.getAttribute('href')).toBe('#/garde?vue=suivi&demande=confiee&depuis=planning&periode=semaine&date=2030-12-02');
  });

  it('filtre les gardes confiées ou accueillies, et cache les demandes closes sauf demande', async () => {
    vi.spyOn(service, 'listMySittings').mockResolvedValue(list);
    show();
    await screen.findByText('Rex', { exact: false });
    expect(screen.queryByText('Nala', { exact: false })).toBeNull();
    expect(screen.getByText('1 demande close masquée sur cette période.')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Afficher aussi les demandes closes' }));
    expect(screen.getByText('Refusée')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Accueillies' }));
    expect(screen.queryByText('Luna', { exact: false })).toBeNull();
    expect(screen.getByText('Rex', { exact: false })).toBeTruthy();
  });

  it('une garde sur plusieurs jours apparaît chaque jour avec ses vraies heures', () => {
    const long = list[2]!;
    expect(hoursOn(long, '2030-12-01')).toBe('À partir de 18:00');
    expect(hoursOn(long, '2030-12-02')).toBe('Toute la journée');
    expect(hoursOn(long, '2030-12-04')).toBe('Jusqu’à 10:00');
  });

  it('distingue l’échec du chargement et permet de réessayer', async () => {
    const load = vi.spyOn(service, 'listMySittings').mockRejectedValueOnce(new Error('hors ligne')).mockResolvedValue([]);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Réessayer' }));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('Aucune garde ce jour-là')).toBeTruthy();
  });

  it('changer de période passe par l’adresse, sans recharger les gardes', async () => {
    const load = vi.spyOn(service, 'listMySittings').mockResolvedValue(list);
    const onPeriod = vi.fn();
    show({ onPeriod });
    await screen.findByText('Rex', { exact: false });
    fireEvent.click(screen.getByRole('button', { name: 'Jour suivant' }));
    expect(onPeriod).toHaveBeenCalledWith('jour', '2030-12-03');
    fireEvent.click(screen.getByRole('button', { name: 'Semaine' }));
    expect(onPeriod).toHaveBeenCalledWith('semaine', '2030-12-02');
    expect(load).toHaveBeenCalledTimes(1);
  });
});
