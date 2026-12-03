import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase } from '../test/fakeSupabase';
import { addRecentTown, clearRecentTowns, recentTowns } from './recentTownsStore';
import { endSessionMemory } from '../app/sessionMemory';
import ProfessionalsArea from '../professionals/ProfessionalsArea';
import * as pro from '../professionals/service';
import GardeArea from '../sitting/Garde';
import * as sitting from '../sitting/service';
import * as location from '../meetings/location';
import type { PetRow } from '../types/database';

const a = '11111111-1111-4111-8111-111111111111', b = '22222222-2222-4222-8222-222222222222';
const lille = { label: 'Lille · 59000', latitude: 50.63, longitude: 3.06 };
const roubaix = { label: 'Roubaix · 59100', latitude: 50.69, longitude: 3.18 };

beforeEach(() => { vi.spyOn(window, 'scrollTo').mockImplementation(() => {}); sessionStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); endSessionMemory(); window.history.replaceState(null, '', '/'); });

describe('communes récentes : mémoire de session', () => {
  it('garde cinq communes au plus, la plus récente d’abord, sans doublon (accents et majuscules compris)', () => {
    for (const [i, name] of ['Lille', 'Roubaix', 'Tourcoing', 'Lens', 'Arras', 'Douai'].entries())
      addRecentTown(a, { label: name, latitude: 50 + i / 10, longitude: 3 });
    addRecentTown(a, { label: 'ARRAS', latitude: 50.29, longitude: 2.78 });
    expect(recentTowns(a).map((t) => t.label)).toEqual(['ARRAS', 'Douai', 'Lens', 'Tourcoing', 'Roubaix']);
    addRecentTown(a, { label: 'Évry', latitude: 48.6, longitude: 2.4 });
    addRecentTown(a, { label: 'evry', latitude: 48.6, longitude: 2.4 });
    expect(recentTowns(a).filter((t) => t.label.toLowerCase().endsWith('vry'))).toHaveLength(1);
  });

  it('exclut la position de l’appareil et isole les comptes', () => {
    addRecentTown(a, { label: 'Autour de ma position', latitude: 50.6, longitude: 3 });
    expect(recentTowns(a)).toEqual([]);
    addRecentTown(a, lille);
    expect(recentTowns(b)).toEqual([]);
    // Un autre compte a ouvert la recherche : la liste du premier est oubliée.
    expect(recentTowns(a)).toEqual([]);
  });

  it('s’efface sur demande et à la déconnexion, sans rien écrire dans le navigateur', () => {
    const local = vi.spyOn(Storage.prototype, 'setItem');
    addRecentTown(a, lille);
    clearRecentTowns(a);
    expect(recentTowns(a)).toEqual([]);
    addRecentTown(a, lille);
    endSessionMemory();
    expect(recentTowns(a)).toEqual([]);
    expect(local).not.toHaveBeenCalled();
  });
});

describe('Services : sélection rapide', () => {
  it('relance une seule recherche sur la commune connue, sans géocodage, en gardant la catégorie', async () => {
    const search = vi.spyOn(pro, 'searchProfessionals').mockResolvedValue([]);
    const geocode = vi.spyOn(location, 'locateTown');
    addRecentTown(a, roubaix);
    addRecentTown(a, lille);
    render(<ProfessionalsArea client={createFakeSupabase().client} owner={a} />);
    const recent = await screen.findByRole('group', { name: 'Communes récentes' });
    expect(within(recent).getAllByRole('button').map((x) => x.textContent)).toEqual(['Lille · 59000', 'Roubaix · 59100', 'Effacer la liste']);
    fireEvent.click(screen.getByRole('button', { name: 'Toilettage' }));
    fireEvent.click(within(recent).getByRole('button', { name: 'Roubaix · 59100' }));
    await waitFor(() => expect(search).toHaveBeenCalledTimes(1));
    expect(search).toHaveBeenCalledWith(expect.anything(), { latitude: 50.69, longitude: 3.18 }, expect.any(Number), 'toilettage');
    expect(geocode).not.toHaveBeenCalled();
    fireEvent.click(within(recent).getByRole('button', { name: 'Effacer la liste' }));
    expect(screen.queryByRole('group', { name: 'Communes récentes' })).toBeNull();
  });

  it('une commune cherchée à la main rejoint la liste, la position GPS jamais', async () => {
    vi.spyOn(pro, 'searchProfessionals').mockResolvedValue([]);
    vi.spyOn(location, 'approximateLocation').mockResolvedValue({ latitude: 50.6, longitude: 3.1 });
    vi.spyOn(location, 'locateTown').mockResolvedValue({ ...lille });
    render(<ProfessionalsArea client={createFakeSupabase().client} owner={a} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Utiliser ma position' }));
    await waitFor(() => expect(location.approximateLocation).toHaveBeenCalled());
    await act(async () => {});
    expect(recentTowns(a)).toEqual([]);
    fireEvent.change(screen.getByLabelText('Ville ou code postal'), { target: { value: 'Lille' } });
    fireEvent.click(screen.getByRole('button', { name: 'Trouver la ville' }));
    await waitFor(() => expect(recentTowns(a).map((t) => t.label)).toEqual(['Lille · 59000']));
  });
});

describe('Garde : sélection rapide', () => {
  it('remplit le lieu sans géocodage ni recherche tant que les critères ne sont pas appliqués', async () => {
    const search = vi.spyOn(sitting, 'searchSitters').mockResolvedValue([]);
    const geocode = vi.spyOn(location, 'locateTown');
    addRecentTown(a, lille);
    const pets = [{ id: 'p', owner_id: a, name: 'Luna', species: 'chien' } as PetRow];
    window.history.replaceState(null, '', '/#/garde');
    render(<GardeArea client={createFakeSupabase().client} ownerId={a} pets={pets} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Lille · 59000' }));
    expect(screen.getByText('Recherche autour de : Lille · 59000')).toBeTruthy();
    expect((screen.getByLabelText('Ville ou code postal') as HTMLInputElement).value).toBe('Lille');
    expect(geocode).not.toHaveBeenCalled();
    expect(search).not.toHaveBeenCalled();
    expect(Object.keys(sessionStorage).some((k) => /recent/i.test(k))).toBe(false);
  });
});
