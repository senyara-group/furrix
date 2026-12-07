import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase, fakeSession } from '../test/fakeSupabase';
import { endSessionMemory } from './sessionMemory';
import { matches } from './listSearch';
import AppointmentsArea from '../professionals/appointments/AppointmentsArea';
import * as appointments from '../professionals/appointments/service';
import type { Appointment } from '../professionals/appointments/types';
import GardeArea from '../sitting/Garde';
import * as sitting from '../sitting/service';
import type { MySitting, SittingThread } from '../sitting/types';
import type { PetRow } from '../types/database';

const me = fakeSession().user.id, other = '22222222-2222-4222-8222-222222222222';
afterEach(() => { cleanup(); vi.restoreAllMocks(); endSessionMemory(); window.history.replaceState(null, '', '/'); });

const appointment = (over: Partial<Appointment>): Appointment => ({
  id: 'a', role: 'owner', owner_id: me, professional_id: 'pro', professional_name: 'Cabinet des Tilleuls', owner_name: 'Guillaume', category: 'veterinaire', city: 'Lille',
  pet_id: 'p', pet_name: 'Luna', pet_species: 'chien', pet_breed: 'Épagneul breton', pet_age: null, share_pet: false, service_name: 'Consultation', unit: 'consultation',
  price_cents: 4500, slot_id: 's', starts_at: '2030-12-01T10:00:00Z', ends_at: '2030-12-01T11:00:00Z', status: 'confirmed', message: 'Mon chien boite',
  professional_note: null, cancel_note: null, cancelled_by: null, created_at: '', updated_at: '', ...over,
});
const openAppointments = (owner = me) => render(<AppointmentsArea client={createFakeSupabase().client} owner={owner} params={new URLSearchParams()} pets={[]} />);
const search = (label: RegExp) => screen.getByRole('searchbox', { name: label }) as HTMLInputElement;

describe('recherche locale', () => {
  it('ignore majuscules et accents ; chaque mot doit apparaître', () => {
    expect(matches('epagneul LUNA', ['Luna', 'Épagneul breton'])).toBe(true);
    expect(matches('tilleuls toilettage', ['Cabinet des Tilleuls', 'Consultation'])).toBe(false);
    expect(matches('  ', ['x'])).toBe(true);
  });
});

