import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createFakeSupabase } from '../test/fakeSupabase';
import Notifications, { NotificationsProvider, useNotifications } from './Notifications';
import * as service from './service';
import type { Notification } from './types';

const client = createFakeSupabase().client;
const n = (i: number, at: string, unreadTotal = 1, read = false): Notification => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
  category: 'messages', kind: 'match_message', target_type: 'match',
  target_id: '22222222-2222-4222-8222-222222222222', context_id: null,
  title: `Notification ${i}`, created_at: at, read_at: read ? at : null, legacy: false, unread_total: unreadTotal,
});
const first = n(1, '2026-12-30T12:00:00Z');
const fresh = n(2, '2026-12-31T12:00:00Z');
const old = n(40, '2026-12-29T12:00:00Z');
const read = (item: Notification, unreadTotal = 0) => ({ ...item, read_at: '2026-12-31T12:30:00Z', unread_total: unreadTotal });
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void;
  const promise = new Promise<T>((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}
function Counter() { return <p data-testid="count">{useNotifications()?.unread}</p>; }
function open() {
  vi.spyOn(service, 'getPreferences').mockResolvedValue([]);
  return render(<NotificationsProvider client={client} owner="owner"><Counter /><Notifications client={client} /></NotificationsProvider>);
}
const group = (item: Notification) => screen.getByRole('heading', { name: item.title }).closest('section')!;
const count = () => screen.getByTestId('count').textContent;
const confirm = () => window.dispatchEvent(new Event('furrix:notifications-read'));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('ignore la première page périmée après lecture individuelle confirmée', async () => {
  const stale = deferred<Notification[]>(), current = deferred<Notification[]>();
  const list = vi.spyOn(service, 'listNotifications').mockResolvedValueOnce([first])
    .mockReturnValueOnce(stale.promise).mockReturnValue(current.promise);
  const mutation = vi.spyOn(service, 'readNotification').mockImplementation(async () => { confirm(); });
  open();
  await screen.findByText(first.title);
  fireEvent.click(screen.getByRole('button', { name: 'Actualiser' }));
  fireEvent.click(within(group(first)).getByRole('button', { name: 'Marquer comme lu' }));
  await act(async () => {});
  expect(mutation).toHaveBeenCalledWith(client, first.id);
  expect(within(group(first)).getByText(/^Lue ·/)).toBeTruthy();
  await act(async () => stale.resolve([{ ...first, unread_total: 9 }]));
  expect(within(group(first)).getByText(/^Lue ·/)).toBeTruthy();
  expect(count()).toBe('1'); // Le compteur attend une réponse du serveur, jamais un calcul local.
  expect(list).toHaveBeenCalledTimes(3);
  await act(async () => current.resolve([read(first)]));
  expect(count()).toBe('0');
});

it('relit la page ancienne en vol lors de tout marquer lu, sans perdre la pagination', async () => {
  const page = Array.from({ length: 50 }, (_, i) => n(100 - i, '2026-12-30T12:00:00Z', 51));
  const stale = deferred<Notification[]>(), current = deferred<Notification[]>();
  const list = vi.spyOn(service, 'listNotifications').mockResolvedValueOnce(page)
    .mockReturnValueOnce(stale.promise).mockResolvedValueOnce(page.map(item => read(item)))
    .mockReturnValue(current.promise);
  vi.spyOn(service, 'readNotification').mockImplementation(async () => { confirm(); });
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Voir les notifications précédentes' }));
  fireEvent.click(screen.getByRole('button', { name: 'Tout marquer comme lu' }));
  await act(async () => {});
  await act(async () => stale.resolve([{ ...old, unread_total: 51 }]));
  expect(screen.queryByText(old.title)).toBeNull();
  expect(list).toHaveBeenCalledTimes(4);
  expect(list.mock.calls[3]![1]?.before?.id).toBe(page[49]!.id);
  await act(async () => current.resolve([read(old)]));
  expect(within(group(old)).getByText(/^Lue ·/)).toBeTruthy();
  expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(51);
  expect(count()).toBe('0');
});

it('tout marquer lu ne marque pas une notification nouvelle arrivée pendant la mutation', async () => {
  const oldSnapshot = deferred<Notification[]>(), mutation = deferred<void>();
  vi.spyOn(service, 'listNotifications').mockResolvedValueOnce([first])
    .mockReturnValueOnce(oldSnapshot.promise).mockResolvedValue([fresh, read(first, 1)]);
  vi.spyOn(service, 'readNotification').mockImplementation(async () => { await mutation.promise; confirm(); });
  open();
  await screen.findByText(first.title);
  fireEvent.click(screen.getByRole('button', { name: 'Actualiser' }));
  fireEvent.click(screen.getByRole('button', { name: 'Tout marquer comme lu' }));
  await act(async () => oldSnapshot.resolve([fresh, first]));
  expect(screen.queryByText(fresh.title)).toBeNull();
  await act(async () => mutation.resolve());
  expect(within(group(fresh)).getByText(/^Non lue ·/)).toBeTruthy();
  expect(within(group(first)).getByText(/^Lue ·/)).toBeTruthy();
  expect(count()).toBe('1');
});

it('mutation refusée : aucun état lu inventé, reprise des lectures serveur', async () => {
  const stale = deferred<Notification[]>(), mutation = deferred<void>();
  const list = vi.spyOn(service, 'listNotifications').mockResolvedValueOnce([first])
    .mockReturnValueOnce(stale.promise).mockResolvedValue([first]);
  vi.spyOn(service, 'readNotification').mockReturnValue(mutation.promise);
  open();
  await screen.findByText(first.title);
  fireEvent.click(screen.getByRole('button', { name: 'Actualiser' }));
  fireEvent.click(screen.getByRole('button', { name: 'Tout marquer comme lu' }));
  await act(async () => stale.resolve([first]));
  await act(async () => mutation.reject(new Error('réseau')));
  expect(screen.getByText(/Action non confirmée/)).toBeTruthy();
  expect(within(group(first)).getByText(/^Non lue ·/)).toBeTruthy();
  expect(count()).toBe('1');
  expect(list).toHaveBeenCalledTimes(3);
});
