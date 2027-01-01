import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import AdoptionPreview from './AdoptionPreview';
import { animals, shelters } from './fixtures';
import { initialState, updateAdoption, visibleAnimals, type AdoptionState, type Action } from './model';

const apply = (state: AdoptionState, action: Action) => updateAdoption(state, action, animals, shelters);
const submit = (state: AdoptionState, animalId: string) => apply(state, { type: 'submit', animalId, acknowledged: true });
afterEach(cleanup);

describe('Adoption : contrat local du prototype', () => {
  it('n’affiche que les fiches contrôlées d’une structure contrôlée et âgées de huit semaines au moins', () => {
    expect(visibleAnimals(animals, shelters).map(item => item.id)).toEqual(['nova', 'moka', 'plume', 'oscar']);
    expect(visibleAnimals([{ ...animals[0]!, shelterId: 'demo-3' }], shelters)).toEqual([]);
    expect(visibleAnimals([{ ...animals[0]!, reviewed: false }], shelters)).toEqual([]);
  });
  it('rejette une demande sans sensibilisation ou fiche disponible', () => {
    expect(apply(initialState, { type: 'submit', animalId: 'nova', acknowledged: false }).error).toBe(true);
    for (const id of ['pending', 'young', 'absent']) expect(submit(initialState, id).requests).toEqual([]);
  });
  it('bloque les doublons et la quatrième demande active, puis libère une place après retrait', () => {
    let state = submit(initialState, 'nova');
    expect(submit(state, 'nova').requests).toHaveLength(1);
    state = submit(submit(state, 'moka'), 'plume');
    expect(submit(state, 'oscar').error).toBe(true);
    state = apply(state, { type: 'withdraw', id: 2 });
    state = submit(state, 'oscar');
    expect(state.requests.map(item => item.status)).toEqual(['submitted', 'withdrawn', 'submitted', 'submitted']);
  });
  it('isole la réponse par refuge, empêche les réponses tardives et garde la rencontre active', () => {
    const state = submit(initialState, 'nova');
    expect(apply(state, { type: 'respond', id: 1, shelterId: 'demo-2', status: 'meeting' }).error).toBe(true);
    const meeting = apply(state, { type: 'respond', id: 1, shelterId: 'demo-1', status: 'meeting' });
    expect(meeting.requests[0]?.status).toBe('meeting');
    expect(submit(meeting, 'nova').error).toBe(true);
    expect(apply(meeting, { type: 'respond', id: 1, shelterId: 'demo-1', status: 'meeting' }).error).toBe(true);
    const withdrawn = apply(meeting, { type: 'withdraw', id: 1 });
    expect(apply(withdrawn, { type: 'respond', id: 1, shelterId: 'demo-1', status: 'declined' }).error).toBe(true);
    expect(apply(withdrawn, { type: 'reset' })).toEqual(initialState);
  });
  it('libère une place après refus', () => {
    const state = submit(submit(submit(initialState, 'nova'), 'moka'), 'plume');
    const declined = apply(state, { type: 'respond', id: 1, shelterId: 'demo-1', status: 'declined' });
    expect(declined.requests[0]?.status).toBe('declined');
    expect(submit(declined, 'oscar').error).toBe(false);
  });
});

describe('Adoption : parcours de démonstration', () => {
  it('filtre par espèce et ville, avec état vide explicite', () => {
    render(<AdoptionPreview />);
    expect(screen.getAllByRole('button', { name: /Découvrir/ })).toHaveLength(4);
    fireEvent.change(screen.getByLabelText('Espèce'), { target: { value: 'Chien' } });
    expect(screen.getAllByRole('button', { name: /Découvrir/ })).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Ville, nom ou race'), { target: { value: 'valenciennes' } });
    expect(screen.getByRole('button', { name: 'Découvrir Nova' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Découvrir Oscar' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Ville, nom ou race'), { target: { value: 'aucun' } });
    expect(screen.getByText('Aucun animal ne correspond à ces critères.')).toBeTruthy();
  });
  it('permet une demande, une proposition par le bon refuge, le suivi et le retrait', () => {
    render(<AdoptionPreview />);
    fireEvent.click(screen.getByRole('button', { name: 'Découvrir Nova' }));
    const send = screen.getByRole('button', { name: 'Envoyer une demande de démonstration' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox'));
    expect(send.disabled).toBe(false);
    fireEvent.click(send);
    expect(screen.getByText('En attente du refuge')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Refuge' }));
    fireEvent.change(screen.getByLabelText('Structure de démonstration'), { target: { value: 'demo-2' } });
    expect(screen.getByText('Aucune demande reçue.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Structure de démonstration'), { target: { value: 'demo-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Proposer une rencontre' }));
    fireEvent.click(screen.getByRole('button', { name: 'Futur adoptant' }));
    expect(screen.getByText('Rencontre proposée')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retirer la demande pour Nova' }));
    expect(screen.getByText('Demande retirée', { selector: 'strong' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Réinitialiser la démo' }));
    expect(screen.getByRole('button', { name: 'Mes demandes (0/3)' })).toBeTruthy();
  });
});
