import { useReducer, useState } from 'react';
import { Cat, Dog, Rabbit } from 'lucide-react';
import { Button, FurrixProvider, FurrixScope, Logo } from '../design-system';
import '../design-system/styles';
import '../app/shell.css';
import './adoption.css';
import { animals, shelters } from './fixtures';
import { active, initialState, statusLabels, updateAdoption, visibleAnimals, type Species, type Animal } from './model';

const published = visibleAnimals(animals, shelters);
const icons = { Chien: Dog, Chat: Cat, Lapin: Rabbit };
const shelterFor = (animal: Animal) => shelters.find(shelter => shelter.id === animal.shelterId)!;
const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr');

function AnimalDetails({ animal }: { animal: Animal }) {
  const Icon = icons[animal.species];
  const shelter = shelterFor(animal);
  return <>
    <div className="adoption-portrait"><Icon size={64} strokeWidth={1.4} aria-hidden="true" /></div>
    <h3>{animal.name}</h3>
    <p>{animal.species} · {animal.breed} · {animal.ageLabel} · {animal.sex}</p>
    <p>{shelter.name} · {shelter.city}</p>
    <p>{animal.description}</p>
    <p className="app-small">Fiche fictive contrôlée dans le scénario. Aucun identifiant I-CAD réel.</p>
  </>;
}

