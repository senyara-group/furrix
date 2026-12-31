import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createFakeSupabase } from '../test/fakeSupabase';
import type { PetRow } from '../types/database';
import type { Criteria } from './Search';
import { RequestForm } from './Sitter';
import * as service from './service';
import type { SitterResult, SittingRequest } from './types';

const sitter: SitterResult = {
  sitter_id: 's1', name: 'Sam', kind: 'particulier', city: 'Lille', bio: '', distance_km: 3,
  species: ['chien'], max_weight_kg: null, outdoor: 'jardin_clos', services: [{ service: 'chez_gardien', price_cents: 2000 }, { service: 'visite', price_cents: 1200 }],
  price_cents: 2000, busy: false, photo: null, weekdays: [1, 2, 3, 4, 5, 6, 7], capacity: 1,
};
const pets = [{ id: 'p1', owner_id: 'owner', name: 'Luna', species: 'chien' }] as PetRow[];
const storage = 'furrix:garde-draft:owner:s1';
const local = (days: number) => {
  const d = new Date(Date.now() + days * 86400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T10:00`;
};
const criteria: Criteria = { pet: 'p1', service: 'chez_gardien', starts: local(3), ends: local(5), radius: 10, place: null };
const saved = { id: 'g1' } as SittingRequest;
const pending = () => {
  let resolve!: (value: SittingRequest) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<SittingRequest>((ok, fail) => { resolve = ok; reject = fail; });
  const send = vi.spyOn(service, 'createSittingRequest').mockReturnValueOnce(promise);
  return { send, resolve, reject };
};
const open = () => {
  const onSent = vi.fn();
  return { ...render(<RequestForm client={createFakeSupabase().client} sitter={sitter} pets={pets} criteria={criteria} onBack={vi.fn()} onSent={onSent} />), onSent };
};
const message = () => screen.getByLabelText(/Message à Sam/) as HTMLTextAreaElement;
const clickSend = () => fireEvent.click(screen.getByRole('button', { name: 'Envoyer la demande' }));

beforeEach(() => sessionStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('verrouille le contenu et l’identifiant pendant l’envoi puis permet un nouvel essai identique', async () => {
  const { send, reject } = pending();
  send.mockResolvedValueOnce(saved);
  const view = open();
  fireEvent.change(message(), { target: { value: 'Instruction initiale' } });
  clickSend();
  expect(message().matches(':disabled')).toBe(true);
  expect(screen.getByRole('combobox', { name: 'Formule' }).matches(':disabled')).toBe(true);
  expect(screen.getByRole('button', { name: /Début de la garde/ }).matches(':disabled')).toBe(true);
  fireEvent.change(message(), { target: { value: 'Modification pendant l’envoi' } });
  await act(async () => reject(new Error('réseau')));
  expect(message().value).toBe('Instruction initiale');
  expect(message().matches(':disabled')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Réessayer l’envoi' }));
  await act(async () => {});
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[0]![2]).toBe(send.mock.calls[1]![2]);
  expect(send.mock.calls[0]![1]).toEqual(send.mock.calls[1]![1]);
  expect(view.onSent).toHaveBeenCalledWith(saved);
});

it('réponse tardive après départ : ne navigue pas et préserve le brouillon pour un nouvel essai idempotent', async () => {
  const { send, resolve } = pending();
  send.mockResolvedValueOnce(saved);
  const first = open();
  fireEvent.change(message(), { target: { value: 'Instruction conservée' } });
  clickSend();
  const original = sessionStorage.getItem(storage);
  first.unmount();
  await act(async () => resolve(saved));
  expect(first.onSent).not.toHaveBeenCalled();
  expect(sessionStorage.getItem(storage)).toBe(original);
  const second = open();
  expect(message().value).toBe('Instruction conservée');
  clickSend();
  await act(async () => {});
  expect(send.mock.calls[1]![2]).toBe(send.mock.calls[0]![2]);
  expect(second.onSent).toHaveBeenCalledWith(saved);
  expect(sessionStorage.getItem(storage)).toBeNull();
});

it('une réponse de l’ancien écran ne supprime pas le nouveau brouillon', async () => {
  const { resolve } = pending();
  const first = open();
  clickSend();
  first.unmount();
  const second = open();
  fireEvent.change(message(), { target: { value: 'Nouveau brouillon' } });
  const newer = sessionStorage.getItem(storage);
  await act(async () => resolve(saved));
  expect(first.onSent).not.toHaveBeenCalled();
  expect(second.onSent).not.toHaveBeenCalled();
  expect(sessionStorage.getItem(storage)).toBe(newer);
});
