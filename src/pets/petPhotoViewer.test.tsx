import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase } from '../test/fakeSupabase';
import type { PetRow } from '../types/database';
import { PetPhoto } from './PetPhoto';
import * as photos from './privatePhotos';

const pet = { id: 'luna', owner_id: 'moi', name: 'Luna', photos: ['moi/luna/1.jpg'] } as PetRow;
beforeEach(() => {
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: vi.fn(() => 'blob:luna') });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: vi.fn() });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const shown = async () => {
  const download = vi.spyOn(photos, 'downloadPrivatePetPhoto').mockResolvedValue(new Blob(['x'], { type: 'image/jpeg' }));
  render(<PetPhoto client={createFakeSupabase().client} pet={pet} />);
  return { download, opener: await screen.findByRole('button', { name: 'Agrandir la photo de Luna' }) };
};

describe('photo d’un animal en grand', () => {
  it('distingue une photo qui charge d’une photo indisponible, sans proposer d’agrandir', async () => {
    let fail!: (e: Error) => void;
    vi.spyOn(photos, 'downloadPrivatePetPhoto').mockReturnValue(new Promise((_, reject) => { fail = reject; }));
    render(<PetPhoto client={createFakeSupabase().client} pet={pet} />);
    expect(screen.getByText('Chargement de la photo…')).toBeTruthy();
    fail(new Error('refusé'));
    expect(await screen.findByText('Photo indisponible')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Agrandir/ })).toBeNull();
  });

  it('s’ouvre au clavier, se ferme avec Fermer ou Échap et rend le focus à la fiche, sans nouveau téléchargement', async () => {
    const { download, opener } = await shown();
    fireEvent.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Photo de Luna' });
    expect(document.activeElement?.textContent).toContain('Fermer');
    expect(screen.getByText('Chargement de la photo…')).toBeTruthy();
    fireEvent.load(dialog.querySelector('img')!);
    expect(screen.queryByText('Chargement de la photo…')).toBeNull();
    expect(dialog.querySelector('a[download]')).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(opener);
    fireEvent.click(opener);
    fireEvent.click(screen.getByRole('button', { name: 'Fermer' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('le retour du navigateur ferme la photo au lieu de quitter la page', async () => {
    window.history.replaceState(null, '', '/#/animaux');
    const { opener } = await shown();
    fireEvent.click(opener);
    expect(window.history.state?.furrixPhoto).toBe(true);
    window.history.back();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(window.location.hash).toBe('#/animaux');
  });

  it('une image qui ne s’affiche pas est annoncée indisponible', async () => {
    const { opener } = await shown();
    fireEvent.click(opener);
    fireEvent.error(screen.getByRole('dialog').querySelector('img')!);
    expect(screen.getByText('Photo indisponible pour le moment.')).toBeTruthy();
  });
});
