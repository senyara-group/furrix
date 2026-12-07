import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { preparePhoto, PhotoPreparationError } from './webPhoto';
import { WebPhotoPicker } from './WebPhotoPicker';

const created = vi.fn(() => 'blob:apercu'), revoked = vi.fn();
const stub = (target: object, values: Record<string, unknown>) => {
  for (const [k, v] of Object.entries(values)) Object.defineProperty(target, k, { configurable: true, writable: true, value: v });
};
const jpeg = (size = 10) => new File([new Uint8Array(size)], 'luna.jpg', { type: 'image/jpeg' });

beforeEach(() => { created.mockClear(); revoked.mockClear(); stub(URL, { createObjectURL: created, revokeObjectURL: revoked }); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); Reflect.deleteProperty(globalThis, 'createImageBitmap'); });

describe('préparation locale', () => {
  const withCanvas = (bitmap: { width: number; height: number } | Error, output = 'image/jpeg') => {
    const draw = vi.fn();
    stub(globalThis, { createImageBitmap: vi.fn(async () => { if (bitmap instanceof Error) throw bitmap; return { ...bitmap, close: vi.fn() }; }) });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: draw, imageSmoothingQuality: 'low' } as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, done: BlobCallback) {
      done(new Blob([new Uint8Array(1000)], { type: output }));
    });
    return draw;
  };

  it('réduit une grande image en gardant ses proportions et l’orientation de l’appareil photo', async () => {
    const draw = withCanvas({ width: 4000, height: 3000 });
    const prepared = await preparePhoto(jpeg(2_000_000));
    expect(prepared).toMatchObject({ resized: true, width: 1600, height: 1200 });
    expect(prepared.file.type).toBe('image/jpeg');
    expect(prepared.file.name).toBe('luna.jpg');
    expect(globalThis.createImageBitmap).toHaveBeenCalledWith(expect.any(File), { imageOrientation: 'from-image' });
    expect(draw).toHaveBeenCalledWith(expect.anything(), 0, 0, 1600, 1200);
  });

  it('garde une image déjà raisonnable telle quelle', async () => {
    withCanvas({ width: 1200, height: 900 });
    const file = jpeg(200_000);
    expect(await preparePhoto(file)).toMatchObject({ file, resized: false });
  });

  it('se rabat sur JPEG si le navigateur ne sait pas écrire le format d’origine', async () => {
    withCanvas({ width: 3000, height: 3000 }, 'image/png');
    vi.mocked(HTMLCanvasElement.prototype.toBlob).mockImplementation(function (done: BlobCallback, type?: string) {
      done(new Blob([new Uint8Array(10)], { type: type === 'image/webp' ? 'image/png' : 'image/jpeg' }));
    });
    const prepared = await preparePhoto(new File([new Uint8Array(10)], 'luna.webp', { type: 'image/webp' }));
    expect(prepared.file.type).toBe('image/jpeg');
    expect(prepared.file.name).toBe('luna.jpg');
  });

  it('refuse clairement les fichiers illisibles, le HEIC et les images trop lourdes sans réduction possible', async () => {
    withCanvas(new Error('decode'));
    await expect(preparePhoto(jpeg())).rejects.toThrow(/illisible/);
    await expect(preparePhoto(new File(['x'], 'p.heic', { type: 'image/heic' }))).rejects.toThrow(/HEIC n’est pas lu/);
    Reflect.deleteProperty(globalThis, 'createImageBitmap');
    await expect(preparePhoto(jpeg(6 * 1024 * 1024))).rejects.toThrow(/ne peut pas la réduire/);
    await expect(preparePhoto(jpeg(6 * 1024 * 1024))).rejects.toBeInstanceOf(PhotoPreparationError);
  });
});

describe('aperçu avant envoi', () => {
  const choose = (label = 'Photo de Luna') => fireEvent.change(screen.getByLabelText(label), { target: { files: [jpeg()] } });

  it('n’envoie rien avant confirmation ; annuler garde la photo existante et libère l’aperçu', async () => {
    const confirm = vi.fn(async () => 'saved' as const);
    render(<WebPhotoPicker petName="Luna" hasPhoto busy={false} onConfirm={confirm} />);
    choose();
    expect(await screen.findByRole('img', { name: 'Aperçu de la nouvelle photo de Luna' })).toBeTruthy();
    expect(screen.getByText(/rien n’est envoyé avant ta confirmation/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(confirm).not.toHaveBeenCalled();
    expect(revoked).toHaveBeenCalledWith('blob:apercu');
    expect(screen.getByText('Remplacer la photo')).toBeTruthy();
  });

  it('changer de fichier remplace l’aperçu ; confirmer envoie une seule fois puis libère l’aperçu', async () => {
    created.mockReturnValueOnce('blob:un').mockReturnValueOnce('blob:deux');
    const confirm = vi.fn(async () => 'saved' as const);
    render(<WebPhotoPicker petName="Luna" hasPhoto={false} busy={false} onConfirm={confirm} />);
    choose();
    await screen.findByRole('img');
    choose('Changer la photo de Luna');
    await waitFor(() => expect(revoked).toHaveBeenCalledWith('blob:un'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer la photo' }));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(revoked).toHaveBeenCalledWith('blob:deux'));
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('une erreur à l’état connu garde le choix pour réessayer ; une erreur incertaine l’abandonne', async () => {
    const confirm = vi.fn<(file: File) => Promise<'saved' | 'retry' | 'uncertain'>>()
      .mockResolvedValueOnce('retry').mockResolvedValueOnce('uncertain');
    render(<WebPhotoPicker petName="Luna" hasPhoto={false} busy={false} onConfirm={confirm} />);
    choose();
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmer la photo' }));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('img')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer la photo' }));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(2));
    expect(confirm.mock.calls[0]![0]).toBe(confirm.mock.calls[1]![0]);
    await waitFor(() => expect(screen.queryByRole('img')).toBeNull());
  });

  it('un fichier refusé ne remplace pas l’aperçu choisi, et fermer la fiche libère l’aperçu', async () => {
    const view = render(<WebPhotoPicker petName="Luna" hasPhoto={false} busy={false} onConfirm={vi.fn()} />);
    choose();
    await screen.findByRole('img');
    fireEvent.change(screen.getByLabelText('Changer la photo de Luna'), { target: { files: [new File(['x'], 'p.gif', { type: 'image/gif' })] } });
    expect(await screen.findByText(/Format non pris en charge/)).toBeTruthy();
    expect(screen.getByRole('img')).toBeTruthy();
    view.unmount();
    expect(revoked).toHaveBeenCalledWith('blob:apercu');
  });
});
