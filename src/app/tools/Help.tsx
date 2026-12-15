import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Card, EmptyState, Field, FurrixScope, Input, Note, Stack } from '../../design-system';
import { gardeHref } from '../../sitting/links';
import { appointmentHref, receivedHref, slotsHref } from '../../professionals/appointments/types';
import { lostHref } from '../../lost-pets/links';
import { fold, helpHref, readHelpTopic, type HelpTopic } from './helpLinks';
import { copyLink } from '../../platform/deviceActions';
import { platformLabel, readVersion, versionLine, type VersionInfo } from './appVersion';
import './tools.css';

type Topic = { id: HelpTopic; title: string; steps: string[]; links: { label: string; href: string }[] };

/**
 * Seulement les parcours disponibles aujourd'hui : aucune condition commerciale, aucun remboursement,
 * aucun paiement annoncé comme actif, aucune garantie sur l'import dans un agenda.
 */
export const topics: Topic[] = [
  {
    id: 'trouver-garde',
    title: 'Trouver une garde',
    steps: [
      'Dans Garde, choisis ton animal, la formule, les dates et la commune.',
      'Compare les gardiens en liste ou sur la carte : chaque fiche montre ses jours, ses formules et son tarif.',
      'Sur la fiche, « Demander une garde » envoie ta demande ; le gardien l’accepte ou la refuse.',
      'Rien n’est réservé tant que le suivi de la demande ne l’indique pas.',
    ],
    links: [{ label: 'Chercher une garde', href: gardeHref() }],
  },
  {
    id: 'garde',
    title: 'Proposer une garde',
    steps: [
      'Dans Garde, choisis « Proposer des gardes ».',
      'Présente-toi, indique ta ville puis « Trouver » pour situer ton secteur (jamais ton adresse).',
      'Choisis les animaux accueillis, au moins une formule avec son tarif, tes jours et ta capacité.',
      'Publie ton profil : il apparaît dans les recherches des propriétaires proches. Tu peux ensuite ajouter ou retirer une photo, ou le mettre en pause.',
      'Chaque demande reçue arrive dans « Mes gardes » : tu l’acceptes ou la refuses, sans justification.',
    ],
    links: [{ label: 'Proposer des gardes', href: gardeHref({ vue: 'profil' }) }],
  },
  {
    id: 'rendez-vous',
    title: 'Prendre rendez-vous avec un professionnel',
    steps: [
      'Dans Services, cherche par commune et par catégorie : vétérinaire, toilettage, éducation.',
      'Sur la fiche, choisis l’un des créneaux publiés par l’établissement et envoie ta demande.',
      'L’établissement confirme, propose un autre créneau ou refuse ; la réponse s’affiche dans « Mes rendez-vous ».',
    ],
    links: [
      { label: 'Ouvrir l’annuaire', href: '#/services' },
      { label: 'Mes rendez-vous', href: appointmentHref() },
    ],
  },
  {
    id: 'services',
    title: 'Proposer mes services',
    steps: [
      'Dans Services, ouvre « Mon activité » : nom, catégorie, ville, présentation et animaux accueillis.',
      'Ajoute tes prestations, puis enregistre : ton activité apparaît dans l’annuaire.',
      'Publie tes créneaux : les propriétaires demandent un rendez-vous sur l’un d’eux.',
      'Dans « Demandes reçues », confirme, propose un autre créneau ou refuse.',
    ],
    links: [
      { label: 'Mon activité', href: '#/services?vue=profil' },
      { label: 'Mes créneaux', href: slotsHref },
    ],
  },
  {
    id: 'suivi',
    title: 'Suivre une demande',
    steps: [
      'Une garde : « Mes gardes » montre chaque demande, son étape et la suite à donner.',
      'Un rendez-vous : « Mes rendez-vous » montre son statut. Une fois confirmé, un bouton propose un fichier d’agenda, que ton application d’agenda peut ouvrir.',
      'Côté professionnel, « Demandes reçues » rassemble les demandes à traiter, à venir et passées.',
    ],
    links: [
      { label: 'Mes gardes', href: gardeHref({ vue: 'mes-gardes' }) },
      { label: 'Mes rendez-vous', href: appointmentHref() },
      { label: 'Demandes reçues', href: receivedHref() },
    ],
  },
  {
    id: 'messages',
    title: 'Retrouver mes messages',
    steps: [
      'L’onglet Messages réunit tes conversations : rencontres, gardes et rendez-vous.',
      'Depuis une demande, « Écrire à… » ouvre directement la bonne conversation.',
    ],
    links: [{ label: 'Ouvrir Messages', href: '#/messages' }],
  },
  {
    id: 'perdu',
    title: 'Déclarer un animal perdu',
    steps: [
      'Dans Animaux perdus, choisis « Déclarer une disparition ».',
      'Indique l’animal, le lieu approximatif et le moment où il a été vu pour la dernière fois.',
      'Les membres de ton secteur peuvent signaler une observation. Tu peux copier le lien de l’alerte et la clôturer quand il est retrouvé.',
    ],
    links: [{ label: 'Déclarer une disparition', href: lostHref('new') }],
  },
];

/** Tous les mots tapés doivent se trouver dans le titre ou les étapes, sans tenir compte des accents ni des majuscules. */
export function searchTopics(query: string, list: Topic[] = topics) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  return list.filter((t) => {
    const text = fold([t.title, ...t.steps].join(' '));
    return words.every((w) => text.includes(w));
  });
}

