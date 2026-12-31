import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createFakeSupabase } from '../test/fakeSupabase';
import { SittingView } from './Sitting';
import * as service from './service';
import type { MySitting, SittingUpdate } from './types';

const now = Date.now();
const row: MySitting = {
  id: 'g1', role: 'sitter', owner_id: 'owner', sitter_id: 'sitter', other_name: 'Alex', sitter_kind: 'particulier', sitter_city: 'Lille',
  pet_id: 'p1', pet_name: 'Luna', pet_species: 'chien', pet_breed: null, pet_age: null, pet_weight: null, pet_photo: null,
  service: 'chez_gardien', starts_at: new Date(now - 3600_000).toISOString(), ends_at: new Date(now + 3600_000).toISOString(),
  units: 1, unit_price_cents: 2000, status: 'confirmed', message: null, cancelled_by: null, cancel_note: null, responded_at: null,
  paid_at: new Date(now - 7200_000).toISOString(), created_at: new Date(now - 86400_000).toISOString(), updated_at: new Date(now - 7200_000).toISOString(),
  report_id: null, report_status: null, report_at: null, sitter_photo: null,
};
const news = (id: number, text: string): SittingUpdate => ({ id, sitting_id: row.id, author_id: row.sitter_id, text, created_at: new Date(now + id * 1000).toISOString() });
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void;
  const promise = new Promise<T>((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}
const open = (role: 'owner' | 'sitter' = 'sitter') => render(<SittingView client={createFakeSupabase().client} s={{ ...row, role }} onChange={vi.fn()} />);
const field = () => screen.getByLabelText('Donner des nouvelles de Luna') as HTMLTextAreaElement;
const publish = () => screen.getByRole('button', { name: 'Publier' }) as HTMLButtonElement;
const refresh = () => screen.getByRole('button', { name: 'Actualiser les nouvelles' }) as HTMLButtonElement;
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('attend une lecture valide et verrouille l’envoi : une publication confirmée ne disparaît pas', async () => {
  const initial = deferred<SittingUpdate[]>(), saving = deferred<SittingUpdate>();
  vi.spyOn(service, 'listSittingUpdates').mockReturnValue(initial.promise);
  const send = vi.spyOn(service, 'addSittingUpdate').mockReturnValue(saving.promise);
  open();
  fireEvent.change(field(), { target: { value: 'Luna a bien mangé.' } });
  expect(publish().disabled).toBe(true);
  await act(async () => initial.resolve([news(1, 'Une balade dans le parc.')]));
  expect(publish().disabled).toBe(false);
  const button = publish();
  fireEvent.click(button); fireEvent.click(button);
  expect(send).toHaveBeenCalledTimes(1);
  expect(field().disabled).toBe(true);
  expect(refresh().disabled).toBe(true);
  fireEvent.change(field(), { target: { value: 'Autre texte' } });
  await act(async () => saving.resolve(news(2, 'Luna a bien mangé.')));
  expect(screen.getByText('Luna a bien mangé.')).toBeTruthy();
  expect(screen.getByText('Une balade dans le parc.')).toBeTruthy();
  expect(field().value).toBe('');
});

it('réponse perdue : conserve le texte, interdit une relance avant actualisation et montre la publication retrouvée', async () => {
  const list = vi.spyOn(service, 'listSittingUpdates').mockResolvedValueOnce([])
    .mockRejectedValueOnce(new Error('réseau')).mockResolvedValue([news(1, 'Luna dort paisiblement.')]);
  const send = vi.spyOn(service, 'addSittingUpdate').mockRejectedValue(new Error('réponse perdue'));
  open();
  await screen.findByText(/Pas encore de nouvelles/);
  fireEvent.change(field(), { target: { value: 'Luna dort paisiblement.' } });
  fireEvent.click(publish());
  await screen.findByText('Envoi non confirmé');
  expect(field().value).toBe('Luna dort paisiblement.');
  expect(publish().disabled).toBe(true);
  fireEvent.click(refresh());
  await screen.findByText('Les nouvelles n’ont pas pu être chargées.');
  expect(publish().disabled).toBe(true);
  fireEvent.click(refresh());
  await screen.findByText('Luna dort paisiblement.');
  expect(field().value).toBe('Luna dort paisiblement.');
  expect(list).toHaveBeenCalledTimes(3);
  expect(send).toHaveBeenCalledTimes(1);
  expect(publish().disabled).toBe(true);
  expect(screen.getByText(/Une nouvelle identique figure maintenant/)).toBeTruthy();
  fireEvent.change(field(), { target: { value: 'Luna vient de se réveiller.' } });
  expect(publish().disabled).toBe(false);
});

it('le propriétaire peut relire les dernières nouvelles sans action de publication', async () => {
  vi.spyOn(service, 'listSittingUpdates').mockResolvedValueOnce([news(1, 'Une balade.')])
    .mockResolvedValue([news(2, 'Son repas est terminé.'), news(1, 'Une balade.')]);
  const send = vi.spyOn(service, 'addSittingUpdate');
  open('owner');
  await screen.findByText('Une balade.');
  fireEvent.click(refresh());
  await screen.findByText('Son repas est terminé.');
  expect(screen.getAllByText('Une balade.')).toHaveLength(1);
  expect(screen.queryByRole('button', { name: 'Publier' })).toBeNull();
  expect(send).not.toHaveBeenCalled();
});
