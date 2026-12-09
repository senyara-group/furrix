import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase, fakeSession } from '../test/fakeSupabase';
import AppointmentRequest from '../professionals/appointments/Request';
import * as appointments from '../professionals/appointments/service';
import * as pros from '../professionals/service';
import GardeArea from '../sitting/Garde';
import * as sitting from '../sitting/service';
import type { PetRow } from '../types/database';

const me = fakeSession().user.id;
beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => { cb(0); return 0; });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); sessionStorage.clear(); window.history.replaceState(null, '', '/'); });

describe('erreurs faciles à atteindre sur téléphone', () => {
  it('demande de rendez-vous : un choix manquant est expliqué sous son champ, qui reçoit le focus', async () => {
    const slot = { id: 'slot', professional_id: 'pro', starts_at: '2030-12-01T10:00:00Z', ends_at: '2030-12-01T11:00:00Z', available: true };
    vi.spyOn(pros, 'getProfessional').mockResolvedValue({ professional_id: 'pro', name: 'Cabinet', category: 'veterinaire', city: 'Lille', bio: 'x', species: ['chien'],
      hours: '', accessibility: '', phone: null, website: null, services: [{ name: 'Consultation', unit: 'consultation', price_cents: 4500 }], distance_km: 2, latitude: 50.6, longitude: 3 });
    vi.spyOn(appointments, 'listSlots').mockResolvedValue([slot] as never);
    const send = vi.spyOn(appointments, 'requestAppointment');
    render(<AppointmentRequest client={createFakeSupabase().client} professional="pro" selected="slot" pets={[{ id: 'p', name: 'Luna' }] as PetRow[]} />);
    const button = await screen.findByRole('button', { name: 'Envoyer la demande' });
    expect((button as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(button);
    expect(await screen.findByText('Choisis l’animal concerné par le rendez-vous.')).toBeTruthy();
    expect(screen.getByText('Choisis la prestation demandée.')).toBeTruthy();
    expect(document.activeElement?.id).toBe('rdv-pet');
    expect(send).not.toHaveBeenCalled();
  });

  it('profil gardien : un envoi refusé résume les erreurs et donne le focus au premier champ', async () => {
    vi.spyOn(sitting, 'mySitterProfile').mockResolvedValue(null);
    const save = vi.spyOn(sitting, 'saveSitterOffer');
    window.history.replaceState(null, '', '/#/garde?vue=profil');
    render(<GardeArea client={createFakeSupabase().client} ownerId={me} pets={[]} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Publier mon profil' }));
    expect(await screen.findByText('Corrige ces informations avant d’enregistrer')).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.id).toBe('gd-bio'));
    fireEvent.click(screen.getByRole('link', { name: /Ville :/ }));
    expect(document.activeElement?.id).toBe('gd-city');
    expect(save).not.toHaveBeenCalled();
  });
});