/** Version et plateforme, à copier pour un signalement. Aucune donnée personnelle. */
export function VersionCard() {
  const [info, setInfo] = useState<VersionInfo | null>(null);
  const [copied, setCopied] = useState<'' | 'ok' | 'fail'>('');
  useEffect(() => { let live = true; void readVersion().then((v) => { if (live) setInfo(v); }); return () => { live = false; }; }, []);
  if (!info) return null;
  const line = versionLine(info);
  const copy = async () => { try { await copyLink(line); setCopied('ok'); } catch { setCopied('fail'); } };
  return <Card calm><section aria-labelledby="aide-version-titre"><Stack gap={2}>
    <h2 id="aide-version-titre">Version de Furrix</h2>
    <dl className="app-help-version">
      <div><dt>Version</dt><dd className="fx-num">{info.app ? `${info.app}${info.build ? ` (build ${info.build})` : ''}` : info.web}</dd></div>
      <div><dt>Plateforme</dt><dd>{platformLabel[info.platform]}</dd></div>
      <div><dt>Interface</dt><dd className="fx-num">{info.web}+{info.commit}</dd></div>
    </dl>
    <p className="app-help-version-hint">À joindre à un signalement : ces informations ne contiennent ni ton compte, ni ton adresse e-mail, ni ton appareil.</p>
    <div><Button variant="out" size="sm" onClick={() => { void copy(); }}>Copier ces informations</Button></div>
    <p role="status" className="app-help-version-hint">{copied === 'ok' ? 'Copié.' : copied === 'fail' ? `Copie indisponible ici. Recopie : ${line}` : ''}</p>
  </Stack></section></Card>;
}

export function HelpPage() {
  const [query, setQuery] = useState('');
  // Chaque arrivée compte, même vers la rubrique déjà affichée.
  const [arrival, setArrival] = useState(() => ({ topic: readHelpTopic(window.location.hash), at: 0 }));
  const topic = arrival.topic;
  const search = useRef<HTMLInputElement>(null);
  const results = useMemo(() => searchTopics(query), [query]);

  useEffect(() => {
    const read = () => { setArrival((a) => ({ topic: readHelpTopic(window.location.hash), at: a.at + 1 })); };
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  // Arrivée sur une rubrique : la recherche est vidée, la rubrique défile en haut et son titre reçoit le focus
  // (après celui que la coque donne au contenu à chaque changement d'écran).
  useEffect(() => {
    if (!topic) return;
    setQuery('');
    const frame = window.requestAnimationFrame(() => {
      const title = document.getElementById(`aide-${topic}-titre`);
      title?.scrollIntoView?.({ block: 'start' });
      title?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [topic, arrival.at]);

  const clear = () => { setQuery(''); search.current?.focus(); };
  const count = results.length;
  return <FurrixScope><section className="app-page app-help" aria-labelledby="app-help-title">
    <div>
      <p className="app-eyebrow">Aide</p>
      <h1 id="app-help-title">Comment faire ?</h1>
      <p>Les principaux parcours de Furrix, étape par étape, avec un accès direct à chaque écran.</p>
    </div>

    <div className="app-help-search" role="search">
      <Field label="Rechercher dans l’aide" hint="Par exemple : créneau, photo, perdu.">
        <Input ref={search} type="search" value={query} autoComplete="off" enterKeyHint="search"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape' && query) { e.preventDefault(); clear(); } }} />
      </Field>
      {query && <Button variant="quiet" size="sm" onClick={clear}>Effacer la recherche</Button>}
    </div>
    <p className="app-help-count" role="status">{query ? (count ? `${count} rubrique${count > 1 ? 's' : ''} correspond${count > 1 ? 'ent' : ''} à « ${query.trim()} ».` : '') : ''}</p>

    {!query && <nav className="app-help-index" aria-label="Rubriques de l’aide">
      <ul>{topics.map((t) => <li key={t.id}><a href={helpHref(t.id)} aria-current={t.id === topic ? 'location' : undefined}>{t.title}</a></li>)}</ul>
    </nav>}

    {count ? <ul className="app-help-list">
      {results.map((t) => <li key={t.id}><Card><section aria-labelledby={`aide-${t.id}-titre`}><Stack gap={3}>
        <h2 id={`aide-${t.id}-titre`} tabIndex={-1}>{t.title}</h2>
        <ol>{t.steps.map((s) => <li key={s}>{s}</li>)}</ol>
        <div className="app-help-links">{t.links.map((l, i) => <Button key={l.href} as="a" href={l.href} variant={i ? 'quiet' : 'out'} size="sm">{l.label}</Button>)}</div>
      </Stack></section></Card></li>)}
    </ul> : <EmptyState icon="search" title="Aucune rubrique ne correspond"
      action={<Button variant="out" size="sm" onClick={clear}>Effacer la recherche</Button>}>
      Rien ne correspond à « {query.trim()} ». Essaie un autre mot, ou parcours toutes les rubriques.
    </EmptyState>}
    <VersionCard />
    <Note>Furrix est en bêta privée : certaines fonctions évoluent encore. Cette aide décrit seulement ce qui est disponible aujourd’hui.</Note>
  </section></FurrixScope>;
}
