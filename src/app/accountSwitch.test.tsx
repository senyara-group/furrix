import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AuthApplication from '../auth/AuthApplication';
import { createFakeSupabase, fakeSession } from '../test/fakeSupabase';
import { onSessionEnd } from './sessionMemory';
import { criteriaKey, useCriteria } from '../sitting/Search';
import type { PetRow } from '../types/database';

const a = '11111111-1111-4111-8111-111111111111', b = '22222222-2222-4222-8222-222222222222';
afterEach(() => { cleanup(); sessionStorage.clear(); window.history.replaceState(null, '', '/'); });

describe('changement de compte', () => {
  it('efface la mémoire de session quand un autre compte remplace directement le premier, sans déconnexion', async () => {
    const fake = createFakeSupabase();
    fake.raw.rpc.mockResolvedValue({ data: 'active', error: null });
    const ended = vi.fn();
    const stop = onSessionEnd(ended);
    render(<AuthApplication client={fake.client} documents={null} privateBeta renderAuthenticated={(user) => <p>Compte {user.id}</p>} />);
    await screen.findByRole('button', { name: 'Se connecter' });
    act(() => fake.emitAuth('SIGNED_IN', fakeSession(a)));
    await screen.findByText(`Compte ${a}`);
    ended.mockClear(); // l'écran de connexion (état déconnecté) a déjà vidé la mémoire une fois
    act(() => fake.emitAuth('TOKEN_REFRESHED', fakeSession(a)));
    expect(ended).not.toHaveBeenCalled();
    act(() => fake.emitAuth('SIGNED_IN', fakeSession(b)));
    await screen.findByText(`Compte ${b}`);
    await waitFor(() => expect(ended).toHaveBeenCalledTimes(1));
    // Un simple rafraîchissement de session du même compte n'efface rien.
    act(() => fake.emitAuth('TOKEN_REFRESHED', fakeSession(b)));
    expect(ended).toHaveBeenCalledTimes(1);
    stop();
  });

  it('les critères de recherche Garde (commune, position) restent propres à chaque compte dans l’onglet', () => {
    const pets = [{ id: 'p1' }] as PetRow[];
    const starts = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 16), ends = new Date(Date.now() + 5 * 86400_000).toISOString().slice(0, 16);
    sessionStorage.setItem(criteriaKey(a), JSON.stringify({ pet: 'p1', service: 'chez_gardien', starts, ends, radius: 10,
      place: { label: 'Autour de ma position', latitude: 50.63, longitude: 3.06 } }));
    const forB = renderHook(() => useCriteria(pets, b));
    expect(forB.result.current[0].place).toBeNull();
    const forA = renderHook(() => useCriteria(pets, a));
    expect(forA.result.current[0].place?.label).toBe('Autour de ma position');
  });
});
