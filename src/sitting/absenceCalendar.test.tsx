import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase, fakeSession } from '../test/fakeSupabase';
import * as service from './service';
import GardeArea from './Garde';
import { AbsenceCalendar, dayInfo } from './AbsenceCalendar';
import type { MySitting, SitterAbsence, SitterProfile } from './types';

const ALL = [1, 2, 3, 4, 5, 6, 7];
// Lundi 2 décembre 2030.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2030-12-02T10:00:00')); vi.spyOn(window, 'scrollTo').mockImplementation(() => {}); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const stay = { id: 'g', role: 'sitter', owner_id: 'o', sitter_id: 'moi', other_name: 'Marie', pet_name: 'Rex', status: 'confirmed',
  starts_at: new Date('2030-12-10T18:00:00').toISOString(), ends_at: new Date('2030-12-12T10:00:00').toISOString() } as MySitting;

describe('état d’un jour', () => {
  const saved = { weekdays: [1, 2, 3, 4, 5], absences: [{ starts_on: '2030-12-04', ends_on: '2030-12-05' }] };
  it('distingue disponible, absent, jour non proposé et passé', () => {
    expect(dayInfo('2030-12-03', saved, saved).state).toBe('free');
    expect(dayInfo('2030-12-04', saved, saved)).toMatchObject({ state: 'absent', pending: false });
    expect(dayInfo('2030-12-07', saved, saved).state).toBe('off');
    expect(dayInfo('2030-12-01', saved, saved).state).toBe('past');
  });
  it('signale ce qui n’est pas encore enregistré : ajout, retrait, jours proposés', () => {
    const added = { ...saved, absences: [...saved.absences, { starts_on: '2030-12-09', ends_on: '2030-12-09' }] };
    expect(dayInfo('2030-12-09', added, saved)).toMatchObject({ state: 'absent', pending: true });
    const removed = { ...saved, absences: [] };
    expect(dayInfo('2030-12-04', removed, saved)).toMatchObject({ state: 'free', pending: true });
    expect(dayInfo('2030-12-07', { ...saved, weekdays: ALL }, saved)).toMatchObject({ state: 'free', pending: true });
  });
});

describe('calendrier des disponibilités', () => {
  const saved = { weekdays: ALL, absences: [{ starts_on: '2030-12-20', ends_on: '2030-12-24' }] as SitterAbsence[] };
  const show = (absences: SitterAbsence[] = saved.absences, onChange = vi.fn()) => {
    render(<AbsenceCalendar client={createFakeSupabase().client} weekdays={ALL} absences={absences} saved={saved} onChange={onChange} />);
    return onChange;
  };

  it('montre le mois, avec un état écrit pour chaque jour', async () => {
    vi.spyOn(service, 'listMySittings').mockResolvedValue([]);
    show();
    expect(screen.getByRole('heading', { name: 'décembre 2030' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'vendredi 20 décembre : Absent' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'mardi 3 décembre : Disponible' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'dimanche 1 décembre : Passé' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText(/Modifications en cours/)).toBeNull();
    expect(await screen.findByText('Enregistrée')).toBeTruthy();
  });

  it('un ajout et un retrait restent « non enregistrés », et le retrait peut être annulé', () => {
    vi.spyOn(service, 'listMySittings').mockResolvedValue([]);
    const added = { starts_on: '2030-12-09', ends_on: '2030-12-09' };
    const onChange = show([added]);
    expect(screen.getByText(/Modifications en cours, pas encore enregistrées/)).toBeTruthy();
    expect(screen.getByText('Ajoutée, non enregistrée')).toBeTruthy();
    expect(screen.getByText('Retirée, non enregistrée')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'lundi 9 décembre : Absent, non enregistré' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'vendredi 20 décembre : Disponible, non enregistré' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Garder la période/ }));
    expect(onChange).toHaveBeenCalledWith([added, saved.absences[0]]);
  });

  it('un jour touché remplit « Du » puis « Au », et l’ajout reste la commande habituelle', () => {
    vi.spyOn(service, 'listMySittings').mockResolvedValue([]);
    const onChange = show();
    fireEvent.click(screen.getByRole('button', { name: 'lundi 9 décembre : Disponible' }));
    fireEvent.click(screen.getByRole('button', { name: 'mercredi 11 décembre : Disponible' }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter la période' }));
    expect(onChange).toHaveBeenCalledWith([{ starts_on: '2030-12-09', ends_on: '2030-12-11' }, saved.absences[0]]);
  });

  it('une absence sur une garde prévue ne l’annule pas, et le dit', async () => {
    vi.spyOn(service, 'listMySittings').mockResolvedValue([stay]);
    const update = vi.spyOn(service, 'updateSittingRequest');
    show([{ starts_on: '2030-12-11', ends_on: '2030-12-11' }]);
    expect(await screen.findByText(/La garde de Rex \(Marie\) reste prévue : l’absence ne l’annule pas/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /mercredi 11 décembre : Absent, non enregistré ; garde de Rex \(confirmée\)/ })).toBeTruthy();
    expect(update).not.toHaveBeenCalled();
  });

  it('navigue de mois en mois, sans revenir avant le mois en cours', () => {
    vi.spyOn(service, 'listMySittings').mockResolvedValue([]);
    show();
    expect((screen.getByRole('button', { name: 'Mois précédent' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Mois suivant' }));
    expect(screen.getByRole('heading', { name: 'janvier 2031' })).toBeTruthy();
  });
});

it('après « Enregistrer », les changements apparaissent enregistrés ; aucune garde n’est touchée', async () => {
  const me = fakeSession().user.id;
  const profile: SitterProfile = { user_id: me, kind: 'particulier', bio: 'Maison avec jardin, balades matin et soir.', city: 'Lille', latitude: 50.63, longitude: 3.06,
    species: ['chien'], max_weight_kg: null, outdoor: 'jardin', active: true, photo: null, weekdays: ALL, capacity: 1, created_at: '', updated_at: '' };
  vi.spyOn(service, 'mySitterProfile').mockResolvedValue({ profile, services: [{ service: 'chez_gardien', price_cents: 2000 }], absences: [] });
  vi.spyOn(service, 'listMySittings').mockResolvedValue([{ ...stay, sitter_id: me }]);
  const save = vi.spyOn(service, 'saveSitterOffer').mockResolvedValue(profile);
  const update = vi.spyOn(service, 'updateSittingRequest');
  window.history.replaceState(null, '', '/#/garde?vue=profil');
  render(<GardeArea client={createFakeSupabase().client} ownerId={me} pets={[]} />);
  fireEvent.click(await screen.findByRole('button', { name: 'mercredi 11 décembre : Disponible ; garde de Rex (confirmée)' }));
  fireEvent.click(screen.getByRole('button', { name: 'Ajouter la période' }));
  const list = screen.getByRole('button', { name: /Retirer la période/ }).closest('li')!;
  expect(within(list).getByText('Ajoutée, non enregistrée')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  await screen.findByText('Profil enregistré');
  expect(within(list).getByText('Enregistrée')).toBeTruthy();
  expect(screen.queryByText(/Modifications en cours/)).toBeNull();
  expect(save).toHaveBeenCalledWith(expect.anything(), expect.anything(), { weekdays: ALL, capacity: 1, absences: [{ starts_on: '2030-12-11', ends_on: '2030-12-11' }] });
  expect(update).not.toHaveBeenCalled();
});
