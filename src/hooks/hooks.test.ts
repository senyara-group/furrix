import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createFakeSupabase, fakeSession } from '../test/fakeSupabase';
import { useAuth } from './useAuth';

const U = '11111111-1111-4111-8111-111111111111';
const P = '22222222-2222-4222-8222-222222222222';
const form = { name: 'Luna', species: 'chien', breed: 'Golden', age: '2 ans', gender: '♀', city: 'Lille', bio: '', purpose: 'balade' };
const row = (extra = {}) => ({ id: P, owner_id: U, name: 'Luna', species: 'chien', breed: 'Golden', age: '2 ans', gender: '♀', purpose: 'balade', city: 'Lille', bio: null, photos: [], verified: false, created_at: '', ...extra });

describe('useAuth', () => {
  it('sans client : mode démonstration, déconnecté', () => {
    const { result } = renderHook(() => useAuth(null));
    expect(result.current.status).toBe('signedOut');
  });

  it('restaure la session existante puis suit onAuthStateChange', async () => {
    const fake = createFakeSupabase();
    fake.auth.getSession.mockResolvedValueOnce({ data: { session: fakeSession(U) }, error: null });
    const { result, unmount } = renderHook(() => useAuth(fake.client));
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('signedIn'));
    expect(result.current.user?.id).toBe(U);

    act(() => fake.emitAuth('SIGNED_OUT', null));
    expect(result.current.status).toBe('signedOut');
    unmount();
    expect(fake.auth.unsubscribe).toHaveBeenCalledOnce();
  });

  it('inscription avec confirmation d’e-mail : message, pas de session', async () => {
    const fake = createFakeSupabase();
    const { result } = renderHook(() => useAuth(fake.client));
    await waitFor(() => expect(result.current.status).toBe('signedOut'));
    await act(() => result.current.submit('signup', { email: 'A@b.fr', password: 'motdepasse42' }));
    expect(fake.auth.signUp).toHaveBeenCalledWith(expect.objectContaining({ email: 'a@b.fr' }));
    expect(result.current.notice).toMatch(/confirme ton e-mail/);
    expect(result.current.status).toBe('signedOut');
    expect(result.current.pending).toBe(false);
  });

  it('validation locale : aucun appel réseau', async () => {
    const fake = createFakeSupabase();
    const { result } = renderHook(() => useAuth(fake.client));
    await act(() => result.current.submit('signup', { email: 'x', password: '1' }));
    expect(fake.auth.signUp).not.toHaveBeenCalled();
    expect(result.current.fieldErrors.email).toMatch(/@/);
  });

  it('connexion réussie puis échouée, déconnexion', async () => {
    const fake = createFakeSupabase();
    const { result } = renderHook(() => useAuth(fake.client));
    await waitFor(() => expect(result.current.status).toBe('signedOut'));
    await act(() => result.current.submit('login', { email: 'a@b.fr', password: 'x' }));
    expect(result.current.status).toBe('signedIn');

    await act(() => result.current.signOut());
    expect(fake.auth.signOut).toHaveBeenCalledOnce();
    expect(result.current.status).toBe('signedOut');

    fake.auth.signInWithPassword.mockResolvedValueOnce({ data: { session: null, user: null }, error: { code: 'email_not_confirmed' } });
    await act(() => result.current.submit('login', { email: 'a@b.fr', password: 'x' }));
    expect(result.current.error).toBe('Confirme ton e-mail avant de te connecter.');
    expect(result.current.status).toBe('signedOut');
  });
});
