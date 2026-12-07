import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase, fakeSession } from '../test/fakeSupabase';
import { endSessionMemory } from './sessionMemory';
import ProfessionalProfile from '../professionals/ProfessionalProfile';
import * as proService from '../professionals/service';
import type { OwnProfessional } from '../professionals/types';
import GardeArea from '../sitting/Garde';
import * as sitterService from '../sitting/service';
import type { SitterProfile } from '../sitting/types';
import type { PetRow } from '../types/database';

const me = fakeSession().user.id;
afterEach(() => { cleanup(); vi.restoreAllMocks(); endSessionMemory(); sessionStorage.clear(); window.history.replaceState(null, '', '/'); });

describe('aperçu de la fiche professionnelle', () => {
  const saved: OwnProfessional = {
    user_id: me, name: 'Cabinet des Tilleuls', category: 'veterinaire', city: 'Lille', bio: 'Consultations pour chiens et chats.',
    species: ['chien', 'chat'], hours: '', accessibility: '', phone: '03 20 12 34 56', website: null,
    services: [{ name: 'Consultation', unit: 'consultation', price_cents: 4500 }], latitude: 50.63, longitude: 3.06, active: true, updated_at: '',
  };

  it('montre la saisie en cours, sans rien enregistrer ni proposer de réservation, et le retour garde tout', async () => {
    vi.spyOn(proService, 'ownProfessional').mockResolvedValue(saved);
    const save = vi.spyOn(proService, 'saveProfessional');
    render(<ProfessionalProfile client={createFakeSupabase().client} owner={me} />);
    const bio = await screen.findByLabelText('Présentation') as HTMLTextAreaElement;
    fireEvent.change(bio, { target: { value: 'Nouvelle présentation du cabinet, encore en brouillon.' } });
    fireEvent.change(screen.getByLabelText('Tarif 1 (€)', { exact: false }), { target: { value: '52' } });
    fireEvent.click(screen.getByRole('button', { name: 'Voir l’aperçu de ma fiche' }));

    const preview = screen.getByRole('region', { name: 'Cabinet des Tilleuls' });
    expect(screen.getByText('Aperçu non enregistré')).toBeTruthy();
    expect(screen.getByText(/l’annuaire montre encore ta version enregistrée/)).toBeTruthy();
    expect(within(preview).getByText('Nouvelle présentation du cabinet, encore en brouillon.')).toBeTruthy();
    expect(within(preview).getByText('Vétérinaire · Lille')).toBeTruthy();
    expect(within(preview).getByText('Chiens · Chats')).toBeTruthy();
    expect(within(preview).getByText(/52/)).toBeTruthy();
    expect(document.activeElement?.textContent).toBe('Cabinet des Tilleuls');
    // Aucun lien d'appel, aucune réservation, aucun partage depuis l'aperçu.
    expect(document.querySelector('a[href^="tel:"]')).toBeNull();
    expect(screen.queryByRole('button', { name: /Demander|Réserver|Partager|Copier/ })).toBeNull();
    expect(save).not.toHaveBeenCalled();

    fireEvent.click(screen.getAllByRole('button', { name: 'Revenir au formulaire' })[0]!);
    expect((screen.getByLabelText('Présentation') as HTMLTextAreaElement).value).toBe('Nouvelle présentation du cabinet, encore en brouillon.');
    expect((screen.getByLabelText('Tarif 1 (€)', { exact: false }) as HTMLInputElement).value).toBe('52');
    expect(save).not.toHaveBeenCalled();
  });

  it('une activité jamais enregistrée est annoncée comme invisible, avec les points à corriger', async () => {
    vi.spyOn(proService, 'ownProfessional').mockResolvedValue(null);
    render(<ProfessionalProfile client={createFakeSupabase().client} owner={me} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Voir l’aperçu de ma fiche' }));
    expect(screen.getByText(/personne ne voit cette fiche/)).toBeTruthy();
    expect(screen.getByText(/points à corriger avant l’enregistrement/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Nom de l’activité à indiquer' })).toBeTruthy();
  });
});

describe('aperçu du profil gardien', () => {
  const pets = [{ id: 'pepite', owner_id: me, name: 'Pépite', species: 'chien' }] as PetRow[];
  const profile: SitterProfile = { user_id: me, kind: 'particulier', bio: 'Maison avec jardin, balades matin et soir.', city: 'Lille', latitude: 50.63, longitude: 3.06,
    species: ['chien'], max_weight_kg: null, outdoor: 'jardin', active: true, photo: null, weekdays: [1, 2, 3, 4, 5, 6, 7], capacity: 1, created_at: '', updated_at: '' };
  const open = () => {
    window.history.replaceState(null, '', '/#/garde?vue=profil');
    render(<GardeArea client={createFakeSupabase().client} ownerId={me} pets={pets} />);
  };

  it('distingue les changements en cours de la version publiée, sans demande possible, et le retour garde la saisie', async () => {
    vi.spyOn(sitterService, 'mySitterProfile').mockResolvedValue({ profile, services: [{ service: 'chez_gardien', price_cents: 2000 }], absences: [{ starts_on: '2099-01-01', ends_on: '2099-01-05' }] });
    const save = vi.spyOn(sitterService, 'saveSitterOffer');
    open();
    await screen.findByRole('heading', { name: 'Disponibilités' });
    fireEvent.click(screen.getByRole('button', { name: 'Voir l’aperçu de ma fiche' }));
    expect(screen.getByText(/Aucune modification en cours/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Revenir au formulaire' })[0]!);

    fireEvent.change(screen.getByLabelText('Présentation'), { target: { value: 'Nouvelle présentation, pas encore enregistrée.' } });
    fireEvent.change(screen.getByLabelText(/tarif par/), { target: { value: '25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Voir l’aperçu de ma fiche' }));

    const preview = screen.getByRole('region', { name: 'Aperçu de ma fiche de gardien' });
    expect(document.activeElement).toBe(preview);
    expect(screen.getByText(/Modifications en cours, pas encore visibles : présentation, formules et tarifs/)).toBeTruthy();
    expect(within(preview).getByText('« Nouvelle présentation, pas encore enregistrée. »')).toBeTruthy();
    expect(within(preview).getAllByText(/25/).length).toBeGreaterThan(0);
    expect(within(preview).getByText('Tous les jours')).toBeTruthy();
    // Les absences restent privées ; aucune demande, aucun message, aucun partage.
    expect(within(preview).queryByText(/2099/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Demander une garde|Écrire à|Partager|Copier/ })).toBeNull();
    expect(save).not.toHaveBeenCalled();

    fireEvent.click(screen.getAllByRole('button', { name: 'Revenir au formulaire' })[0]!);
    expect((screen.getByLabelText('Présentation') as HTMLTextAreaElement).value).toBe('Nouvelle présentation, pas encore enregistrée.');
    expect((screen.getByLabelText(/tarif par/) as HTMLInputElement).value).toBe('25');
    expect(save).not.toHaveBeenCalled();
  });
});
