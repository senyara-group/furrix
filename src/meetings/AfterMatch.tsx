import {AppError} from '../services/errors';
import {useInbox,useMessageDraft,type InboxFilter} from './messageDrafts';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import {
  ActionBar, Alert, Button, Card, ChatLayout, ChipGroup, ChatThread, CheckList, Composer, DetailLayout, EmptyState, Field, FurrixScope, Icon,
  Input, ListHeader, Loading, MessageBubble, Note, OptionGroup, Page, PageHeader, ResultList, ResultRow, Separator, SlotGrid, Stack, StatusBadge,
  Steps, SystemMessage, Text, Textarea, Who, type StepState,
} from '../design-system';
import type { FurrixClient } from '../services/supabaseClient';
import { usePhoneBar } from '../app/phoneBar';
import { createProposal, endMatch, latestProposal, listMyMatches, loadMessages, loadOlderMessages, reportOrBlock, sendMessage, updateProposal } from './service';
import type { MatchMessage, MeetingProposal, MyMatch, ProposalDraft, ReportReason } from './types';
import { usePetPhotoUrl } from './usePetPhotoUrl';
import { messagesHref, views, type View } from './links';
import { cap, longSlot, nextSlotInput, SlotField } from './SlotField';
import { listSittingThreads } from '../sitting/service';
import { listProfessionalThreads } from '../professionals/appointments/service';
import { appointmentChatHref, labels as appointmentLabels, type ProThread } from '../professionals/appointments/types';
import { chatHref } from '../sitting/links';
import type { SittingThread } from '../sitting/types';
import { phaseOf as sittingPhase, shortPeriod, statusOf as sittingStatus } from '../sitting/format';
import { CalendarButton } from '../app/tools/DeviceActions';
import { furrixLink } from '../platform/deviceActions';
import './after-match.css';

const activityLabel = { balade: 'Balade', jeu: 'Jeu au parc' } as const;
const reasons: Array<{ value: ReportReason; label: string }> = [
  { value: 'profil_trompeur', label: 'Profil trompeur' }, { value: 'message_deplace', label: 'Message déplacé' },
  { value: 'animal_danger', label: 'Animal en danger' }, { value: 'autre', label: 'Autre' },
];
const species: Record<string, [string, string]> = { chien: ['Chien', 'Chienne'], chat: ['Chat', 'Chatte'] };
const STEP_LABELS = ['Match', 'Proposition', 'Réponse', 'Rencontre'];

/** « Sam. 22 · 10:00 » */
const shortSlot = (iso: string) => {
  const d = new Date(iso);
  return `${cap(new Intl.DateTimeFormat('fr-FR', { weekday: 'short' }).format(d))} ${d.getDate()} · ${new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(d)}`;
};
const day = (iso: string) => new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(iso));
const time = (iso: string) => new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const ownerOf = (m: MyMatch) => m.owner_name?.trim() || 'son propriétaire';
const describe = (m: MyMatch) => [species[m.species]?.[m.gender === '♀' ? 1 : 0] ?? null, m.breed, m.age].filter(Boolean).join(' · ');
const steps = (reached: number, stopped = false) => STEP_LABELS.map((label, i): { label: string; state: StepState } =>
  ({ label, state: i < reached ? 'done' : i === reached ? (stopped ? 'stop' : 'now') : 'todo' }));

