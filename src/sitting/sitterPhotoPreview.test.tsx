import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase, fakeSession } from '../test/fakeSupabase';
import type { PetRow } from '../types/database';
import { AppError } from '../services/errors';
import GardeArea from './Garde';
import * as service from './service';
import type { SitterProfile } from './types';

const me = fakeSession().user.id;
const profile: SitterProfile = { user_id: me, kind: 'particulier', bio: 'Maison avec jardin, balades matin et soir.', city: 'Lille', latitude: 50.63, longitude: 3.06,
  species: ['chien'], max_weight_kg: null, outdoor: 'jardin', active: true, photo: `${me}/gardien/ancienne.jpg`, weekdays: [1, 2, 3, 4, 5, 6, 7], capacity: 1, created_at: '', updated_at: '' };
const portrait = () => new File([new Uint8Array(20)], 'moi.jpg', { type: 'image/jpeg' });
const open = async () => {
  window.history.replaceState(null, '', '/#/garde?vue=profil');
  render(<GardeArea client={createFakeSupabase().client} ownerId={me} pets={[] as PetRow[]} />);
  await screen.findByRole('heading', { name: 'Disponibilités' });
};
const choose = () => fireEvent.change(screen.getByLabelText('Photo de ta fiche de gardien'), { target: { files: [portrait()] } });
const confirm = async () => fireEvent.click(await screen.findByRole('button', { name: 'Confirmer la photo' }));

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: vi.fn(() => 'blob:apercu') });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: vi.fn() });
  vi.spyOn(service, 'mySitterProfile').mockResolvedValue({ profile, services: [{ service: 'chez_gardien', price_cents: 2000 }], absences: [] });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); sessionStorage.clear(); window.history.replaceState(null, '', '/'); });

describe('aperçu avant remplacement de la photo gardien', () => {
  it('montre la nouvelle photo sans rien envoyer ; annuler garde l’ancienne', async () => {
    const send = vi.spyOn(service, 'setSitterPhoto');
    await open();
    choose();
    expect(await screen.findByRole('img', { name: 'Aperçu de ta nouvelle photo de gardien' })).toBeTruthy();
    expect(screen.getByText(/rien n’est envoyé avant ta confirmation/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(send).not.toHaveBeenCalled();
    expect(screen.getByText('Changer la photo')).toBeTruthy();
    expect(screen.queryByText(/Photo enregistrée/)).toBeNull();
  });

  it('confirmer remplace la photo et l’annonce', async () => {
    const send = vi.spyOn(service, 'setSitterPhoto').mockResolvedValue({path:`${me}/gardien/nouvelle.jpg`,cleanupPending:false});
    await open();
    choose();
    await confirm();
    expect(await screen.findByText('Photo enregistrée : elle s’affiche sur ta fiche.')).toBeTruthy();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('un nettoyage incomplet reste un remplacement confirmé, sans proposer de renvoyer la photo', async () => {
    const send = vi.spyOn(service, 'setSitterPhoto').mockResolvedValue({path:`${me}/gardien/nouvelle.jpg`,cleanupPending:true});
    await open(); choose(); await confirm();
    expect(await screen.findByText(/Photo enregistrée.*Le nettoyage de l’ancienne photo n’a pas pu être confirmé/)).toBeTruthy();
    expect(screen.queryByRole('img', {name:'Aperçu de ta nouvelle photo de gardien'})).toBeNull();
    expect(screen.queryByText(/Ta photo actuelle est conservée/)).toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('un refus certain garde l’ancienne photo et le choix pour réessayer, sans annoncer de remplacement', async () => {
    const send = vi.spyOn(service, 'setSitterPhoto').mockRejectedValueOnce(new AppError('storage', 'Format non accepté (JPEG, PNG ou WebP).'));
    await open();
    choose();
    await confirm();
    expect(await screen.findByText(/Ta photo actuelle est conservée ; tu peux réessayer avec la même image/)).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Aperçu de ta nouvelle photo de gardien' })).toBeTruthy();
    expect(screen.queryByText(/Photo enregistrée/)).toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('une réponse perdue n’annonce ni succès ni échec, puis la photo réelle est relue sans toucher au formulaire', async () => {
    vi.spyOn(service, 'setSitterPhoto').mockRejectedValueOnce(new service.PhotoUnconfirmed(new Error('réseau')));
    await open();
    fireEvent.change(screen.getByLabelText('Présentation'), { target: { value: 'Présentation en cours de modification, pas encore enregistrée.' } });
    choose();
    await confirm();
    expect(await screen.findByText(/n’a pas pu être confirmé : elle a peut-être été remplacée, ou non/)).toBeTruthy();
    expect(screen.queryByRole('img', { name: /Aperçu/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Vérifier ma photo' }));
    expect(await screen.findByText(/Photo vérifiée/)).toBeTruthy();
    expect((screen.getByLabelText('Présentation') as HTMLTextAreaElement).value).toBe('Présentation en cours de modification, pas encore enregistrée.');
  });
});

describe('enregistrement de la photo gardien : ce qui est connu', () => {
  const file = () => new File(['photo'], 'portrait.jpg', { type: 'image/jpeg' });
  it('refus certain du serveur : erreur ordinaire, fichier nettoyé', async () => {
    const fake = createFakeSupabase();
    vi.spyOn(fake.raw, 'rpc').mockResolvedValue({ data: null, error: { message: 'refus', code: '42501' } } as never);
    fake.respond({ data: { photo: 'ancienne.jpg' }, error: null });
    const error = await service.setSitterPhoto(fake.client, me, file()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AppError);
    expect(error).not.toBeInstanceOf(service.PhotoUnconfirmed);
    expect(fake.bucket.remove).toHaveBeenCalledTimes(1);
  });
  it('réponse perdue et relecture impossible : résultat incertain, rien n’est supprimé', async () => {
    const fake = createFakeSupabase();
    vi.spyOn(fake.raw, 'rpc').mockResolvedValue({ data: null, error: { message: 'réseau', code: '' } } as never);
    fake.respond({ data: null, error: { message: 'réseau' } });
    await expect(service.setSitterPhoto(fake.client, me, file())).rejects.toBeInstanceOf(service.PhotoUnconfirmed);
    expect(fake.bucket.remove).not.toHaveBeenCalled();
  });
  it('une erreur structurée du nettoyage ne transforme pas le remplacement en échec', async () => {
    const fake=createFakeSupabase();
    fake.raw.rpc.mockResolvedValue({data:'ancienne.jpg',error:null});
    fake.bucket.remove.mockResolvedValue({data:[],error:{message:'indisponible'}});
    const saved=await service.setSitterPhoto(fake.client,me,file());
    expect(saved).toEqual({path:fake.lastUploadedPath(),cleanupPending:true});
  });
  it('un remplacement et son nettoyage réussis sont confirmés séparément', async () => {
    const fake=createFakeSupabase();
    fake.raw.rpc.mockResolvedValue({data:'ancienne.jpg',error:null});
    const saved=await service.setSitterPhoto(fake.client,me,file());
    expect(saved).toEqual({path:fake.lastUploadedPath(),cleanupPending:false});
    expect(fake.bucket.remove).toHaveBeenCalledWith(['ancienne.jpg']);
  });
});
