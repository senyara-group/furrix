import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase, fakeSession } from '../test/fakeSupabase';
import type { MeetingProposal, MyMatch } from './types';
import MessagesArea from './AfterMatch';
import * as service from './service';
import { icsFile } from '../platform/deviceActions';

const me = fakeSession().user.id;
const match: MyMatch = {
  match_id: 'm1', matched_at: '2026-11-10T17:40:00Z', my_pet_id: 'oscar', my_pet_name: 'Oscar', pet_id: 'luna', name: 'Luna', species: 'chien', breed: null,
  age: null, gender: null, photo: null, owner_name: 'Camille', last_text: null, last_at: null, proposal_status: null, proposal_slot: null,
};
const inDays = (d: number, h = 10) => { const x = new Date(Date.now() + d * 86400_000); x.setHours(h, 0, 0, 0); return x.toISOString(); };
const proposal = (over: Partial<MeetingProposal> = {}): MeetingProposal => ({
  id: 'p1', match_id: 'm1', proposer_id: 'camille', activity: 'balade', place: 'Parc de la Citadelle', slots: [inDays(3)], message: 'Mon numéro : 06 12 34 56 78',
  status: 'accepted', chosen_slot: inDays(3), cancel_note: null, cancelled_by: null, request_id: 'r', created_at: '', updated_at: '', ...over,
});
const open = (current: MeetingProposal | null) => {
  window.history.replaceState(null, '', '/#/messages?match=m1&vue=rencontre');
  vi.spyOn(service, 'listMyMatches').mockResolvedValue([match]);
  vi.spyOn(service, 'latestProposal').mockResolvedValue(current);
  vi.spyOn(service, 'loadMessages').mockResolvedValue([]);
  render(<MessagesArea client={createFakeSupabase().client} ownerId={me} />);
};
let files: Blob[] = [];
beforeEach(() => {
  files = [];
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: vi.fn((b: Blob) => { files.push(b); return 'blob:ics'; }) });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: vi.fn() });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); sessionStorage.clear(); window.history.replaceState(null, '', '/'); });

describe('rencontre acceptée dans l’agenda', () => {
  it('propose l’ajout avec l’horaire choisi, sans durée inventée ni conversation ou coordonnée', async () => {
    open(proposal());
    fireEvent.click(await screen.findByRole('button', { name: 'Ajouter à mon agenda' }));
    expect(screen.getByText(/La durée de la rencontre n’a pas été convenue/)).toBeTruthy();
    expect(await screen.findByText(/Fichier d’agenda téléchargé/)).toBeTruthy();
    const ics = await new Promise<string>((done) => { const r = new FileReader(); r.onload = () => done(String(r.result)); r.readAsText(files[0]!); });
    const start = new Date(inDays(3)).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    expect(ics).toContain(`DTSTART:${start}`);
    expect(ics).not.toContain('DTEND');
    expect(ics).toContain('SUMMARY:Rencontre : Oscar et Luna');
    expect(ics).toContain('LOCATION:Parc de la Citadelle');
    expect(ics).not.toMatch(/06 12|Camille|numéro/);
  });

  it.each([
    ['en attente', proposal({ status: 'pending', chosen_slot: null })],
    ['déclinée', proposal({ status: 'declined', chosen_slot: null })],
    ['annulée', proposal({ status: 'cancelled', chosen_slot: inDays(3), cancelled_by: 'camille' })],
    ['passée', proposal({ chosen_slot: inDays(-2) })],
  ])('ne propose rien pour une rencontre %s', async (_label, current) => {
    open(current);
    await waitFor(() => expect(screen.queryByText(/Chargement/)).toBeNull());
    await screen.findAllByRole('heading');
    expect(screen.queryByRole('button', { name: 'Ajouter à mon agenda' })).toBeNull();
  });

  it('iPhone (application) sans partage de fichier : indisponibilité honnête, avec la date et le lieu à noter', async () => {
    const { Capacitor } = await import('@capacitor/core');
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('ios');
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => false });
    try {
      open(proposal());
      fireEvent.click(await screen.findByRole('button', { name: 'Ajouter à mon agenda' }));
      expect(await screen.findByText(/L’ajout à l’agenda n’est pas disponible sur cet appareil. Note la rencontre : .*Parc de la Citadelle/)).toBeTruthy();
      expect(screen.queryByText(/téléchargé|Choisis ton agenda/)).toBeNull();
      expect(files).toHaveLength(0);
    } finally { Reflect.deleteProperty(navigator, 'canShare'); }
  });

  it('une heure de fin connue reste exportée comme avant', () => {
    const ics = icsFile({ uid: 'x', title: 'Garde', starts: '2027-01-02T10:00:00Z', ends: '2027-01-03T10:00:00Z' });
    expect(ics).toContain('DTEND:20270103T100000Z');
  });
});
