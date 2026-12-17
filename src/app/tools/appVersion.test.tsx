import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
const native = vi.hoisted(() => ({ platform: 'web', info: vi.fn(async () => ({ version: '1.0.7', build: '8', id: 'fr.furrix.app', name: 'Furrix' })) }));
vi.mock('@capacitor/core', async (original) => ({ ...(await original<typeof import('@capacitor/core')>()), Capacitor: { getPlatform: () => native.platform, isNativePlatform: () => native.platform !== 'web' } }));
vi.mock('@capacitor/app', () => ({ App: { getInfo: native.info } }));
import { VersionCard } from './Help';
import { readVersion, versionLine } from './appVersion';

afterEach(() => { cleanup(); native.platform = 'web'; });

it('site : version de l’interface et plateforme, sans lire l’application native', async () => {
  const v = await readVersion();
  expect(v).toMatchObject({ platform: 'web', app: null, build: null });
  expect(native.info).not.toHaveBeenCalled();
  expect(versionLine(v)).toMatch(/^Furrix \S+ · Site web · web \S+\+\S+$/);
});

it.each([['android', 'Android'], ['ios', 'iPhone']])('%s : version et build de l’application installée', async (platform, label) => {
  native.platform = platform;
  const v = await readVersion();
  expect(versionLine(v)).toMatch(new RegExp(`^Furrix 1\\.0\\.7 \\(8\\) · ${label} · web `));
});

it('copie : uniquement version et plateforme, jamais compte, e-mail ou navigateur', async () => {
  const write = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true });
  native.platform = 'android';
  render(<VersionCard />);
  fireEvent.click(await screen.findByRole('button', { name: 'Copier ces informations' }));
  expect(await screen.findByText('Copié.')).toBeTruthy();
  const text = (write.mock.calls[0] as unknown as [string])[0];
  expect(text).toMatch(/^Furrix 1\.0\.7 \(8\) · Android · web /);
  expect(text).not.toMatch(/@|Mozilla|Chrome|[0-9a-f]{8}-[0-9a-f]{4}/i);
  expect(screen.getByText('Android')).toBeTruthy();
});

it('copie impossible : le texte reste lisible pour être recopié', async () => {
  Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
  render(<VersionCard />);
  fireEvent.click(await screen.findByRole('button', { name: 'Copier ces informations' }));
  expect(await screen.findByText(/Copie indisponible ici\. Recopie : Furrix/)).toBeTruthy();
});