/** Paramètres de la page Messages dans l'adresse : `#/messages?match=…&vue=…`. */
function useMessagesParams() {
  const read = () => new URLSearchParams(window.location.hash.split('?')[1] ?? '');
  const [params, setParams] = useState(read);
  useEffect(() => {
    const update = () => setParams(read());
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  const view = params.get('vue');
  return { match: params.get('match'), view: (views as readonly string[]).includes(view ?? '') ? view as View : 'conversation' };
}
const go = (match?: string, view?: View) => { window.location.hash = messagesHref(match, view); };

/** Actualisation périodique, suspendue quand l'onglet est caché et relancée dès son retour. Renvoie le nettoyage. */
function poll(run: () => unknown, every: number, stop: () => void) {
  const tick = () => { if (!document.hidden) void run(); };
  const timer = window.setInterval(tick, every);
  document.addEventListener('visibilitychange', tick);
  return () => { stop(); window.clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
}

/* ───────── Liste des matchs ───────── */

const statusOf: Record<string, { status: 'wait' | 'todo' | 'ok' | 'stop'; label: string }> = {
  pending: { status: 'wait', label: 'Proposition en attente' }, accepted: { status: 'ok', label: 'Rencontre confirmée' },
  declined: { status: 'stop', label: 'Proposition déclinée' }, cancelled: { status: 'stop', label: 'Rencontre annulée' },
};

/** Date du dernier échange : « 14:05 », « Hier », « Lun. », « 12 nov. » ou « 12 nov. 2025 ». */
export function inboxDate(iso: string, now = new Date()) {
  const d = new Date(iso), start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(now) - start(d)) / 86400_000);
  if (days <= 0) return time(iso);
  if (days === 1) return 'Hier';
  if (days < 7) return cap(new Intl.DateTimeFormat('fr-FR', { weekday: 'short' }).format(d));
  return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' as const } : {}) }).format(d);
}
const clip = (text: string, max = 80) => { const t = text.trim().replace(/\s+/g, ' '); return t.length > max ? `${t.slice(0, max)}…` : t; };
/** Deux lignes sous le nom : le contexte (catégorie, animal, prestation) puis le dernier message ou le brouillon. */
function InboxMeta({ context, last, draft, empty }: { context: string; last: string | null; draft: string; empty: string }) {
  return <><span className="am-inbox__ctx">{context}</span>
    <span className="am-inbox__last">{draft.trim() ? <><b>Brouillon :</b> {clip(draft)}</> : last?.trim() ? `« ${clip(last)} »` : empty}</span></>;
}
const dateAside = (iso: string | null) => iso ? <time dateTime={iso}>{inboxDate(iso)}</time> : undefined;
const badges = (draft: string, status?: { status: ComponentProps<typeof StatusBadge>['status']; label: string }) => draft.trim() || status
  ? <span className="am-inbox__tags">{draft.trim() ? <StatusBadge status="todo">Brouillon</StatusBadge> : null}{status ? <StatusBadge status={status.status}>{status.label}</StatusBadge> : null}</span>
  : undefined;

function MatchRow({ client, match }: { client: FurrixClient; match: MyMatch }) {
  const url = usePetPhotoUrl(client, match.photo);
  const [draft] = useMessageDraft(match.match_id);
  const status = match.proposal_status ? statusOf[match.proposal_status] : undefined;
  return <li><ResultRow as="a" href={messagesHref(match.match_id)} className="am-inbox" photo={url ? { src: url, alt: '' } : undefined} initials={url ? undefined : match.name.charAt(0).toUpperCase()}
    name={`${match.name} et ${ownerOf(match)}`} aside={dateAside(match.last_at ?? match.matched_at)} tag={badges(draft, status)}
    meta={<InboxMeta context={`Rencontre · avec ${match.my_pet_name}`} last={match.last_text} draft={draft} empty={`Match le ${day(match.matched_at)} · dis bonjour !`} />} /></li>;
}

function SittingInboxRow({ thread: t }: { thread: SittingThread }) {
  const [draft] = useMessageDraft('garde:' + t.owner_id + ':' + t.sitter_id);
  const name = t.other_name?.trim() || (t.role === 'owner' ? 'Le gardien' : 'Le propriétaire');
  const phase = t.sitting_status && t.starts_at && t.ends_at ? sittingPhase({ status: t.sitting_status, starts_at: t.starts_at, ends_at: t.ends_at }) : null;
  const status = !phase ? undefined : phase === 'cancelled' ? { status: 'stop' as const, label: 'Garde annulée' } : sittingStatus(phase, t.role, name);
  const context = ['Garde', t.role === 'owner' ? 'ton gardien' : 'te confie un animal', t.starts_at && t.ends_at ? shortPeriod(t.starts_at, t.ends_at) : null].filter(Boolean).join(' · ');
  return <li><ResultRow as="a" href={chatHref(t.owner_id, t.sitter_id, true)} className="am-inbox" initials={name.charAt(0).toUpperCase()} name={name}
    aside={dateAside(t.last_at)} tag={badges(draft, status)}
    meta={<InboxMeta context={context} last={t.last_text} draft={draft} empty="Pas encore de message" />} /></li>;
}

/** Une conversation Services : l'autre personne, la prestation et son créneau, le dernier message (ou le brouillon). */
function ServiceInboxRow({ thread: t }: { thread: ProThread }) {
  const [draft] = useMessageDraft('services:' + t.appointment_id);
  const name = t.other_name?.trim() || (t.role === 'owner' ? 'L’établissement' : 'Le propriétaire');
  const tone = t.status === 'confirmed' ? 'ok' : t.status === 'pending' || t.status === 'countered' ? 'wait' : 'stop';
  return <li><ResultRow as="a" href={appointmentChatHref(t.appointment_id, true)} className="am-inbox" initials={name.charAt(0).toUpperCase()} name={name}
    aside={dateAside(t.last_at)} tag={badges(draft, { status: tone, label: appointmentLabels[t.status] })}
    meta={<InboxMeta context={`Services · ${t.service_name} · ${shortSlot(t.starts_at)}`} last={t.last_text} draft={draft} empty="Pas encore de message" />} /></li>;
}

type Kind = Exclude<InboxFilter, 'toutes'>;
type Source<T> = { status: 'loading' | 'ready' | 'error'; data: T[] };
const KINDS: Kind[] = ['rencontres', 'garde', 'services'];
const kindLabel: Record<Kind, string> = { rencontres: 'Rencontres', garde: 'Garde', services: 'Services' };
const filterOptions: Array<{ value: InboxFilter; label: string }> = [{ value: 'toutes', label: 'Toutes' }, ...KINDS.map((k) => ({ value: k, label: kindLabel[k] }))];
const emptyOf: Record<Kind, { title: string; text: string; action: string; href: string }> = {
  rencontres: { title: 'Pas encore de rencontre', text: 'Un j’aime de chaque côté et la conversation s’ouvre ici.', action: 'Découvrir des compagnons', href: '#/rencontres' },
  garde: { title: 'Pas encore de conversation de garde', text: 'Écris à un gardien depuis sa fiche : vos échanges arrivent ici.', action: 'Trouver un gardien', href: '#/garde' },
  services: { title: 'Pas encore de conversation de service', text: 'Un message sur une demande de rendez-vous ouvre la conversation ici.', action: 'Voir les services', href: '#/services' },
};
const searchHint: Record<InboxFilter, string> = {
  toutes: 'Essaie le prénom d’un propriétaire, le nom d’un animal, d’un gardien, d’un établissement ou d’une prestation.',
  rencontres: 'Essaie le prénom du propriétaire ou le nom d’un des deux animaux.',
  garde: 'Essaie le prénom du gardien ou du propriétaire.',
  services: 'Essaie le nom de l’établissement, du propriétaire ou de la prestation.',
};
const normalize = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('fr-FR');
/** Une panne réseau garde les dernières conversations ; un refus ou une erreur inconnue les retire. */
const settle = <T,>(result: PromiseSettledResult<T[]>, old: Source<T>): Source<T> =>
  result.status === 'fulfilled' ? { status: 'ready', data: result.value }
    : { status: 'error', data: result.reason instanceof AppError && result.reason.code === 'network' ? old.data : [] };
const timeOf = (iso: string | null) => iso ? new Date(iso).getTime() : 0;

function MatchList({ client }: { client: FurrixClient }) {
  const [matches, setMatches] = useState<Source<MyMatch>>({ status: 'loading', data: [] });
  const [garde, setGarde] = useState<Source<SittingThread>>({ status: 'loading', data: [] });
  const [services, setServices] = useState<Source<ProThread>>({ status: 'loading', data: [] });
  const [attempt, setAttempt] = useState(0), [refreshing, setRefreshing] = useState(false);
  const [{ filter, query }, setInbox] = useInbox();
  useEffect(() => {
    let current = true, running = false;
    const load = async () => {
      if (running) return; running = true; if (current) setRefreshing(true);
      const [m, g, s] = await Promise.allSettled([listMyMatches(client), listSittingThreads(client), listProfessionalThreads(client)]);
      if (current) { setMatches((old) => settle(m, old)); setGarde((old) => settle(g, old)); setServices((old) => settle(s, old)); setRefreshing(false); }
      running = false;
    };
    void load();
    return poll(load, 15_000, () => { current = false; });
  }, [client, attempt]);

  const words = normalize(query).trim().split(/\s+/).filter(Boolean);
  const find = (...v: Array<string | null | undefined>) => { const text = normalize(v.filter(Boolean).join(' ')); return words.every((w) => text.includes(w)); };
  const sources: Record<Kind, Source<unknown>> = { rencontres: matches, garde, services };
  const rows: Array<{ kind: Kind; at: string | null; node: ReactNode }> = [
    ...matches.data.filter((m) => find(m.name, m.owner_name, m.my_pet_name))
      .map((m) => ({ kind: 'rencontres' as const, at: m.last_at, node: <MatchRow key={'r:' + m.match_id} client={client} match={m} /> })),
    ...garde.data.filter((t) => find(t.other_name))
      .map((t) => ({ kind: 'garde' as const, at: t.last_at, node: <SittingInboxRow key={`g:${t.owner_id}:${t.sitter_id}`} thread={t} /> })),
    ...services.data.filter((t) => find(t.other_name, t.service_name))
      .map((t) => ({ kind: 'services' as const, at: t.last_at, node: <ServiceInboxRow key={'s:' + t.appointment_id} thread={t} /> })),
  ];
  // Dernier échange réel uniquement ; les conversations sans message restent après les autres.
  const visible = (filter === 'toutes' ? rows : rows.filter((r) => r.kind === filter)).sort((a, b) => timeOf(b.at) - timeOf(a.at));
  const shown: Kind[] = filter === 'toutes' ? KINDS : [filter];
  const failed = shown.filter((k) => sources[k].status === 'error');
  const loading = shown.some((k) => sources[k].status === 'loading');
  const total = shown.reduce((n, k) => n + sources[k].data.length, 0), all = KINDS.reduce((n, k) => n + sources[k].data.length, 0);
  const capped = shown.filter((k) => sources[k].data.length >= 100);
  const retry = <Button variant="out" size="sm" icon="retry" loading={refreshing} onClick={() => setAttempt((a) => a + 1)}>Actualiser</Button>;
  const failedText = failed.map((k) => kindLabel[k].toLocaleLowerCase('fr-FR')).join(', ').replace(/, ([^,]*)$/, ' et $1');
  const empty = filter === 'toutes'
    ? <EmptyState icon="message" title="Pas encore de conversation" action={<Button as="a" href="#/rencontres" variant="out" size="sm">Découvrir des compagnons</Button>}>Un j’aime de chaque côté, un premier contact avec un gardien ou un message sur une demande de service, et la conversation s’ouvre ici.</EmptyState>
    : <EmptyState icon="message" title={emptyOf[filter].title} action={<Button as="a" href={emptyOf[filter].href} variant="out" size="sm">{emptyOf[filter].action}</Button>}>{emptyOf[filter].text}</EmptyState>;

  return <><PageHeader title="Messages" subtitle="Tes conversations de rencontres, de garde et de services, au même endroit." />
    <Stack gap={3}>
      <ChipGroup aria-label="Catégorie de conversations" className="am-inbox-filters" options={filterOptions} value={filter} onChange={(value) => setInbox({ filter: value })} />
      {all > 0 && <Field label="Rechercher une conversation"><Input type="search" value={query} maxLength={100} placeholder="Nom, animal ou prestation" onChange={(e) => setInbox({ query: e.target.value })} /></Field>}
      {failed.length > 0 && <Alert tone="err" title={total ? 'Actualisation indisponible' : failed.length === shown.length ? 'Tes conversations n’ont pas pu être chargées.' : 'Une partie de tes conversations n’a pas pu être chargée.'} actions={retry}>
        {`Les conversations de ${failedText} n’ont pas pu être actualisées. `}{shown.length > failed.length ? 'Les autres catégories restent à jour. ' : ''}Les derniers échanges restent affichés en cas de panne réseau.
      </Alert>}
      {loading && !visible.length ? <Loading label="Chargement de tes conversations…" /> : <>
        {total > 0 && <div className="app-message-tools"><Note>{visible.length} conversation{visible.length > 1 ? 's' : ''}{loading ? ' · chargement en cours…' : ''}</Note>{!failed.length && retry}</div>}
        {capped.length > 0 && <Note>La recherche porte sur tes 100 conversations les plus récentes{filter === 'toutes' ? ` de ${capped.map((k) => kindLabel[k].toLocaleLowerCase('fr-FR')).join(', ')}` : ''}.</Note>}
        {visible.length > 0 ? <ResultList>{visible.map((r) => r.node)}</ResultList>
          : total > 0 ? <EmptyState icon="search" title="Aucune conversation trouvée" action={<Button variant="quiet" onClick={() => setInbox({ query: '' })}>Effacer la recherche</Button>}>{searchHint[filter]}</EmptyState>
          : failed.length ? null : empty}
      </>}
    </Stack>
  </>;
}

/* ───────── Un match ───────── */

function SideCard({ client, match, proposal, children }: { client: FurrixClient; match: MyMatch; proposal?: Pick<MeetingProposal, 'activity' | 'place'> & { slot?: string } | null; children?: ReactNode }) {
  const url = usePetPhotoUrl(client, match.photo);
  return <Card calm><Stack gap={3}>
    <Who photo={url ? { src: url, alt: '' } : undefined} initials={url ? undefined : match.name.charAt(0).toUpperCase()} name={match.name}
      subtitle={[describe(match), `propriétaire : ${ownerOf(match)}`, `match avec ${match.my_pet_name}`].filter(Boolean).join(' · ')} />
    {proposal ? <><Separator />
      <p className="am-ln"><Icon name="walk" size={20} /><b>{activityLabel[proposal.activity]}</b></p>
      {proposal.slot ? <p className="am-ln"><Icon name="calendar" size={20} /><b className="fx-num">{longSlot(proposal.slot)}</b></p> : null}
      {proposal.place.trim() ? <p className="am-ln"><Icon name="pin" size={20} /><span>{proposal.place}</span></p> : null}
    </> : null}
    {children}
  </Stack></Card>;
}

function StepsCard({ reached, stopped }: { reached: number; stopped?: boolean }) {
  return <Card calm><Stack gap={3}><Text variant="kicker">Où en est la rencontre</Text><Steps label="Étapes" steps={steps(reached, stopped)} /></Stack></Card>;
}

function ProposalForm({ client, match, ownerId, onSent }: { client: FurrixClient; match: MyMatch; ownerId: string; onSent: (p: MeetingProposal) => void }) {
  const owner = ownerOf(match);
  // Propre au compte connecté : l'autre membre du même match ne retrouve jamais ce brouillon dans cet onglet.
  const storage = `furrix:proposal-draft:${ownerId}:${match.match_id}`;
  // Brouillon gardé sur cet appareil jusqu'à l'envoi confirmé.
  const [draft, setDraft] = useState<ProposalDraft & { request: string }>(() => {
    try { const saved = sessionStorage.getItem(storage); if (saved) return JSON.parse(saved); } catch { /* sans stockage local */ }
    return { activity: 'balade', place: '', slots: [nextSlotInput()], message: '', request: crypto.randomUUID() };
  });
  const [errors, setErrors] = useState<{ place?: string; slots?: string }>({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => { try { sessionStorage.setItem(storage, JSON.stringify(draft)); } catch { /* sans stockage local */ } }, [draft, storage]);
  const set = (next: Partial<ProposalDraft>) => setDraft((d) => ({ ...d, ...next }));
  const send = async () => {
    const problems: typeof errors = {};
    if (draft.place.trim().length < 3) problems.place = 'Indique le lieu du rendez-vous.';
    const dates = draft.slots.filter(Boolean).map((s) => new Date(s));
    if (!dates.length || dates.some((d) => Number.isNaN(d.getTime()) || d.getTime() <= Date.now())) problems.slots = 'Choisis un ou plusieurs créneaux à venir.';
    else if (new Set(dates.map((d) => d.getTime())).size !== dates.length) problems.slots = 'Deux créneaux sont identiques.';
    setErrors(problems);
    if (Object.keys(problems).length) return;
    setBusy(true); setFailed(false);
    try {
      const saved = await createProposal(client, match.match_id, { ...draft, slots: dates.map((d) => d.toISOString()) }, draft.request);
      try { sessionStorage.removeItem(storage); } catch { /* sans stockage local */ }
      onSent(saved);
    } catch { setFailed(true); } finally { setBusy(false); }
  };
  const first = draft.slots.find((s) => s && !Number.isNaN(new Date(s).getTime()));
  return <section aria-label="Proposition">
    <PageHeader back={{ label: `Conversation avec ${owner}`, onClick: () => go(match.match_id) }} title={`Proposer une rencontre à ${owner} et ${match.name}`}
      status={failed ? <StatusBadge status="alert">Non envoyée</StatusBadge> : <StatusBadge status="draft">Brouillon</StatusBadge>}
      subtitle={`Après votre match du ${day(match.matched_at)} avec ${match.name}.`} />
    <DetailLayout aside={<SideCard client={client} match={match} proposal={{ activity: draft.activity, place: draft.place, slot: first ? new Date(first).toISOString() : undefined }} />}
      actions={<ActionBar><Button icon={failed ? 'retry' : 'send'} loading={busy} onClick={() => { void send(); }}>{failed ? 'Réessayer l’envoi' : 'Envoyer la proposition'}</Button></ActionBar>}>
      {failed ? <Alert tone="err" title="La proposition n’est pas partie">Connexion interrompue ou proposition déjà en cours. Ton texte et tes créneaux sont conservés sur cet appareil ; {owner} n’a rien reçu.</Alert>
        : <Note icon="heart">{match.my_pet_name} et {match.name} ont matché le {day(match.matched_at)} : tu peux proposer une activité, un lieu et un créneau.</Note>}
      <Stack gap={5}>
        <Stack gap={2}><Text variant="label" as="p">Type de rencontre</Text>
          <OptionGroup aria-label="Type de rencontre" value={draft.activity} onChange={(activity) => set({ activity })} options={[{ value: 'balade', label: 'Balade' }, { value: 'jeu', label: 'Jeu au parc' }]} /></Stack>
        <Field label="Lieu" hint="Pour une première rencontre, un lieu public est conseillé." error={errors.place}>
          <Input value={draft.place} maxLength={120} placeholder="Ex. Parc de la Citadelle, entrée Champ de Mars" onChange={(e) => set({ place: e.target.value })} />
        </Field>
        <Stack gap={2}>
          <Text variant="label" as="p">Créneaux proposés</Text>
          {draft.slots.map((slot, i) => <div className="am-slot" key={i}>
            <SlotField label={`Créneau ${i + 1}`} value={slot} onChange={(next) => set({ slots: draft.slots.map((s, j) => j === i ? next : s) })} />
            {draft.slots.length > 1 ? <Button variant="quiet" size="sm" onClick={() => set({ slots: draft.slots.filter((_, j) => j !== i) })}>Retirer</Button> : null}
          </div>)}
          {draft.slots.length < 3 ? <Button variant="out" size="sm" icon="calendar" className="am-addslot" onClick={() => set({ slots: [...draft.slots, ''] })}>Ajouter un créneau</Button> : null}
          {errors.slots ? <p className="fx-field__error" role="alert"><Icon name="warning" size={16} />{errors.slots}</p> : <p className="fx-hint">Jusqu’à 3 créneaux : {owner} en choisira un.</p>}
        </Stack>
        <Field label={`Message à ${owner}`} optional>
          <Textarea value={draft.message} maxLength={500} rows={4} placeholder={`Présente ${match.my_pet_name} en quelques mots…`} onChange={(e) => set({ message: e.target.value })} />
        </Field>
      </Stack>
    </DetailLayout>
  </section>;
}

function ProposalView({ client, match, proposal, ownerId, onChange }: { client: FurrixClient; match: MyMatch; proposal: MeetingProposal; ownerId: string; onChange: (p: MeetingProposal) => void }) {
  const owner = ownerOf(match);
  const mine = proposal.proposer_id === ownerId;
  const [slot, setSlot] = useState<string | null>(proposal.slots[0] ?? null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const run = async (action: 'withdraw' | 'decline' | 'accept') => {
    setBusy(action); setError('');
    try { onChange(await updateProposal(client, proposal.id, action, action === 'accept' ? slot ?? undefined : undefined)); }
    catch { setError('L’action n’a pas été confirmée. Réessaie.'); } finally { setBusy(null); }
  };
  const summary = { activity: proposal.activity, place: proposal.place, slot: proposal.chosen_slot ?? proposal.slots[0] };
  const toChat = <Button as="a" href={messagesHref(match.match_id)} variant="out" icon="message">Écrire à {owner}</Button>;
  const discover = <Button as="a" href="#/rencontres" variant="quiet">Découvrir d’autres compagnons</Button>;
  const back = { label: `Conversation avec ${owner}`, onClick: () => go(match.match_id) };
  let head: { title: string; status?: ReactNode; subtitle?: string }, body: ReactNode, actions: ReactNode;

  if (proposal.status === 'pending' && mine) {
    head = { title: 'Proposition envoyée', status: <StatusBadge status="wait">En attente de {owner}</StatusBadge> };
    body = <><StepsCard reached={2} /><Card><Stack><Text variant="h2">{owner} a reçu ta proposition</Text><Text variant="body">{owner} peut la lire et y répondre gratuitement. Sa réponse s’affichera ici et dans la conversation.</Text></Stack></Card></>;
    actions = <ActionBar><Button variant="danger" loading={busy === 'withdraw'} onClick={() => { void run('withdraw'); }}>Retirer ma proposition</Button></ActionBar>;
  } else if (proposal.status === 'pending') {
    head = { title: 'Proposition de rencontre', status: <StatusBadge status="todo">À toi de répondre</StatusBadge>, subtitle: `${match.my_pet_name} et ${match.name} ont matché le ${day(match.matched_at)}` };
    body = <>
      <Card><Stack gap={4}><Who initials={match.name.charAt(0).toUpperCase()} name={`${match.name} et ${owner}`} subtitle={[describe(match), `match avec ${match.my_pet_name} le ${day(match.matched_at)}`].filter(Boolean).join(' · ')} />
        {proposal.message ? <><Separator /><Text variant="body">«&nbsp;{proposal.message}&nbsp;»</Text></> : null}</Stack></Card>
      <Card calm><Stack gap={3}><Text variant="kicker">Créneaux proposés par {owner}</Text>
        <SlotGrid aria-label="Créneau choisi" value={slot} onChange={setSlot} options={proposal.slots.map((s) => ({ value: s, label: shortSlot(s), disabled: new Date(s).getTime() <= Date.now() }))} /></Stack></Card>
      <Note>Répondre est gratuit. Tu peux décliner sans donner de raison.</Note>
    </>;
    actions = <ActionBar>
      <Button icon="check" disabled={!slot} loading={busy === 'accept'} onClick={() => { void run('accept'); }}>{slot ? `Accepter ${shortSlot(slot).replace(' · ', ' à ')}` : 'Choisis un créneau'}</Button>
      {toChat}
      <Button variant="danger" loading={busy === 'decline'} onClick={() => { void run('decline'); }}>Décliner</Button>
    </ActionBar>;
  } else if (proposal.status === 'withdrawn') {
    head = { title: 'Proposition retirée', status: <StatusBadge status="stop">Retirée</StatusBadge> };
    body = <><StepsCard reached={2} stopped /><Alert tone="info" title="Proposition retirée">{mine ? `${owner} ne la voit plus dans ses demandes.` : `${owner} a retiré sa proposition.`}</Alert></>;
    actions = <ActionBar><Button as="a" href={messagesHref(match.match_id)} variant="out">Revenir à la conversation</Button>{discover}</ActionBar>;
  } else if (proposal.status === 'declined') {
    head = { title: mine ? `${owner} a décliné` : 'Proposition déclinée', status: <StatusBadge status="stop">Déclinée</StatusBadge> };
    body = <><StepsCard reached={2} stopped /><Card><Stack><Text variant="h2">Ce ne sera pas pour cette fois</Text>
      <Text variant="body">{mine ? `${owner} a décliné ta proposition. Aucune raison n’est demandée.` : `Tu as décliné la proposition de ${owner}.`} Votre match et votre conversation restent ouverts : vous pouvez proposer un autre moment.</Text></Stack></Card></>;
    actions = <ActionBar><Button as="a" href={messagesHref(match.match_id)}>Revenir à la conversation</Button>{discover}</ActionBar>;
  } else if (proposal.status === 'accepted') {
    head = { title: 'Rencontre confirmée', status: <StatusBadge status="ok">Confirmée</StatusBadge> };
    body = <>
      <Alert tone="ok" title={`Rendez-vous ${longSlot(proposal.chosen_slot!).toLowerCase()}`}>{mine ? `${owner} a accepté.` : 'Tu as accepté.'} {match.my_pet_name} et {match.name} se retrouvent : {proposal.place}.</Alert>
      <StepsCard reached={3} />
      {proposal.chosen_slot && new Date(proposal.chosen_slot).getTime() > Date.now() ? <MeetingCalendar match={match} proposal={proposal} /> : null}
      <Card><Stack gap={3}><Text variant="h2">Pour une première rencontre</Text>
        <CheckList items={['Restez dans un lieu public et gardez les chiens en laisse le temps qu’ils fassent connaissance.', `Un empêchement ? Préviens ${owner} depuis la conversation.`]} /></Stack></Card>
    </>;
    actions = <ActionBar>{toChat}<Button as="a" href={messagesHref(match.match_id, 'annuler')} variant="danger">Annuler la rencontre</Button></ActionBar>;
  } else {
    const byMe = proposal.cancelled_by === ownerId;
    head = { title: 'Rencontre annulée', status: <StatusBadge status="stop">{byMe ? 'Annulée par toi' : `Annulée par ${owner}`}</StatusBadge> };
    body = <><StepsCard reached={3} stopped /><Alert tone="info" title="Rencontre annulée">{byMe ? `Nous avons prévenu ${owner}.` : `${owner} a annulé la rencontre${proposal.cancel_note ? ` : « ${proposal.cancel_note} »` : '.'}`}</Alert></>;
    actions = <ActionBar><Button as="a" href={messagesHref(match.match_id)} variant="out">Revenir à la conversation</Button>{discover}</ActionBar>;
  }
  return <section aria-label={head.title}>
    <PageHeader back={back} title={head.title} status={head.status} subtitle={head.subtitle} />
    <DetailLayout aside={<SideCard client={client} match={match} proposal={summary} />} actions={actions}>
      {error ? <Alert tone="err" title={error} /> : null}
      {body}
    </DetailLayout>
  </section>;
}

/**
 * Rencontre réellement acceptée et à venir : ajout à l'agenda personnel.
 * Seuls l'horaire choisi, le lieu convenu et les prénoms des animaux partent dans le fichier ;
 * jamais la conversation, le message de la proposition ni un nom ou une coordonnée de propriétaire.
 * La durée n'a jamais été convenue : aucune heure de fin n'est inventée.
 */
function MeetingCalendar({ match, proposal }: { match: MyMatch; proposal: MeetingProposal }) {
  const when = longSlot(proposal.chosen_slot!).toLowerCase();
  return <div className="app-tools">
    <CalendarButton filename="furrix-rencontre"
      event={{
        uid: 'rencontre-' + proposal.id,
        title: `Rencontre : ${match.my_pet_name} et ${match.name}`,
        starts: proposal.chosen_slot!,
        ends: null,
        location: proposal.place.trim() || null,
        description: 'Rencontre confirmée dans Furrix. Un changement ou une annulation se fait dans Furrix, pas dans ce fichier.',
        url: furrixLink(messagesHref(match.match_id, 'rencontre')),
      }}
      note="La durée de la rencontre n’a pas été convenue : l’événement est ajouté à l’heure de début, sans heure de fin. Ajuste-la dans ton agenda si besoin."
      unavailable={`L’ajout à l’agenda n’est pas disponible sur cet appareil. Note la rencontre : ${when}, ${proposal.place.trim()}.`} />
  </div>;
}

function CancelView({ client, match, proposal, onChange }: { client: FurrixClient; match: MyMatch; proposal: MeetingProposal; onChange: (p: MeetingProposal) => void }) {
  const owner = ownerOf(match);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const confirm = async () => {
    setBusy(true); setError('');
    try { onChange(await updateProposal(client, proposal.id, 'cancel', undefined, note)); go(match.match_id, 'rencontre'); }
    catch { setError('L’annulation n’a pas été confirmée. Réessaie.'); } finally { setBusy(false); }
  };
  return <section aria-label="Annuler : confirmation">
    <PageHeader back={{ label: 'Rencontre', onClick: () => go(match.match_id, 'rencontre') }} title="Annuler la rencontre ?" status={<StatusBadge status="ok">Confirmée</StatusBadge>} />
    <DetailLayout aside={<SideCard client={client} match={match} proposal={{ activity: proposal.activity, place: proposal.place, slot: proposal.chosen_slot ?? undefined }} />}
      actions={<ActionBar><Button as="a" href={messagesHref(match.match_id, 'rencontre')} variant="out">Garder la rencontre</Button><Button variant="danger" loading={busy} onClick={() => { void confirm(); }}>Confirmer l’annulation</Button></ActionBar>}>
      {error ? <Alert tone="err" title={error} /> : null}
      <Card><Stack gap={4}><Text variant="h2">Nous préviendrons {owner}</Text>
        <Text variant="body">La rencontre du {longSlot(proposal.chosen_slot!).toLowerCase()} sera annulée. Tu pourras en proposer une autre plus tard.</Text>
        <Field label={`Un mot pour ${owner}`} optional><Textarea value={note} maxLength={300} rows={3} placeholder="Désolé, un imprévu…" onChange={(e) => setNote(e.target.value)} /></Field>
      </Stack></Card>
    </DetailLayout>
  </section>;
}

/** Confirmation distincte du blocage : seul ce match est fermé. */
function EndMatchView({ client, match, onEnded }: { client: FurrixClient; match: MyMatch; onEnded: () => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const running = useRef(false), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const confirm = async () => {
    if (running.current) return;
    running.current = true; setBusy(true); setError('');
    try { await endMatch(client, match.match_id); if (alive.current) onEnded(); }
    catch { if (alive.current) setError('La fin du match n’a pas été confirmée. Réessaie.'); }
    finally { running.current = false; if (alive.current) setBusy(false); }
  };
  return <section aria-label="Mettre fin au match">
    <PageHeader title="Mettre fin au match" back={{ label: 'Conversation', onClick: () => go(match.match_id) }} />
    <DetailLayout aside={<SideCard client={client} match={match} />}
      actions={<ActionBar><Button as="a" href={messagesHref(match.match_id)} variant="out">Garder le match</Button><Button variant="danger" loading={busy} onClick={() => { void confirm(); }}>Confirmer la fin du match</Button></ActionBar>}>
      <Alert tone="info" title="Cette action est définitive">La conversation entre {match.my_pet_name} et {match.name} sera retirée pour vous deux. Les propositions et la rencontre prévue seront annulées. Vous ne pourrez plus échanger pour ce match.</Alert>
      <Note>Les autres matchs restent ouverts. Pour empêcher tout échange avec ce propriétaire, utilise « Signaler ou bloquer ».</Note>
      {error && <Alert tone="err" title={error} />}
    </DetailLayout>
  </section>;
}

function ReportView({ client, match }: { client: FurrixClient; match: MyMatch }) {
  const owner = ownerOf(match);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState<'report' | 'block' | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState<'report' | 'block' | null>(null);
  usePhoneBar(useMemo(() => done ? { title: 'Signalement', back: { label: 'Retour aux messages', onClick: () => go() } } : null, [done]));
  const send = async (report: boolean) => {
    if (report && !reason) { setError('Choisis ce que tu veux signaler.'); return; }
    setBusy(report ? 'report' : 'block'); setError('');
    try { await reportOrBlock(client, match.match_id, report, reason ?? undefined, details); setDone(report ? 'report' : 'block'); }
    catch { setError('Ta demande n’a pas été confirmée. Réessaie.'); } finally { setBusy(null); }
  };
  if (done) return <section aria-label="Signalement envoyé">
    <PageHeader title={done === 'report' ? 'Signalement envoyé' : 'Blocage effectué'} status={done === 'report' ? <StatusBadge status="wait">En cours d’examen</StatusBadge> : undefined} />
    <DetailLayout actions={<ActionBar><Button as="a" href="#/rencontres" variant="out">Retour aux rencontres</Button></ActionBar>}>
      <Alert tone="ok" title={done === 'report' ? 'Merci, c’est transmis' : 'C’est fait'}>{done === 'report' ? `L’équipe Furrix examinera ton signalement. Tu as aussi bloqué ${owner}.` : `Tu ne verras plus le profil de ${owner}, et ${owner} ne pourra plus t’écrire.`}</Alert>
    </DetailLayout>
  </section>;
  return <section aria-label="Signaler ou bloquer">
    <PageHeader back={{ label: 'Conversation', onClick: () => go(match.match_id) }} title="Signaler ou bloquer" />
    <DetailLayout aside={<SideCard client={client} match={match} />}
      actions={<ActionBar><Button variant="ink" icon="send" loading={busy === 'report'} disabled={busy === 'block'} onClick={() => { void send(true); }}>Envoyer le signalement</Button>
        <Button variant="out" icon="block" loading={busy === 'block'} disabled={busy === 'report'} onClick={() => { void send(false); }}>Bloquer sans signaler</Button></ActionBar>}>
      {error ? <Alert tone="err" title={error} /> : null}
      <Card calm><Stack gap={4}>
        <Stack gap={2}><Text variant="label" as="p">Que veux-tu signaler ?</Text><OptionGroup aria-label="Motif" value={reason} onChange={setReason} options={reasons} /></Stack>
        <Field label="Précise" optional><Textarea value={details} maxLength={1000} rows={3} placeholder="Ce qui s’est passé…" onChange={(e) => setDetails(e.target.value)} /></Field>
      </Stack></Card>
      <Card calm><Stack gap={2}><Text variant="h3">Bloquer {owner}</Text><Text variant="body">Tu ne verras plus son profil et {owner} ne pourra plus t’écrire. Le signalement bloque aussi.</Text></Stack></Card>
    </DetailLayout>
  </section>;
}

function Conversation({ client, match, proposal, ownerId }: { client: FurrixClient; match: MyMatch; proposal: MeetingProposal | null; ownerId: string }) {
  const owner = ownerOf(match);
  const [messages, setMessages] = useState<MatchMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText, draftRequest] = useMessageDraft(match.match_id);
  const [sending, setSending] = useState(false);
  const [olderLoading, setOlderLoading] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef<{ text: string; id: string }>();
  const sendInProgress = useRef(false);
  const alive = useRef(true);
  const merge = (old: MatchMessage[], incoming: MatchMessage[]) => [...new Map([...old, ...incoming].map((m) => [m.id, m])).values()].sort((a, b) => a.id - b.id);
  // Dernier message reçu par actualisation (pas par envoi : un message de l'autre, plus ancien, pourrait sinon être sauté).
  const lastId = useRef<number>();
  useEffect(() => {
    alive.current = true; let running = false; lastId.current = undefined;
    const load = async () => {
      if (running) return; running = true;
      try {
        const data = await loadMessages(client, match.match_id, lastId.current);
        if (!alive.current) return;
        if (lastId.current === undefined) setHasOlder(data.length === 50);
        if (data.length) { lastId.current = Math.max(lastId.current ?? 0, ...data.map((m) => m.id)); setMessages((v) => merge(v, data)); }
        setError('');
      }
      catch { if (alive.current) setError('La conversation n’a pas pu être actualisée.'); }
      finally { running = false; if (alive.current) setLoading(false); }
    };
    void load();
    return poll(load, 10_000, () => { alive.current = false; });
  }, [client, match.match_id]);
  const loadOlder = async () => {
    if (olderLoading || !messages[0]) return;
    setOlderLoading(true);
    try {
      const data = await loadOlderMessages(client, match.match_id, messages[0].id);
      if (alive.current) { setMessages(v => merge(v, data)); setHasOlder(data.length === 50); }
    } catch { if (alive.current) setError('Les anciens messages n’ont pas pu être chargés.'); }
    finally { if (alive.current) setOlderLoading(false); }
  };
  const send = async () => {
    const value = text.trim(); if (!value || sendInProgress.current) return;
    sendInProgress.current = true;
    if (pending.current?.text !== value) pending.current = { text: value, id: draftRequest ?? crypto.randomUUID() };
    setSending(true); setError('');
    try { const saved = await sendMessage(client, match.match_id, value, pending.current.id); if (alive.current) { setMessages((v) => merge(v, [saved])); setText(''); pending.current = undefined; } }
    catch { if (alive.current) setError('Envoi non confirmé. Tu peux réessayer avec le même texte sans le dupliquer.'); }
    finally { sendInProgress.current = false; if (alive.current) setSending(false); }
  };
  const open = proposal && (proposal.status === 'pending' || proposal.status === 'accepted');
  const ctxTitle = proposal?.status === 'accepted' ? longSlot(proposal.chosen_slot!) : proposal?.status === 'pending' ? (proposal.proposer_id === ownerId ? 'Proposition envoyée' : 'Proposition reçue') : 'Aucune rencontre prévue';
  const ctxSub = proposal?.status === 'accepted' ? 'Rencontre confirmée' : proposal?.status === 'pending' ? (proposal.proposer_id === ownerId ? `En attente de ${owner}` : 'À toi de répondre') : 'Propose une activité, un lieu et un créneau.';
  const meetingButton = open
    ? <Button as="a" href={messagesHref(match.match_id, 'rencontre')} variant="out" size="sm">{proposal.status === 'accepted' ? 'Voir la rencontre' : 'Voir la proposition'}</Button>
    : <Button as="a" href={messagesHref(match.match_id, 'proposer')} size="sm">Proposer</Button>;
  return <section aria-label="Conversation">
    <PageHeader back={{ label: 'Messages', onClick: () => go() }} title={`Conversation avec ${owner}`}
      status={proposal?.status === 'accepted' ? <StatusBadge status="ok">Rencontre confirmée</StatusBadge> : <StatusBadge status="ok">Match</StatusBadge>} />
    <ChatLayout
      context={<div className="am-ctx"><Icon name={proposal?.status === 'accepted' ? 'walk' : 'calendar'} size={20} />
        <div className="am-ctx__b"><p className="fx-t-h3 fx-num">{ctxTitle}</p><p className="fx-t-body-sm">{ctxSub}</p></div>
        {meetingButton}
        <Button as="a" href={messagesHref(match.match_id, 'signaler')} variant="quiet" size="sm" className="am-ctx__flag" aria-label="Signaler ou bloquer" icon="flag" /></div>}
      side={<SideCard client={client} match={match} proposal={open ? { activity: proposal.activity, place: proposal.place, slot: proposal.chosen_slot ?? proposal.slots[0] } : null}>
        <Separator />
        {open ? <Button as="a" href={messagesHref(match.match_id, 'rencontre')} variant="out" size="sm">{proposal.status === 'accepted' ? 'Voir la rencontre' : 'Voir la proposition'}</Button>
          : <Button as="a" href={messagesHref(match.match_id, 'proposer')} size="sm" icon="calendar">Proposer une rencontre</Button>}
        <Button as="a" href={messagesHref(match.match_id, 'signaler')} variant="quiet" size="sm" icon="flag">Signaler ou bloquer</Button>
      </SideCard>}>
      <Button as="a" href={messagesHref(match.match_id, 'terminer')} variant="quiet" size="sm" icon="xCircle">Mettre fin au match</Button>
      <Note icon="heart">Conversation ouverte gratuitement depuis le match de {match.my_pet_name} et {match.name}, le {day(match.matched_at)}</Note>
      <ChatThread className="am-chat">
        {hasOlder && <Button variant="quiet" disabled={olderLoading} onClick={() => { void loadOlder(); }}>{olderLoading ? 'Chargement…' : 'Charger les anciens messages'}</Button>}
        <SystemMessage><Icon name="heartFill" size={16} />Match de {match.my_pet_name} et {match.name} · {day(match.matched_at)}, {time(match.matched_at)}</SystemMessage>
        {loading ? <SystemMessage>Chargement des messages…</SystemMessage> : !messages.length ? <SystemMessage>Le premier bonjour est à toi.</SystemMessage> : null}
        {messages.map((m) => <MessageBubble key={m.id} from={m.sender_id === ownerId ? 'me' : 'them'} time={time(m.created_at)}>{m.text}</MessageBubble>)}
      </ChatThread>
      {error ? <Alert tone="err" title={error} /> : null}
      {text.trim()&&<Note>Ton brouillon reste disponible pendant ta navigation. Il sera effacé à la déconnexion ou à la fermeture de l’application.</Note>}
      <Composer className="am-composer" value={text} onChange={setText} onSend={() => { void send(); }} sending={sending} placeholder={`Écrire à ${owner}…`} label="Ton message" />
    </ChatLayout>
  </section>;
}

function MatchSpace({ client, ownerId, matchId, view }: { client: FurrixClient; ownerId: string; matchId: string; view: View }) {
  const [match, setMatch] = useState<MyMatch | null>();
  const [ended, setEnded] = useState(false);
  const [proposal, setProposal] = useState<MeetingProposal | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (ended) return;
    let current = true; setError(false);
    const load = () => Promise.all([listMyMatches(client, matchId), latestProposal(client, matchId)]).then(([list, p]) => {
      if (current) { setMatch(list[0] ?? null); setProposal(p); }
    });
    load().catch(() => { if (current) setError(true); });
    // La réponse de l'autre personne s'affiche sans recharger la page.
    return poll(() => load().catch(() => {}), 15_000, () => { current = false; });
  }, [client, matchId, attempt, ended]);

  const owner = match ? ownerOf(match) : '';
  const titles: Record<View, string> = { conversation: owner, proposer: 'Proposer une rencontre', rencontre: 'Rencontre', annuler: 'Annuler', signaler: 'Signaler', terminer: 'Terminer le match' };
  const back = useCallback(() => {
    if (view === 'conversation') go(); else if (view === 'annuler') go(matchId, 'rencontre'); else go(matchId);
  }, [view, matchId]);
  usePhoneBar(useMemo(() => ended ? { title: 'Match terminé', back: { label: 'Retour aux messages', onClick: () => go() } } : match ? { title: titles[view], back: { label: view === 'conversation' ? 'Retour aux messages' : 'Retour', onClick: back } } : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [match?.match_id, owner, view, back, ended]));

  if (ended) return <EmptyState icon="xCircle" title="Match terminé" action={<Button as="a" href="#/messages" variant="out">Retour aux messages</Button>}>La conversation et les propositions de ce match ne sont plus accessibles.</EmptyState>;
  if (error) return <Alert tone="err" title="Ce match n’a pas pu être chargé." actions={<Button variant="out" size="sm" icon="retry" onClick={() => setAttempt((a) => a + 1)}>Réessayer</Button>} />;
  if (match === undefined) return <Loading label="Chargement…" />;
  if (match === null) return <EmptyState icon="message" title="Conversation indisponible" action={<Button as="a" href="#/messages" variant="out" size="sm">Retour aux messages</Button>}>
    Ce match n’existe plus ou n’est plus accessible.
  </EmptyState>;

  const open = proposal && (proposal.status === 'pending' || proposal.status === 'accepted') ? proposal : null;
  if (view === 'terminer') return <EndMatchView client={client} match={match} onEnded={() => setEnded(true)} />;
  if (view === 'signaler') return <ReportView client={client} match={match} />;
  if (view === 'proposer' && !open) return <ProposalForm client={client} match={match} ownerId={ownerId} onSent={(p) => { setProposal(p); go(matchId, 'rencontre'); }} />;
  if (view === 'annuler' && proposal?.status === 'accepted') return <CancelView client={client} match={match} proposal={proposal} onChange={setProposal} />;
  if ((view === 'rencontre' || view === 'proposer' || view === 'annuler') && proposal) return <ProposalView key={proposal.id + proposal.status} client={client} match={match} proposal={proposal} ownerId={ownerId} onChange={setProposal} />;
  return <Conversation client={client} match={match} proposal={proposal} ownerId={ownerId} />;
}

/** Page Messages : matchs, conversation et rencontre (planche 1b « Après le match »). */
export default function MessagesArea({ client, ownerId }: { client: FurrixClient; ownerId: string }) {
  const { match, view } = useMessagesParams();
  useEffect(() => { window.scrollTo({ top: 0 }); }, [match, view]);
  return <FurrixScope className="meet-root am-root"><Page>
    {match ? <MatchSpace key={match} client={client} ownerId={ownerId} matchId={match} view={view} /> : <MatchList client={client} />}
  </Page></FurrixScope>;
}
