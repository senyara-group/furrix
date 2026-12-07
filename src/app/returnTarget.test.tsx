import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import AuthApplication from '../auth/AuthApplication';
import { createFakeSupabase, fakeSession } from '../test/fakeSupabase';
import { rememberTarget, sharedTarget, takeTarget } from './returnTarget';

const id = '0b4b6a3c-6a1f-4f6e-9c2a-7d3c1e2f4a5b';
const sitter = `#/garde?vue=fiche&gardien=${id}`;
const Hash = () => <p>Espace : {window.location.hash}</p>;

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); localStorage.clear(); window.history.replaceState(null, '', '/'); });

describe('cibles autorisées', () => {
  it('accepte seulement les fiches partagées par Furrix, reconstruites à partir d’un identifiant vérifié', () => {
    expect(sharedTarget(sitter)).toBe(sitter);
    expect(sharedTarget(`#/garde?gardien=${id}`)).toBe(sitter);
    expect(sharedTarget(`#/services?professionnel=${id}`)).toBe(`#/services?professionnel=${id}`);
    expect(sharedTarget(`#/animaux-perdus?alerte=${id}`)).toBe(`#/animaux-perdus?alerte=${id}`);
  });
  it('refuse le reste : autres écrans, identifiants invalides, paramètres en plus, adresses externes', () => {
    for (const refused of [
      '#/compte', '#/garde', '#/garde?vue=paiement&demande=' + id, '#/garde?vue=profil&gardien=' + id,
      '#/garde?vue=fiche&gardien=abc', `#/garde?vue=fiche&gardien=${id}&gardien=${id}`,
      `#/services?professionnel=${id}&access_token=secret`, `#/services?professionnel=${id}&retour=https://exemple.fr`,
      '#/auth/callback?code=secret', 'https://exemple.fr/#/garde?gardien=' + id, 'javascript:alert(1)', `#//exemple.fr?professionnel=${id}`,
    ]) expect(sharedTarget(refused)).toBeNull();
  });
  it('ne sert qu’une fois et expire au bout d’une heure', () => {
    rememberTarget(sitter, 1_000);
    expect(takeTarget(2_000)).toBe(sitter);
    expect(takeTarget(3_000)).toBeNull();
    rememberTarget(sitter, 1_000);
    expect(takeTarget(1_000 + 61 * 60_000)).toBeNull();
    localStorage.setItem('furrix:fiche-a-retrouver', JSON.stringify({ hash: 'https://exemple.fr', at: 1_000 }));
    expect(takeTarget(2_000)).toBeNull();
  });
});

describe('reprise après connexion', () => {
  const signIn = async (fake: ReturnType<typeof createFakeSupabase>) => {
    act(() => fake.emitAuth('SIGNED_IN', fakeSession()));
  };

  it('déjà couvert : une connexion directe garde l’adresse de la fiche', async () => {
    window.history.replaceState(null, '', '/' + sitter);
    const fake = createFakeSupabase();
    fake.raw.rpc.mockResolvedValue({ data: 'active', error: null });
    render(<AuthApplication client={fake.client} documents={null} privateBeta renderAuthenticated={() => <Hash />} />);
    await screen.findByRole('button', { name: 'Se connecter' });
    await signIn(fake);
    expect(await screen.findByText(`Espace : ${sitter}`)).toBeTruthy();
  });

  it('retrouve la fiche après un détour par l’inscription ou le mot de passe oublié', async () => {
    window.history.replaceState(null, '', '/' + sitter);
    const fake = createFakeSupabase();
    fake.raw.rpc.mockResolvedValue({ data: 'active', error: null });
    render(<AuthApplication client={fake.client} documents={null} privateBeta renderAuthenticated={() => <Hash />} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Créer un compte' }));
    fireEvent.click(screen.getByRole('button', { name: 'J’ai déjà un compte' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mot de passe oublié ?' }));
    expect(window.location.hash).toBe('#/auth/forgot');
    fireEvent.click(screen.getByRole('button', { name: 'Revenir à la connexion' }));
    await signIn(fake);
    expect(await screen.findByText(`Espace : ${sitter}`)).toBeTruthy();
    expect(localStorage.getItem('furrix:fiche-a-retrouver')).toBeNull();
  });

  it('survit au lien de confirmation ouvert dans un nouvel onglet', async () => {
    rememberTarget(`#/services?professionnel=${id}`);
    window.history.replaceState(null, '', '/#/auth/callback');
    const fake = createFakeSupabase();
    fake.auth.getSession.mockResolvedValueOnce({ data: { session: fakeSession() }, error: null });
    fake.raw.rpc.mockResolvedValue({ data: 'active', error: null });
    render(<AuthApplication client={fake.client} documents={null} privateBeta renderAuthenticated={() => <Hash />} />);
    expect(await screen.findByText(`Espace : #/services?professionnel=${id}`)).toBeTruthy();
  });

  it('sans accès bêta actif, rien n’est ouvert et la fiche n’est pas consommée', async () => {
    window.history.replaceState(null, '', '/' + sitter);
    const fake = createFakeSupabase();
    fake.auth.getSession.mockResolvedValueOnce({ data: { session: fakeSession() }, error: null });
    fake.raw.rpc.mockResolvedValue({ data: 'denied', error: null });
    render(<AuthApplication client={fake.client} documents={null} privateBeta renderAuthenticated={() => <Hash />} />);
    expect(await screen.findByRole('heading', { name: 'Un espace sur invitation.' })).toBeTruthy();
    expect(screen.queryByText(/Espace :/)).toBeNull();
    // La déconnexion oublie la cible : un autre compte ne la retrouvera pas plus tard.
    fireEvent.click(screen.getByRole('button', { name: 'Déconnecter cet appareil' }));
    await waitFor(() => expect(fake.auth.signOut).toHaveBeenCalled());
    await waitFor(() => expect(localStorage.getItem('furrix:fiche-a-retrouver')).toBeNull());
  });

  it('une cible refusée n’est jamais mémorisée', async () => {
    window.history.replaceState(null, '', `/#/services?professionnel=${id}&access_token=secret`);
    const fake = createFakeSupabase();
    render(<AuthApplication client={fake.client} documents={null} privateBeta renderAuthenticated={() => <Hash />} />);
    await screen.findByRole('button', { name: 'Se connecter' });
    expect(localStorage.getItem('furrix:fiche-a-retrouver')).toBeNull();
  });
});
