import { Button, Card, FurrixScope, Note, Stack } from '../../design-system';
import { gardeHref } from '../../sitting/links';
import { appointmentHref, receivedHref, slotsHref } from '../../professionals/appointments/types';
import { lostHref } from '../../lost-pets/links';
import './tools.css';

type Topic = { id: string; title: string; steps: string[]; links: { label: string; href: string }[] };

/** Seulement les parcours disponibles aujourd'hui : aucune condition commerciale, aucune fonction annoncée. */
export const topics: Topic[] = [
  {
    id: 'garde',
    title: 'Proposer une garde',
    steps: [
      'Dans Garde, choisis « Proposer des gardes ».',
      'Présente-toi, indique ta ville puis « Trouver » pour situer ton secteur (jamais ton adresse).',
      'Choisis les animaux accueillis, au moins une formule avec son tarif, tes jours et ta capacité.',
      'Publie ton profil : il apparaît dans les recherches des propriétaires proches. Tu peux ensuite ajouter une photo ou le mettre en pause.',
      'Chaque demande reçue arrive dans « Mes gardes » : tu l’acceptes ou la refuses, sans justification.',
    ],
    links: [{ label: 'Proposer des gardes', href: gardeHref({ vue: 'profil' }) }],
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
      'Un rendez-vous : « Mes rendez-vous » montre son statut ; une fois confirmé, tu peux l’ajouter à ton agenda.',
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

export function HelpPage() {
  return <FurrixScope><section className="app-page app-help" aria-labelledby="app-help-title">
    <div>
      <p className="app-eyebrow">Aide</p>
      <h1 id="app-help-title">Comment faire ?</h1>
      <p>Les principaux parcours de Furrix, étape par étape, avec un accès direct à chaque écran.</p>
    </div>
    <ul className="app-help-list">
      {topics.map((t) => <li key={t.id}><Card><Stack gap={3}>
        <h2>{t.title}</h2>
        <ol>{t.steps.map((s) => <li key={s}>{s}</li>)}</ol>
        <div className="app-help-links">{t.links.map((l, i) => <Button key={l.href} as="a" href={l.href} variant={i ? 'quiet' : 'out'} size="sm">{l.label}</Button>)}</div>
      </Stack></Card></li>)}
    </ul>
    <Note>Furrix est en bêta privée : certaines fonctions évoluent encore. Cette aide décrit seulement ce qui est disponible aujourd’hui.</Note>
  </section></FurrixScope>;
}
