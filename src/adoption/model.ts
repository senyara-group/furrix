/** Contrat local du prototype : aucune assertion sur une vérification réelle ou une cession. */
export type Species = 'Chien' | 'Chat' | 'Lapin';
export type Shelter = { id: string; name: string; city: string; reviewed: boolean };
export type Animal = {
  id: string; shelterId: string; name: string; species: Species; ageWeeks: number;
  ageLabel: string; breed: string; sex: 'Femelle' | 'Mâle'; description: string; reviewed: boolean;
};
export type RequestStatus = 'submitted' | 'meeting' | 'declined' | 'withdrawn';
export type AdoptionRequest = { id: number; animalId: string; status: RequestStatus };
export type AdoptionState = { requests: AdoptionRequest[]; nextId: number; notice: string; error: boolean };
export const initialState: AdoptionState = { requests: [], nextId: 1, notice: '', error: false };
export const active = (request: AdoptionRequest) => request.status === 'submitted' || request.status === 'meeting';
export const visibleAnimals = (animals: readonly Animal[], shelters: readonly Shelter[]) =>
  animals.filter(animal => animal.reviewed && animal.ageWeeks >= 8 &&
    shelters.some(shelter => shelter.id === animal.shelterId && shelter.reviewed));

export type Action =
  | { type: 'submit'; animalId: string; acknowledged: boolean }
  | { type: 'withdraw'; id: number }
  | { type: 'respond'; id: number; shelterId: string; status: 'meeting' | 'declined' }
  | { type: 'reset' };

export function updateAdoption(state: AdoptionState, action: Action, animals: readonly Animal[], shelters: readonly Shelter[]): AdoptionState {
  const fail = (notice: string): AdoptionState => ({ ...state, notice, error: true });
  const success = (requests: AdoptionRequest[], notice: string, nextId = state.nextId): AdoptionState =>
    ({ requests, notice, error: false, nextId });
  if (action.type === 'reset') return initialState;
  if (action.type === 'submit') {
    if (!action.acknowledged) return fail('Lis et confirme les informations avant de poursuivre.');
    if (!visibleAnimals(animals, shelters).some(animal => animal.id === action.animalId)) return fail('Cette fiche n’est pas disponible.');
    if (state.requests.some(request => active(request) && request.animalId === action.animalId)) return fail('Une demande est déjà en cours pour cet animal.');
    if (state.requests.filter(active).length >= 3) return fail('Tu as déjà trois demandes en cours. Retire une demande avant d’en envoyer une nouvelle.');
    return success([...state.requests, { id: state.nextId, animalId: action.animalId, status: 'submitted' }],
      'Demande de démonstration enregistrée. Aucun refuge réel n’a été contacté.', state.nextId + 1);
  }
  const request = state.requests.find(item => item.id === action.id);
  if (!request || !active(request)) return fail('Cette demande n’est plus modifiable.');
  if (action.type === 'respond') {
    const animal = animals.find(item => item.id === request.animalId);
    if (!animal || animal.shelterId !== action.shelterId || !shelters.some(shelter => shelter.id === action.shelterId && shelter.reviewed))
      return fail('Cette demande n’appartient pas à ce refuge.');
    if (request.status === 'meeting' && action.status === 'meeting') return fail('Une rencontre a déjà été proposée.');
  }
  const status = action.type === 'withdraw' ? 'withdrawn' : action.status;
  return success(state.requests.map(item => item.id === request.id ? { ...item, status } : item),
    status === 'withdrawn' ? 'Demande retirée.' : status === 'declined' ? 'Demande refusée dans la démonstration.' : 'Rencontre proposée dans la démonstration.');
}

export const statusLabels: Record<RequestStatus, string> = {
  submitted: 'En attente du refuge',
  meeting: 'Rencontre proposée',
  declined: 'Demande refusée',
  withdrawn: 'Demande retirée',
};
