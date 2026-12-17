import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createFakeSupabase, fakeSession } from '../test/fakeSupabase';
import { MessageBubble } from '../design-system';
import { MessageDraftProvider } from './messageDrafts';
import { CopyMessage, Highlight, ThreadSearchBar, useThreadSearch } from './threadTools';
import { SittingChat } from '../sitting/Chat';
import * as sitting from '../sitting/service';
import type { SittingMessage, SittingThread } from '../sitting/types';

const list = [
  { id: 1, text: 'Bonjour, Pépite mange à 8 h.' },
  { id: 2, text: 'Très bien, et le soir ?' },
  { id: 3, text: 'Le soir à 19 h, croquettes.' },
  { id: 4, text: 'Merci, à demain !' },
];
function Thread({ messages = list, partial = false }: { messages?: typeof list; partial?: boolean }) {
  const search = useThreadSearch(messages);
  return <>
    <ThreadSearchBar search={search} total={messages.length} partial={partial} />
    {messages.map((m) => <MessageBubble key={m.id} anchor={String(m.id)} found={search.found(m.id)} from="them" actions={<CopyMessage text={m.text} />}>
      <Highlight text={m.text} needle={search.needle} />
    </MessageBubble>)}
  </>;
}
const current = () => document.querySelector('[aria-current="true"]')?.getAttribute('data-message');
const field = () => screen.getByLabelText('Rechercher dans la conversation');

beforeEach(() => { Element.prototype.scrollIntoView = vi.fn(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('recherche sans accents ni casse, du plus récent au plus ancien, avec retour au début', () => {
  render(<Thread />);
  fireEvent.click(screen.getByRole('button', { name: 'Rechercher dans la conversation' }));
  expect(screen.getByText('Recherche dans 4 messages chargés.')).toBeTruthy();
  fireEvent.change(field(), { target: { value: 'SOIR' } });
  expect(screen.getByText('Résultat 2 sur 2.')).toBeTruthy();
  expect(current()).toBe('3');
  expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Plus ancien' }));
  expect(current()).toBe('2'); expect(screen.getByText('Résultat 1 sur 2.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Plus ancien' }));
  expect(current()).toBe('3');
  fireEvent.click(screen.getByRole('button', { name: 'Plus récent' }));
  expect(current()).toBe('2');
  // Entrée : résultat plus ancien ; Maj+Entrée : plus récent.
  fireEvent.keyDown(field(), { key: 'Enter' }); expect(current()).toBe('3');
  fireEvent.keyDown(field(), { key: 'Enter', shiftKey: true }); expect(current()).toBe('2');
  // Passages marqués, accents respectés à l'affichage.
  fireEvent.change(field(), { target: { value: 'pepite' } });
  expect(document.querySelector('mark')?.textContent).toBe('Pépite');
  expect(document.querySelectorAll('.fx-bubble--match, .fx-bubble--current')).toHaveLength(1);
});

it('aucun résultat, puis fermeture : plus aucun marquage', () => {
  render(<Thread />);
  fireEvent.click(screen.getByRole('button', { name: 'Rechercher dans la conversation' }));
  fireEvent.change(field(), { target: { value: 'vétérinaire' } });
  expect(screen.getByText('Aucun message chargé ne contient ce mot.')).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Plus ancien' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.keyDown(field(), { key: 'Escape' });
  expect(screen.queryByLabelText('Rechercher dans la conversation')).toBeNull();
  expect(document.querySelector('mark, [aria-current="true"]')).toBeNull();
});

it('historique partiel : la recherche le dit', () => {
  render(<Thread partial />);
  fireEvent.click(screen.getByRole('button', { name: 'Rechercher dans la conversation' }));
  expect(screen.getByText(/porte seulement sur les messages chargés/)).toBeTruthy();
});

it('copie d’un message : texte exact, confirmation puis retour à l’état initial', async () => {
  vi.useFakeTimers();
  const write = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true });
  render(<Thread />);
  await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'Copier le message' })[2]!); });
  expect(write).toHaveBeenCalledWith('Le soir à 19 h, croquettes.');
  expect(screen.getByRole('button', { name: 'Message copié' })).toBeTruthy();
  await act(async () => { vi.advanceTimersByTime(3000); });
  expect(screen.queryByRole('button', { name: 'Message copié' })).toBeNull();
  vi.useRealTimers();
});

it('copie refusée par le système : le dit sans erreur', async () => {
  Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
  render(<Thread />);
  fireEvent.click(screen.getAllByRole('button', { name: 'Copier le message' })[0]!);
  expect(await screen.findByRole('button', { name: 'Copie indisponible' })).toBeTruthy();
});

it('conversation de garde : 50 messages chargés = historique partiel annoncé, recherche disponible', async () => {
  const me = fakeSession().user.id, guard = '22222222-2222-4222-8222-222222222222';
  const thread: SittingThread = { owner_id: me, sitter_id: guard, role: 'owner', other_name: 'Sam', last_text: null, last_at: null, sitting_id: null, sitting_status: null, starts_at: null, ends_at: null };
  const messages: SittingMessage[] = Array.from({ length: 50 }, (_, i) => ({ id: i + 1, owner_id: me, sitter_id: guard, sender_id: i % 2 ? guard : me, text: i === 10 ? 'Code du portail : 4589' : `Message ${i + 1}`, request_id: 'r', created_at: new Date(Date.UTC(2026, 10, 20, 10, i)).toISOString() }));
  vi.spyOn(sitting, 'listSittingThreads').mockResolvedValue([thread]);
  vi.spyOn(sitting, 'listMySittings').mockResolvedValue([]);
  vi.spyOn(sitting, 'loadSittingMessages').mockResolvedValueOnce(messages).mockResolvedValue([]);
  render(<MessageDraftProvider><SittingChat client={createFakeSupabase().client} me={me} owner={me} sitter={guard} /></MessageDraftProvider>);
  expect(await screen.findByText(/Seuls les 50 messages les plus récents sont affichés/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Rechercher dans la conversation' }));
  fireEvent.change(screen.getByLabelText('Rechercher dans la conversation'), { target: { value: 'portail' } });
  await waitFor(() => expect(current()).toBe('11'));
  // Brouillon : la consigne de conservation apparaît dès qu'un texte est saisi.
  fireEvent.change(screen.getByLabelText('Ton message'), { target: { value: 'À demain' } });
  expect(screen.getByText(/Ton brouillon reste disponible pendant ta navigation/)).toBeTruthy();
});
