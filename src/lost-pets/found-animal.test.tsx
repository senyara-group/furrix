import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createFakeSupabase } from '../test/fakeSupabase';
import { FoundAnimalAssist } from './FoundAnimalAssist';
import LostPetsArea from './LostPetsArea';
import * as api from './service';
import { lostHref, readLostRoute } from './links';
import type { LostAlert } from './types';

const owner = '10000000-0000-0000-0000-000000000001';
const base: LostAlert = {
  id: '30000000-0000-0000-0000-000000000001', reporter_id: 'other', pet_id: 'pet',
  display_name: 'Luna', species: 'chien', city: 'Lille', latitude: 50.63, longitude: 3.06,
  last_seen_at: '2026-11-19T12:00:00Z', description: 'Collier bleu', instructions: null,
  photo_path: null, radius_km: 25, status: 'lost', is_mine: false,
};
const alert = (n: number, patch: Partial<LostAlert> = {}): LostAlert => ({ ...base,
  id: `30000000-0000-0000-0000-${String(n).padStart(12, '0')}`, ...patch });
const choose = (city = ' Lille ', species = 'Chien') => {
  fireEvent.change(screen.getByLabelText('Commune de l’observation'), { target: { value: city } });
  fireEvent.click(screen.getByRole('combobox', { name: 'Espèce observée' }));
  fireEvent.click(screen.getByRole('option', { name: species }));
};
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Rechercher les alertes' }));
const mount = () => {
  const fake = createFakeSupabase();
  const open = vi.fn();
  render(<FoundAnimalAssist client={fake.client} openAlert={open} />);
  return { fake, open };
};
afterEach(() => { cleanup(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

it('ne lance rien avant action explicite et exige une commune et une espèce', () => {
  const list = vi.spyOn(api, 'listLost').mockResolvedValue([]);
  mount();
  submit();
  expect(screen.getByText('Renseigne la commune et l’espèce de l’animal.')).toBeTruthy();
  expect(list).not.toHaveBeenCalled();
});

it('retient uniquement les alertes actives de la commune et de l’espèce, hors propres animaux', async () => {
  const list = vi.spyOn(api, 'listLost').mockResolvedValue([
    base, alert(2, { display_name: 'Milo', status: 'found' }), alert(3, { display_name: 'Tigrou', species: 'chat' }),
    alert(4, { display_name: 'Rex', is_mine: true }), alert(5, { display_name: 'Nina', city: 'Arras' }),
    alert(6, { display_name: 'Nala', status: 'closed' }),
  ]);
  const { fake, open } = mount();
  choose(); submit();
  const button = await screen.findByRole('button', { name: 'Comparer l’alerte de Luna' });
  expect(list).toHaveBeenCalledWith(fake.client, 'Lille', undefined);
  expect(screen.getByText(/ne prouvent pas l’identité/)).toBeTruthy();
  for (const name of ['Milo', 'Tigrou', 'Rex', 'Nina', 'Nala']) expect(screen.queryByText(name)).toBeNull();
  fireEvent.click(button);
  expect(open).toHaveBeenCalledWith(base.id);
});

it('page suivante possible même si aucune annonce correspondante dans la première page', async () => {
  const first = Array.from({ length: 30 }, (_, i) => alert(100 + i, { species: 'chat' }));
  const list = vi.spyOn(api, 'listLost').mockResolvedValueOnce(first).mockResolvedValueOnce([base, base]);
  mount(); choose(); submit();
  await screen.findByText(/Aucune correspondance dans les pages/);
  fireEvent.click(screen.getByRole('button', { name: 'Voir d’autres alertes' }));
  await screen.findByRole('button', { name: 'Comparer l’alerte de Luna' });
  expect(list.mock.calls[1]?.[2]).toBe(first[29]?.id);
  expect(screen.getAllByRole('button', { name: 'Comparer l’alerte de Luna' })).toHaveLength(1);
  expect(screen.queryByRole('button', { name: 'Voir d’autres alertes' })).toBeNull();
});

it('ignore une ancienne réponse quand les critères changent', async () => {
  let finish!: (value: LostAlert[]) => void;
  vi.spyOn(api, 'listLost').mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValueOnce([]);
  mount(); choose(); submit();
  fireEvent.change(screen.getByLabelText('Commune de l’observation'), { target: { value: 'Arras' } });
  submit();
  await screen.findByText('Aucune alerte compatible dans les résultats consultés.');
  await act(async () => finish([base]));
  expect(screen.queryByRole('button', { name: 'Comparer l’alerte de Luna' })).toBeNull();
});

it('distingue erreur de recherche et absence de résultat, conserve l’orientation', async () => {
  vi.spyOn(api, 'listLost').mockRejectedValueOnce(Error('hors ligne')).mockResolvedValueOnce([]);
  mount(); choose(); submit();
  await screen.findByText('La recherche est indisponible. Réessaie plus tard.');
  expect(screen.queryByText('Aucune alerte compatible dans les résultats consultés.')).toBeNull();
  expect(screen.getByText('Si tu ne reconnais pas l’animal')).toBeTruthy();
  submit();
  await screen.findByText('Aucune alerte compatible dans les résultats consultés.');
});

it('ouvre le parcours trouvé depuis le routeur et rejoint la fiche réelle pour une observation', async () => {
  const fake = createFakeSupabase();
  const list = vi.spyOn(api, 'listLost').mockResolvedValue([base]);
  vi.spyOn(api, 'listSightings').mockResolvedValue([]);
  window.history.replaceState(null, '', '/' + lostHref('found'));
  const sighting = vi.spyOn(api, 'addSighting');
  render(<LostPetsArea client={fake.client} owner={owner} pets={[]} />);
  expect(readLostRoute(window.location.hash).tab).toBe('found');
  expect(list).not.toHaveBeenCalled();
  choose(); submit();
  fireEvent.click(await screen.findByRole('button', { name: 'Comparer l’alerte de Luna' }));
  await waitFor(() => expect(window.location.hash).toBe(lostHref('found', base.id)));
  await screen.findByRole('heading', { name: 'Luna' });
  expect(sighting).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Revenir aux alertes' }));
  await screen.findByRole('button', { name: 'Comparer l’alerte de Luna' });
  expect((screen.getByLabelText('Commune de l’observation') as HTMLInputElement).value).toBe(' Lille ');
});

it('conserve les correspondances précédentes si la page suivante échoue puis reprend le même curseur', async () => {
  const first = [base, ...Array.from({ length: 29 }, (_, i) => alert(100 + i, { species: 'chat' }))];
  const list = vi.spyOn(api, 'listLost').mockResolvedValueOnce(first)
    .mockRejectedValueOnce(Error('hors ligne')).mockResolvedValueOnce([alert(9, { display_name: 'Nina' })]);
  mount(); choose(); submit();
  await screen.findByRole('button', { name: 'Comparer l’alerte de Luna' });
  fireEvent.click(screen.getByRole('button', { name: 'Voir d’autres alertes' }));
  await screen.findByText('La suite des alertes n’a pas pu être chargée. Réessaie.');
  expect(screen.getByRole('button', { name: 'Comparer l’alerte de Luna' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Voir d’autres alertes' }));
  await screen.findByRole('button', { name: 'Comparer l’alerte de Nina' });
  expect(list.mock.calls[1]?.[2]).toBe(first[29]?.id);
  expect(list.mock.calls[2]?.[2]).toBe(first[29]?.id);
});

it('efface critères et résultats au changement de compte, même avec le même client', async () => {
  const fake = createFakeSupabase();
  vi.spyOn(api, 'listLost').mockResolvedValue([base]);
  window.history.replaceState(null, '', '/' + lostHref('found'));
  const { rerender } = render(<LostPetsArea client={fake.client} owner={owner} pets={[]} />);
  choose(); submit();
  await screen.findByRole('button', { name: 'Comparer l’alerte de Luna' });
  rerender(<LostPetsArea client={fake.client} owner="20000000-0000-0000-0000-000000000002" pets={[]} />);
  expect(screen.queryByRole('button', { name: 'Comparer l’alerte de Luna' })).toBeNull();
  expect((screen.getByLabelText('Commune de l’observation') as HTMLInputElement).value).toBe('');
});