export default function AdoptionPreview() {
  const [state, dispatch] = useReducer((current: typeof initialState, action: Parameters<typeof updateAdoption>[1]) =>
    updateAdoption(current, action, animals, shelters), initialState);
  const [role, setRole] = useState<'adopter' | 'shelter'>('adopter');
  const [species, setSpecies] = useState<Species | ''>('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [shelterId, setShelterId] = useState('demo-1');
  const [adopterTab, setAdopterTab] = useState<'catalogue' | 'requests'>('catalogue');
  const currentAnimal = published.find(animal => animal.id === selected);
  const openCount = state.requests.filter(active).length;
  const catalogue = published.filter(animal => (!species || species === animal.species) &&
    normalize([animal.name, shelterFor(animal).city, animal.breed].join(' ')).includes(normalize(search.trim())));
  const requested = currentAnimal && state.requests.some(request => active(request) && request.animalId === currentAnimal.id);

  function showCatalogue() { setSelected(null); setAcknowledged(false); setAdopterTab('catalogue'); }
  function showRequests() { setSelected(null); setAcknowledged(false); setAdopterTab('requests'); }

  return <FurrixProvider><div className="furrix-shell adoption-demo">
    <div className="app-preview" role="status">Prototype local · animaux et refuges fictifs · aucune donnée envoyée</div>
    <main>
      <FurrixScope><Logo /></FurrixScope>
      <header className="adoption-heading">
        <h1>Adoption</h1>
        <p>Accueillir un animal, c’est s’engager pour toute sa vie. Prépare ton foyer, le temps et le budget nécessaires avant de contacter une structure.</p>
        <div className="adoption-actions" aria-label="Rôle de démonstration">
          <FurrixScope><Button variant={role === 'adopter' ? 'ink' : 'out'} aria-pressed={role === 'adopter'} onClick={() => setRole('adopter')}>Futur adoptant</Button></FurrixScope>
          <FurrixScope><Button variant={role === 'shelter' ? 'ink' : 'out'} aria-pressed={role === 'shelter'} onClick={() => setRole('shelter')}>Refuge</Button></FurrixScope>
        </div>
      </header>
      {state.notice && <p className="adoption-notice" role={state.error ? 'alert' : 'status'}>{state.notice}</p>}
      {role === 'adopter' ? <>
        <nav className="adoption-actions" aria-label="Parcours adoption">
          <FurrixScope><Button variant={adopterTab === 'catalogue' ? 'ink' : 'out'} onClick={showCatalogue}>Les animaux</Button></FurrixScope>
          <FurrixScope><Button variant={adopterTab === 'requests' ? 'ink' : 'out'} onClick={showRequests}>Mes demandes ({openCount}/3)</Button></FurrixScope>
        </nav>
        {adopterTab === 'requests' ? <section><h2>Mes demandes</h2>
          {state.requests.length === 0 && <p>Aucune demande pour le moment.</p>}
          <div className="adoption-grid">{state.requests.map(request => {
            const animal = published.find(item => item.id === request.animalId)!;
            return <article className="adoption-card" key={request.id}><h3>{animal.name}</h3>
              <p>{shelterFor(animal).name}</p><p><strong>{statusLabels[request.status]}</strong></p>
              {request.status === 'meeting' && <p>Le refuge souhaite échanger avant toute décision. Cette étape ne vaut pas adoption.</p>}
              {active(request) && <FurrixScope><Button variant="out" onClick={() => dispatch({ type: 'withdraw', id: request.id })}>Retirer la demande pour {animal.name}</Button></FurrixScope>}
            </article>;
          })}</div>
        </section> : currentAnimal ? <section className="adoption-detail">
          <FurrixScope><Button variant="quiet" onClick={showCatalogue}>Retour aux animaux</Button></FurrixScope>
          <article className="adoption-card"><h2>Faire connaissance</h2><AnimalDetails animal={currentAnimal} />
            <p>Les éventuels frais se règlent directement à la structure, jamais sur Furrix. Identité, certificat et délai de réflexion restent à vérifier avant toute adoption réelle.</p>
            {requested ? <p>Tu as déjà une demande en cours pour {currentAnimal.name}.</p> : openCount >= 3 ? <p>Trois demandes sont déjà en cours. Retire une demande avant de poursuivre.</p> :
              <form onSubmit={event => {
                event.preventDefault();
                dispatch({ type: 'submit', animalId: currentAnimal.id, acknowledged });
                if (acknowledged) showRequests();
              }}>
                <label className="adoption-ack"><input type="checkbox" checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)} required /> J’ai compris qu’une demande ne garantit pas une adoption et que l’accueil d’un animal est un engagement durable.</label>
                <FurrixScope><Button type="submit" disabled={!acknowledged}>Envoyer une demande de démonstration</Button></FurrixScope>
              </form>}
          </article>
        </section> : <section>
          <h2>Les animaux à rencontrer</h2>
          <div className="adoption-filters">
            <label>Espèce<select value={species} onChange={event => setSpecies(event.target.value as Species | '')}><option value="">Toutes les espèces</option>{Object.keys(icons).map(item => <option key={item}>{item}</option>)}</select></label>
            <label>Ville, nom ou race<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Valenciennes, Nova…" /></label>
          </div>
          <p role="status">{catalogue.length} {catalogue.length === 1 ? 'animal' : 'animaux'}</p>
          <div className="adoption-grid">{catalogue.map(animal => <article className="adoption-card" key={animal.id}><AnimalDetails animal={animal} /><FurrixScope><Button variant="out" block onClick={() => { setSelected(animal.id); setAcknowledged(false); }}>Découvrir {animal.name}</Button></FurrixScope></article>)}</div>
          {!catalogue.length && <p>Aucun animal ne correspond à ces critères.</p>}
        </section>}
      </> : <section>
        <h2>Demandes reçues</h2>
        <label className="adoption-shelter">Structure de démonstration<select value={shelterId} onChange={event => setShelterId(event.target.value)}>{shelters.filter(shelter => shelter.reviewed).map(shelter => <option key={shelter.id} value={shelter.id}>{shelter.name}</option>)}</select></label>
        <div className="adoption-grid">{state.requests.filter(request => published.some(animal => animal.id === request.animalId && animal.shelterId === shelterId)).map(request => {
          const animal = published.find(item => item.id === request.animalId)!;
          return <article className="adoption-card" key={request.id}><h3>Demande pour {animal.name}</h3><p>Adoptant fictif · dossier {request.id}</p><p><strong>{statusLabels[request.status]}</strong></p>
            {active(request) && <div className="adoption-actions">
              {request.status === 'submitted' && <FurrixScope><Button variant="ink" onClick={() => dispatch({ type: 'respond', id: request.id, shelterId, status: 'meeting' })}>Proposer une rencontre</Button></FurrixScope>}
              <FurrixScope><Button variant="out" onClick={() => dispatch({ type: 'respond', id: request.id, shelterId, status: 'declined' })}>Refuser</Button></FurrixScope>
            </div>}
          </article>;
        })}</div>
        {!state.requests.some(request => published.some(animal => animal.id === request.animalId && animal.shelterId === shelterId)) && <p>Aucune demande reçue.</p>}
        <p className="app-small">Le changement de rôle simule les deux parcours. Aucun droit serveur n’est démontré ici.</p>
      </section>}
      <footer className="app-footer"><p>Les demandes sont conservées seulement dans cette page, jusqu’à son rechargement. Aucune adoption ne peut être finalisée.</p><FurrixScope><Button variant="quiet" onClick={() => { dispatch({ type: 'reset' }); setRole('adopter'); setSearch(''); setSpecies(''); setShelterId('demo-1'); showCatalogue(); }}>Réinitialiser la démo</Button></FurrixScope></footer>
    </main>
  </div></FurrixProvider>;
}
