import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Alert, Button, Field, Input, Select, StatusBadge } from '../design-system';
import { PET_SPECIES } from '../types/pet';
import type { FurrixClient } from '../services/supabaseClient';
import { listLost } from './service';
import type { LostAlert } from './types';

const speciesLabels: Record<(typeof PET_SPECIES)[number], string> = {
  chien: 'Chien', chat: 'Chat', lapin: 'Lapin', oiseau: 'Oiseau', reptile: 'Reptile',
  rongeur: 'Rongeur', cheval: 'Cheval', ferme: 'Animal de ferme',
};
const normalize = (value: string) => value.trim().toLocaleLowerCase('fr-FR');
const pageSize = 30; // Limite effective de listLost, avant le filtrage par espèce.

type Criteria = { city: string; species: string };
type Results = { criteria: Criteria; rows: LostAlert[]; next?: string };

/** Rapprochement indicatif à partir des annonces déjà accessibles ; aucune déclaration de trouvé n'est créée. */
export function FoundAnimalAssist({ client, openAlert }: {
  client: FurrixClient;
  openAlert: (id: string) => void;
}) {
  const [city, setCity] = useState('');
  const [species, setSpecies] = useState('');
  const [results, setResults] = useState<Results | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sequence = useRef(0);
  useEffect(() => () => { sequence.current++; }, [client]);

  const invalidate = () => {
    sequence.current++;
    setResults(null);
    setBusy(false);
    setError('');
  };
  const search = async (filters: Criteria, previous?: Results) => {
    const request = ++sequence.current;
    const current = () => sequence.current === request;
    setBusy(true);
    setError('');
    try {
      const page = await listLost(client, filters.city, previous?.next);
      if (!current()) return;
      const matches = page.filter(a => a.status === 'lost' && !a.is_mine
        && normalize(a.city) === normalize(filters.city) && a.species === filters.species);
      const last = page[page.length - 1]?.id;
      // Le curseur doit suivre la page serveur, pas la dernière correspondance filtrée.
      const next = page.length === pageSize && last !== previous?.next ? last : undefined;
      setResults({ criteria: filters, rows: [...new Map([...(previous?.rows ?? []), ...matches].map(a => [a.id, a])).values()], next });
    } catch {
      if (current()) setError(previous ? 'La suite des alertes n’a pas pu être chargée. Réessaie.' : 'La recherche est indisponible. Réessaie plus tard.');
    } finally {
      if (current()) setBusy(false);
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const town = city.trim();
    if (!town || town.length > 80 || !PET_SPECIES.some(value => value === species)) {
      setError('Renseigne la commune et l’espèce de l’animal.');
      return;
    }
    setResults(null);
    void search({ city: town, species });
  };
  return <section aria-labelledby="found-title">
    <h2 id="found-title">Tu as trouvé un animal ?</h2>
    <Alert tone="info" title="Priorité à la sécurité">
      N’approche pas un animal blessé, apeuré ou dangereux. Demande conseil à un vétérinaire ou aux services locaux compétents pour une prise en charge et une vérification d’identification.
    </Alert>
    <div className="app-lost-card">
      <h3>Rechercher une disparition</h3>
      <p>Indique la commune et l’espèce observée. La recherche consulte les alertes accessibles, sans publier de déclaration ni communiquer ta position GPS.</p>
      <form onSubmit={submit} noValidate>
        <div className="app-lost-fields">
          <Field label="Commune de l’observation">
            <Input value={city} maxLength={80} required placeholder="Ex. Lille" onChange={event => { invalidate(); setCity(event.target.value); }} />
          </Field>
          <Field label="Espèce observée">
            <Select value={species} required onChange={event => { invalidate(); setSpecies(event.target.value); }}>
              <option value="">Choisir une espèce</option>
              {PET_SPECIES.map(value => <option value={value} key={value}>{speciesLabels[value]}</option>)}
            </Select>
          </Field>
        </div>
        <div className="app-lost-actions"><Button type="submit" variant="main" loading={busy && !results}>Rechercher les alertes</Button></div>
      </form>
      {error && <Alert tone="err" title={error} />}
      {results && <div aria-live="polite">
        <h3>Alertes à comparer</h3>
        <p>Ces annonces concernent la même commune et la même espèce. Elles ne prouvent pas l’identité de l’animal.</p>
        {results.rows.length === 0 ? <p>{results.next ? 'Aucune correspondance dans les pages consultées pour le moment.' : 'Aucune alerte compatible dans les résultats consultés.'}</p> :
          <div className="app-lost-grid">{results.rows.map(a => <article key={a.id} className="app-lost-card">
            <StatusBadge status="alert">Recherché</StatusBadge>
            <h4>{a.display_name}</h4>
            <p>{a.species} · {a.city}</p>
            <p className="app-lost-text">{a.description}</p>
            <Button variant="out" onClick={() => openAlert(a.id)} aria-label={`Comparer l’alerte de ${a.display_name}`}>Comparer l’alerte</Button>
          </article>)}</div>}
        {results.next && <Button variant="out" loading={busy} onClick={() => void search(results.criteria, results)}>Voir d’autres alertes</Button>}
        <p>Si une fiche semble correspondre, ouvre-la pour envoyer une observation privée au propriétaire.</p>
      </div>}
    </div>
    <div className="app-lost-card">
      <h3>Si tu ne reconnais pas l’animal</h3>
      <p>Une absence d’alerte ne signifie pas que l’animal est abandonné. Contacte un vétérinaire ou la mairie pour connaître le service de prise en charge adapté. Ne publie pas d’adresse précise ni de numéro de puce.</p>
      <p>Furrix ne consulte pas les fichiers d’identification et ne permet pas encore de publier une annonce autonome d’animal trouvé.</p>
    </div>
  </section>;
}
