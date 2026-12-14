import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase, fakeSession } from '../test/fakeSupabase';
import type { PetRow } from '../types/database';
import GardeArea from './Garde';
import * as service from './service';
import { LeaveGuardHost } from '../app/tools/LeaveGuard';
import type { MySitting, SitterProfile, SitterResult } from './types';

const me = fakeSession().user.id;
const pets = [{ id: 'pepite', owner_id: me, name: 'Pépite', species: 'chien', weight: '12' }] as PetRow[];
const iso = (days: number) => new Date(Date.now() + days * 86400_000).toISOString();
const ALL = [1, 2, 3, 4, 5, 6, 7];
const sam: SitterResult = {
  sitter_id: 's1', name: 'Sam', kind: 'particulier', city: 'Lambersart', bio: 'Maison avec jardin, balades matin et soir le long de la Deûle.', distance_km: 3,
  species: ['chien'], max_weight_kg: 15, outdoor: 'jardin_clos', services: [{ service: 'chez_gardien', price_cents: 2000 }], price_cents: 2000, busy: false, photo: null,
  weekdays: ALL, capacity: 2,
};
const booked = (over: Partial<MySitting> = {}): MySitting => ({
  id: 'g1', role: 'owner', owner_id: me, sitter_id: 's1', other_name: 'Sam', sitter_kind: 'particulier', sitter_city: 'Lambersart', pet_id: 'pepite', pet_name: 'Pépite',
  pet_species: 'chien', pet_breed: null, pet_age: null, pet_weight: '12', pet_photo: null, service: 'chez_gardien', starts_at: iso(3), ends_at: iso(5),
  units: 2, unit_price_cents: 2000, message: null, status: 'confirmed', cancelled_by: null, cancel_note: null, responded_at: iso(-2), paid_at: iso(-1),
  created_at: iso(-3), updated_at: iso(-1), report_id: null, report_status: null, report_at: null, sitter_photo: null, ...over,
});
const profile: SitterProfile = { user_id: me, kind: 'particulier', bio: 'Maison avec jardin, balades matin et soir.', city: 'Lille', latitude: 50.63, longitude: 3.06,
  species: ['chien'], max_weight_kg: null, outdoor: 'jardin', active: true, photo: `${me}/gardien/photo.jpg`, weekdays: ALL, capacity: 1, created_at: '', updated_at: '' };
const open = (hash: string) => {
  window.history.replaceState(null, '', `/${hash}`);
  render(<><LeaveGuardHost /><GardeArea client={createFakeSupabase().client} ownerId={me} pets={pets} /></>);
};

beforeEach(() => { sessionStorage.clear(); vi.spyOn(window, 'scrollTo').mockImplementation(() => {}); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

describe('fiche du gardien', () => {
  it('se partage par un lien qui garde la connexion, et ouvre l’itinéraire vers la commune seulement', async () => {
    vi.spyOn(service, 'getSitter').mockResolvedValue(sam);
    const write = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: write } });
    try {
      open('#/garde?vue=fiche&gardien=s1');
      fireEvent.click(await screen.findByRole('button', { name: 'Copier le lien' }));
      expect(await screen.findByText('Lien copié.')).toBeTruthy();
      expect(write).toHaveBeenCalledWith('https://furrix.fr/#/garde?vue=fiche&gardien=s1');
      expect(screen.getByRole('link', { name: 'Itinéraire vers Lambersart' }).getAttribute('href')).toContain('destination=Lambersart');
      expect(screen.getByText(/ne communique jamais son adresse/)).toBeTruthy();
    } finally { Reflect.deleteProperty(navigator, 'clipboard'); }
  });
});

