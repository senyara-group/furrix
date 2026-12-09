import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase, fakeSession } from '../test/fakeSupabase';
import { endSessionMemory } from './sessionMemory';
import { rememberPlace, takePlace } from './resultsPlace';
import GardeArea from '../sitting/Garde';
import * as sitting from '../sitting/service';
import type { SitterResult } from '../sitting/types';
import ProfessionalsArea from '../professionals/ProfessionalsArea';
import * as pros from '../professionals/service';
import * as location from '../meetings/location';
import type { Professional } from '../professionals/types';
import type { PetRow } from '../types/database';

const me = fakeSession().user.id;
const local = (days: number, h: number) => { const d = new Date(Date.now() + days * 86400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(h).padStart(2, '0')}:00`; };
const sitter = (id: string, name: string, km: number): SitterResult => ({
  sitter_id: id, name, kind: 'particulier', city: 'Lille', bio: 'Maison avec jardin, balades matin et soir.', distance_km: km, species: ['chien'], max_weight_kg: null,
  outdoor: 'jardin', services: [{ service: 'chez_gardien', price_cents: 2000 }], price_cents: 2000, busy: false, photo: null, weekdays: [1, 2, 3, 4, 5, 6, 7], capacity: 1,
});
const many = Array.from({ length: 12 }, (_, i) => sitter(`s${i}`, `Gardien ${i}`, i + 1));
const pets = [{ id: 'pepite', owner_id: me, name: 'Pépite', species: 'chien' }] as PetRow[];
const withPlace = (radius = 10) => sessionStorage.setItem(`furrix:garde-search:${me}`, JSON.stringify({ pet: 'pepite', service: 'chez_gardien', starts: local(3, 18), ends: local(5, 18), radius,
  place: { label: 'Lille · 59000', latitude: 50.63, longitude: 3.06 } }));
const navigate = async (hash: string) => { window.location.hash = hash; await waitFor(() => expect(window.location.hash).toBe(hash)); };

let scrolled: string[] = [];
beforeEach(() => {
  sessionStorage.clear(); scrolled = [];
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  Element.prototype.scrollIntoView = function (this: Element) { scrolled.push((this as HTMLElement).dataset.id ?? ''); };
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => { cb(0); return 0; });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); endSessionMemory(); window.history.replaceState(null, '', '/'); });

describe('place dans les résultats', () => {
  it('ne vaut que pour la même liste, le même compte et les mêmes critères, une seule fois', () => {
    rememberPlace(me, 'garde', 'A', 's3');
    expect(takePlace('autre', 'garde', 'A')).toBeNull();
    rememberPlace(me, 'garde', 'A', 's3');
    expect(takePlace(me, 'garde', 'B')).toBeNull();
    expect(takePlace(me, 'garde', 'A')).toBeNull();
    rememberPlace(me, 'garde', 'A', 's3', Date.now() - 31 * 60_000);
    expect(takePlace(me, 'garde', 'A')).toBeNull();
    rememberPlace(me, 'garde', 'A', 's3');
    expect(takePlace(me, 'garde', 'A')).toBe('s3');
    expect(takePlace(me, 'garde', 'A')).toBeNull();
  });

  it('Garde : au retour d’une fiche, critères, filtres et gardien consulté sont retrouvés, sans redemander la position', async () => {
    withPlace();
    const search = vi.spyOn(sitting, 'searchSitters').mockResolvedValue(many);
    vi.spyOn(sitting, 'getSitter').mockResolvedValue(many[8]!);
    const gps = vi.spyOn(location, 'approximateLocation');
    window.history.replaceState(null, '', '/#/garde');
    render(<GardeArea client={createFakeSupabase().client} ownerId={me} pets={pets} />);
    await screen.findAllByText('Gardien 8');
    fireEvent.click(screen.getByRole('button', { name: 'Filtres' }));
    fireEvent.click(screen.getByRole('button', { name: 'Avec jardin' }));
    fireEvent.click(screen.getByRole('button', { name: 'Voir les résultats' }));
    fireEvent.click(document.querySelector('[data-id="s8"]')!);
    await screen.findByRole('button', { name: 'Demander une garde' });
    await navigate('#/garde');
    await screen.findAllByText('Gardien 8');
    await waitFor(() => expect(scrolled).toContain('s8'));
    expect((document.activeElement as HTMLElement).dataset.id).toBe('s8');
    expect(screen.getByRole('button', { name: 'Filtres (1)' })).toBeTruthy();
    expect(gps).not.toHaveBeenCalled();
    expect(search).toHaveBeenCalledTimes(2);
  });

  it('Garde : un gardien disparu n’est pas restauré, et la fiche consultée est signalée absente', async () => {
    withPlace();
    vi.spyOn(sitting, 'searchSitters').mockResolvedValueOnce(many).mockResolvedValueOnce(many.filter((s) => s.sitter_id !== 's8'));
    vi.spyOn(sitting, 'getSitter').mockResolvedValue(many[8]!);
    window.history.replaceState(null, '', '/#/garde');
    render(<GardeArea client={createFakeSupabase().client} ownerId={me} pets={pets} />);
    await screen.findAllByText('Gardien 8');
    fireEvent.click(document.querySelector('[data-id="s8"]')!);
    await screen.findByRole('button', { name: 'Demander une garde' });
    await navigate('#/garde');
    expect(await screen.findByText(/Le gardien que tu consultais n’apparaît plus/)).toBeTruthy();
    expect(scrolled).not.toContain('s8');
  });

  it('Services : la liste revient sur l’activité consultée ; d’autres critères ne restaurent rien', async () => {
    const pro = (id: string, name: string, km: number): Professional => ({ professional_id: id, name, category: 'veterinaire', city: 'Lille', bio: 'Présentation.', species: ['chien'],
      hours: '', accessibility: '', phone: null, website: null, services: [{ name: 'Consultation', unit: 'consultation', price_cents: null }], distance_km: km, latitude: 50.63, longitude: 3.06 });
    const list = Array.from({ length: 10 }, (_, i) => pro(`p${i}`, `Cabinet ${i}`, i + 1));
    vi.spyOn(location, 'locateTown').mockResolvedValue({ latitude: 50.63, longitude: 3.06, label: 'Lille · 59000' });
    vi.spyOn(pros, 'searchProfessionals').mockResolvedValue(list);
    vi.spyOn(pros, 'getProfessional').mockResolvedValue(list[6]!);
    window.history.replaceState(null, '', '/#/services');
    render(<ProfessionalsArea client={createFakeSupabase().client} owner={me} />);
    fireEvent.change(screen.getByLabelText('Ville ou code postal'), { target: { value: 'Lille' } });
    fireEvent.click(screen.getByRole('button', { name: 'Trouver la ville' }));
    const row = await screen.findByRole('link', { name: /Cabinet 6/ });
    fireEvent.click(row);
    await navigate(row.getAttribute('href')!);
    await screen.findByRole('heading', { name: 'Cabinet 6' });
    await navigate('#/services');
    await screen.findByRole('link', { name: /Cabinet 6/ });
    await waitFor(() => expect(scrolled).toContain('p6'));
    expect((document.activeElement as HTMLElement).dataset.id).toBe('p6');

    scrolled = [];
    fireEvent.click(screen.getByRole('link', { name: /Cabinet 6/ }));
    await navigate('#/services?professionnel=p6');
    await screen.findByRole('heading', { name: 'Cabinet 6' });
    await navigate('#/services');
    await screen.findByRole('link', { name: /Cabinet 6/ });
    // Autres critères (rayon) : la place gardée ne vaut plus.
    const radius = within(screen.getByRole('group', { name: /Rayon|Distance/ }));
    fireEvent.click(radius.getAllByRole('button').find((b) => b.getAttribute('aria-pressed') !== 'true')!);
    await waitFor(() => expect(pros.searchProfessionals).toHaveBeenCalledTimes(4));
    expect(scrolled.filter((id) => id === 'p6').length).toBeLessThanOrEqual(1);
  });
});
