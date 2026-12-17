import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Suspense } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isChunkError, newVersionOnline, PageBoundary, retryableLazy } from './loadFailure';

afterEach(() => { cleanup(); document.head.innerHTML = ''; });

const chunkError = () => new TypeError('Failed to fetch dynamically imported module: https://furrix.fr/assets/Garde-abc.js');
const noUpdate = () => Promise.resolve(false);

describe('écrans chargés à la demande', () => {
  it('reconnaît une erreur de chargement de fichier, pas une erreur d’affichage', () => {
    expect(isChunkError(chunkError())).toBe(true);
    expect(isChunkError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isChunkError(new Error('error loading dynamically imported module'))).toBe(true);
    expect(isChunkError(new Error('Cannot read properties of undefined'))).toBe(false);
  });

  it('affiche « Réessayer » au lieu d’un écran blanc, puis charge la page au nouvel essai', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const load = vi.fn()
      .mockRejectedValueOnce(chunkError())
      .mockResolvedValueOnce({ default: () => <p>Page des gardes</p> });
    const Page = retryableLazy(load);
    render(<PageBoundary checkVersion={noUpdate}><Suspense fallback={<p>Chargement…</p>}><Page /></Suspense></PageBoundary>);
    expect(await screen.findByText('Cette page n’a pas pu se charger')).toBeTruthy();
    expect(screen.getByText(/Vérifie ta connexion/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText('Page des gardes')).toBeTruthy();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('une erreur d’affichage reste limitée à l’écran concerné', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let broken = true;
    const Screen = () => { if (broken) throw new Error('données inattendues'); return <p>Écran rétabli</p>; };
    render(<><nav>Menu toujours là</nav><PageBoundary checkVersion={noUpdate}><Screen /></PageBoundary></>);
    expect(screen.getByText('Cette page a rencontré un problème')).toBeTruthy();
    expect(screen.getByText('Menu toujours là')).toBeTruthy();
    broken = false;
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(screen.getByText('Écran rétabli')).toBeTruthy();
  });

  it('propose la mise à jour quand une nouvelle version est en ligne', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const reload = vi.fn();
    const Page = retryableLazy(() => Promise.reject(chunkError()));
    render(<PageBoundary checkVersion={() => Promise.resolve(true)} reload={reload}><Suspense fallback={null}><Page /></Suspense></PageBoundary>);
    expect(await screen.findByText('Une nouvelle version de Furrix est disponible')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Mettre à jour' }));
    expect(reload).toHaveBeenCalledOnce();
  });
});

describe('détection d’une nouvelle version', () => {
  const page = (src: string) => { const s = document.createElement('script'); s.type = 'module'; s.src = src; document.head.append(s); };
  const served = (html: string, ok = true) => vi.fn().mockResolvedValue({ ok, text: () => Promise.resolve(html) }) as unknown as typeof fetch;

  it('compare le fichier principal ouvert à celui servi', async () => {
    page('/assets/index-Ancien1.js');
    await expect(newVersionOnline(served('<script type="module" src="/assets/index-Nouveau2.js"></script>'))).resolves.toBe(true);
    await expect(newVersionOnline(served('<script type="module" src="/assets/index-Ancien1.js"></script>'))).resolves.toBe(false);
  });

  it('ne conclut rien hors ligne, sans réponse valable ou sans fichier versionné', async () => {
    await expect(newVersionOnline(served('<script src="/assets/index-X.js"></script>'))).resolves.toBe(false);
    page('/assets/index-Ancien1.js');
    await expect(newVersionOnline(vi.fn().mockRejectedValue(new TypeError('offline')) as unknown as typeof fetch)).resolves.toBe(false);
    await expect(newVersionOnline(served('', false))).resolves.toBe(false);
  });
});