describe('garde réservée', () => {
  it('propriétaire, garde chez le gardien : agenda et itinéraire', async () => {
    vi.spyOn(service, 'listMySittings').mockResolvedValue([booked()]);
    open('#/garde?vue=suivi&demande=g1');
    expect(await screen.findByRole('button', { name: 'Ajouter à mon agenda' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Itinéraire vers Lambersart' })).toBeTruthy();
  });
  it('gardien : agenda, sans itinéraire vers une adresse qu’il ne connaît pas', async () => {
    vi.spyOn(service, 'listMySittings').mockResolvedValue([booked({ role: 'sitter', other_name: 'Alex' })]);
    open('#/garde?vue=suivi&demande=g1');
    expect(await screen.findByRole('button', { name: 'Ajouter à mon agenda' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Itinéraire/ })).toBeNull();
  });
  it('pas d’agenda tant que la garde n’est pas réservée', async () => {
    vi.spyOn(service, 'listMySittings').mockResolvedValue([booked({ status: 'accepted', paid_at: null })]);
    open('#/garde?vue=suivi&demande=g1');
    expect(await screen.findByText('Ce n’est pas encore une réservation')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ajouter à mon agenda' })).toBeNull();
  });
});

describe('retrait de la photo : service', () => {
  it('vide la photo en base, puis supprime le fichier', async () => {
    const fake = createFakeSupabase();
    fake.raw.rpc.mockResolvedValueOnce({ data: `${me}/gardien/photo.jpg`, error: null });
    await service.removeSitterPhoto(fake.client, me);
    expect(fake.raw.rpc).toHaveBeenCalledWith('set_sitter_photo', { p_path: null });
    expect(fake.bucket.remove).toHaveBeenCalledWith([`${me}/gardien/photo.jpg`]);
  });
  it('en cas d’échec, ne supprime aucun fichier ; une réponse perdue après un retrait réel n’est pas une erreur', async () => {
    const fake = createFakeSupabase();
    fake.raw.rpc.mockResolvedValue({ data: null, error: { code: '08006', message: 'réseau' } });
    fake.respond({ data: { photo: `${me}/gardien/photo.jpg` }, error: null });
    await expect(service.removeSitterPhoto(fake.client, me)).rejects.toBeTruthy();
    expect(fake.bucket.remove).not.toHaveBeenCalled();
    fake.respond({ data: { photo: null }, error: null });
    await expect(service.removeSitterPhoto(fake.client, me)).resolves.toEqual({cleanupPending:true});
  });
});

describe('profil de gardien', () => {
  const loaded = () => vi.spyOn(service, 'mySitterProfile').mockResolvedValue({ profile, services: [{ service: 'chez_gardien', price_cents: 2000 }], absences: [] });

  it('retire la photo après confirmation et revient à l’illustration par défaut', async () => {
    loaded();
    const remove = vi.spyOn(service, 'removeSitterPhoto').mockResolvedValue({cleanupPending:false});
    open('#/garde?vue=profil');
    fireEvent.click(await screen.findByRole('button', { name: 'Changer la photo' }));fireEvent.click(screen.getByRole('menuitem', { name: 'Retirer la photo' }));
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Garder la photo' }));
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Changer la photo' }));fireEvent.click(screen.getByRole('menuitem', { name: 'Retirer la photo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Oui, retirer' }));
    expect(await screen.findByText('Photo retirée : ta fiche affiche l’illustration par défaut.')).toBeTruthy();
    expect(remove).toHaveBeenCalledWith(expect.anything(), me);
    expect(screen.getByRole('img', { name: 'Pas encore de photo' })).toBeTruthy();
    expect(screen.getByText('Ajouter une photo')).toBeTruthy();
    // Sans photo, plus rien à retirer : un simple bouton d'ajout, sans menu.
    expect(screen.queryByRole('button', { name: 'Changer la photo' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Retirer la photo' })).toBeNull();
  });

  it('un nettoyage différé retire bien la photo affichée sans promettre son effacement du stockage',async()=>{
    loaded();vi.spyOn(service,'removeSitterPhoto').mockResolvedValue({cleanupPending:true});open('#/garde?vue=profil');
    fireEvent.click(await screen.findByRole('button', { name: 'Changer la photo' }));fireEvent.click(screen.getByRole('menuitem', { name: 'Retirer la photo' }));fireEvent.click(screen.getByRole('button',{name:'Oui, retirer'}));
    expect(await screen.findByText('Photo retirée de ta fiche. Le nettoyage du fichier n’a pas pu être confirmé.')).toBeTruthy();
    expect(screen.getByRole('img',{name:'Pas encore de photo'})).toBeTruthy();
  });
  it('garde la photo si le retrait échoue', async () => {
    loaded();
    vi.spyOn(service, 'removeSitterPhoto').mockRejectedValue(new Error('réseau'));
    open('#/garde?vue=profil');
    fireEvent.click(await screen.findByRole('button', { name: 'Changer la photo' }));fireEvent.click(screen.getByRole('menuitem', { name: 'Retirer la photo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Oui, retirer' }));
    expect(await screen.findByText('Le retrait de la photo n’a pas pu être confirmé. Actualise ton profil avant de réessayer.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Changer la photo' }));
    expect(screen.getByRole('menuitem', { name: 'Retirer la photo' })).toBeTruthy();
  });

  it('prévient avant de quitter un profil modifié, sans perdre la saisie', async () => {
    loaded();
    open('#/garde?vue=profil');
    const bio = await screen.findByLabelText(/Présentation/);
    fireEvent.change(bio, { target: { value: 'Une nouvelle présentation, pas encore enregistrée.' } });
    const oldURL = window.location.href;
    window.history.pushState(null, '', '#/garde');
    window.dispatchEvent(new HashChangeEvent('hashchange', { oldURL, newURL: window.location.href }));
    expect(await screen.findByRole('alertdialog', { name: 'Quitter sans enregistrer ?' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Rester sur le formulaire' }));
    expect(window.location.hash).toBe('#/garde?vue=profil');
    expect((screen.getByLabelText(/Présentation/) as HTMLTextAreaElement).value).toBe('Une nouvelle présentation, pas encore enregistrée.');
  });
});

it('une erreur Storage renvoyée sans exception laisse le nettoyage explicitement non confirmé',async()=>{
 const fake=createFakeSupabase();fake.raw.rpc.mockResolvedValueOnce({data:me+'/gardien/photo.jpg',error:null});fake.bucket.remove.mockResolvedValueOnce({data:[],error:{message:'Refus'}});
 await expect(service.removeSitterPhoto(fake.client,me)).resolves.toEqual({cleanupPending:true});
});