describe('recherche dans mes rendez-vous', () => {
  it('par établissement et prestation ; côté pro aussi par propriétaire et animal visibles, jamais par message', async () => {
    vi.spyOn(appointments, 'listAppointments').mockResolvedValue([
      appointment({ id: 'a1' }),
      appointment({ id: 'a2', professional_name: 'Salon Patoune', service_name: 'Toilettage complet', pet_name: 'Oscar' }),
      appointment({ id: 'a3', role: 'professional', professional_name: 'Mon cabinet', service_name: 'Vaccin', owner_name: 'Camille', pet_name: 'Pépite', share_pet: true, pet_breed: 'Beagle' }),
    ]);
    openAppointments();
    await screen.findByText('Cabinet des Tilleuls · Consultation');
    fireEvent.change(search(/Rechercher dans mes rendez-vous/), { target: { value: 'TOILETTAGE' } });
    expect(screen.getByText('Salon Patoune · Toilettage complet')).toBeTruthy();
    expect(screen.queryByText('Cabinet des Tilleuls · Consultation')).toBeNull();
    expect(screen.getByText('1 sur 3 correspond.')).toBeTruthy();
    fireEvent.change(search(/Rechercher/), { target: { value: 'camille' } });
    expect(screen.getByText('Mon cabinet · Vaccin')).toBeTruthy();
    fireEvent.change(search(/Rechercher/), { target: { value: 'pepite beagle' } });
    expect(screen.getByText('Mon cabinet · Vaccin')).toBeTruthy();
    fireEvent.change(search(/Rechercher/), { target: { value: 'boite' } });
    expect(screen.getByText('Aucun rendez-vous ne correspond à ta recherche')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Effacer la recherche' })[0]!);
    expect(screen.getByText('Cabinet des Tilleuls · Consultation')).toBeTruthy();
  });

  it('retrouve la recherche au retour d’un rendez-vous, mais pas sur un autre compte', async () => {
    vi.spyOn(appointments, 'listAppointments').mockResolvedValue([appointment({ id: 'a1' })]);
    const first = openAppointments();
    await screen.findByText('Cabinet des Tilleuls · Consultation');
    fireEvent.change(search(/Rechercher/), { target: { value: 'tilleuls' } });
    first.unmount();
    const back = openAppointments();
    await screen.findByText('Cabinet des Tilleuls · Consultation');
    expect(search(/Rechercher/).value).toBe('tilleuls');
    back.unmount();
    openAppointments(other);
    await screen.findByText('Cabinet des Tilleuls · Consultation');
    expect(search(/Rechercher/).value).toBe('');
  });

  it('distingue aucun rendez-vous, problème de chargement et historique partiel', async () => {
    const list = vi.spyOn(appointments, 'listAppointments').mockResolvedValueOnce([]);
    const view = openAppointments();
    expect(await screen.findByText('Aucun rendez-vous pour le moment')).toBeTruthy();
    expect(screen.queryByRole('searchbox')).toBeNull();
    view.unmount();
    list.mockRejectedValueOnce(new Error('réseau'));
    const failed = openAppointments();
    expect(await screen.findByText(/Le chargement a échoué/)).toBeTruthy();
    failed.unmount();
    list.mockResolvedValueOnce(Array.from({ length: 100 }, (_, i) => appointment({ id: 'x' + i })));
    openAppointments();
    expect(await screen.findByText(/Seuls les 100 rendez-vous les plus récents sont chargés/)).toBeTruthy();
  });
});

describe('recherche dans mes gardes', () => {
  const pets = [{ id: 'pepite', owner_id: me, name: 'Pépite', species: 'chien' }] as PetRow[];
  const garde = (over: Partial<MySitting>): MySitting => ({
    id: 'g1', role: 'owner', owner_id: me, sitter_id: 's1', other_name: 'Sam', sitter_kind: 'particulier', sitter_city: 'Lambersart', pet_id: 'pepite', pet_name: 'Pépite',
    pet_species: 'chien', pet_breed: null, pet_age: null, pet_weight: null, pet_photo: null, service: 'chez_gardien', starts_at: '2030-01-03T17:00:00Z', ends_at: '2030-01-05T17:00:00Z',
    units: 2, unit_price_cents: 2000, message: 'Code du portail 1234', status: 'pending', cancelled_by: null, cancel_note: null, responded_at: null, paid_at: null,
    created_at: '', updated_at: '', report_id: null, report_status: null, report_at: null, sitter_photo: null, ...over,
  });
  const thread: SittingThread = { owner_id: me, sitter_id: 's9', role: 'owner', other_name: 'Léa', last_text: 'Mon adresse est 3 rue des Lilas', last_at: null,
    sitting_id: null, sitting_status: null, starts_at: null, ends_at: null };
  const open = (owner = me) => {
    window.history.replaceState(null, '', '/#/garde?vue=mes-gardes');
    return render(<GardeArea client={createFakeSupabase().client} ownerId={owner} pets={pets} />);
  };

  it('par interlocuteur, animal ou formule, sans lire les conversations ; la recherche revient après un détail', async () => {
    vi.spyOn(sitting, 'listMySittings').mockResolvedValue([garde({}), garde({ id: 'g2', role: 'sitter', other_name: 'Hélène', pet_name: 'Oscar', service: 'visite' })]);
    vi.spyOn(sitting, 'listSittingThreads').mockResolvedValue([thread]);
    const view = open();
    await screen.findByText('Pépite chez Sam');
    fireEvent.change(search(/Rechercher dans mes gardes/), { target: { value: 'helene' } });
    expect(screen.getByText('Oscar et Hélène')).toBeTruthy();
    expect(screen.queryByText('Pépite chez Sam')).toBeNull();
    fireEvent.change(search(/Rechercher/), { target: { value: 'chez le gardien' } });
    expect(screen.getByText('Pépite chez Sam')).toBeTruthy();
    fireEvent.change(search(/Rechercher/), { target: { value: 'lilas' } });
    expect(screen.getByText('Aucune garde ne correspond à ta recherche')).toBeTruthy();
    fireEvent.change(search(/Rechercher/), { target: { value: 'portail' } });
    expect(screen.getByText('Aucune garde ne correspond à ta recherche')).toBeTruthy();
    fireEvent.change(search(/Rechercher/), { target: { value: 'lea' } });
    expect(screen.getByText('Léa')).toBeTruthy();
    view.unmount();
    open();
    await screen.findByText('Léa');
    expect(search(/Rechercher/).value).toBe('lea');
    // Les statuts et le classement ne changent pas : les sections restent dans le même ordre.
    fireEvent.change(search(/Rechercher/), { target: { value: '' } });
    const titles = screen.getAllByRole('heading').map((h) => h.textContent);
    expect(titles.indexOf('On te confie')).toBeLessThan(titles.indexOf('Tes demandes'));
  });

  it('la déconnexion vide la recherche', async () => {
    vi.spyOn(sitting, 'listMySittings').mockResolvedValue([garde({})]);
    vi.spyOn(sitting, 'listSittingThreads').mockResolvedValue([]);
    const view = open();
    await screen.findByText('Pépite chez Sam');
    fireEvent.change(search(/Rechercher/), { target: { value: 'sam' } });
    view.unmount();
    endSessionMemory();
    open();
    await screen.findByText('Pépite chez Sam');
    expect(search(/Rechercher/).value).toBe('');
  });
});
