import { useEffect, useRef, useState } from 'react';
import {
  ActionBar, Alert, Button, Card, DateField, DetailLayout, EmptyState, Field, Icon, Input, ListHeader, Loading, Note, OptionGroup, PageHeader, ResultList, ResultRow,
  Row, Segmented, Stack, StatusBadge, Text, Textarea,
} from '../design-system';
import type { FurrixClient } from '../services/supabaseClient';
import { approximateLocation, locateTown, LocationError, locationMessage } from '../meetings/location';
import { ErrorSummary, type FieldProblem } from '../validation/ErrorSummary';
import { CityInput } from '../places/CityInput';
import { cityLabel } from '../places/cities';
import { decimalInput, digitsOnly, euroCents } from '../validation/numbers';
import { listMySittings, listSittingThreads, mySitterProfile, PhotoUnconfirmed, removeSitterPhoto, saveSitterOffer, setSitterPhoto } from './service';
import { WebPhotoPicker, type PhotoSend } from '../pets/WebPhotoPicker';
import { usePetPhotoUrl } from '../meetings/usePetPhotoUrl';
import { capacityLabel, dayLong, kindLabel, nameOf, outdoorLabel, phaseOf, SERVICES, serviceLabel, shortPeriod, speciesPlural, statusOf, unitLabel, WEEKDAYS } from './format';
import { chatHref, gardeHref } from './links';
import { PayoutOnboarding } from './PayoutOnboarding';
import { SitterFiche } from './Sitter';
import { SetupSteps } from '../app/home/SetupSteps';
import { useLeaveGuard } from '../app/tools/LeaveGuard';
import { HelpLink } from '../app/tools/HelpLink';
import { ListSearch, matches, useRememberedSearch } from '../app/listSearch';
import type { MySitting, ServicePrice, SitterAbsence, SitterKind, SitterOutdoor, SittingService, SittingThread } from './types';

function SittingRow({ s }: { s: MySitting }) {
  const name = nameOf(s.other_name, s.role === 'owner' ? 'Le gardien' : 'Le propriétaire');
  const badge = statusOf(phaseOf(s), s.role, name, s.cancelled_by === (s.role === 'owner' ? s.owner_id : s.sitter_id));
  return <li><ResultRow as="a" href={gardeHref({ vue: 'suivi', demande: s.id })} initials={(s.role === 'owner' ? name : s.pet_name).charAt(0).toUpperCase()}
    name={s.role === 'owner' ? `${s.pet_name} chez ${name}` : `${s.pet_name} et ${name}`}
    tag={<StatusBadge status={badge.status}>{badge.label}</StatusBadge>}
    meta={`${shortPeriod(s.starts_at, s.ends_at)} · ${serviceLabel[s.service]}`} /></li>;
}

/** Mes gardes : celles que je demande et celles que l'on me confie, puis les conversations sans demande. */
/** Interlocuteur, animal et formule, tels qu'affichés ; jamais le texte des conversations ni un montant. */
export const searchableSitting = (s: MySitting) => [s.other_name, s.pet_name, serviceLabel[s.service]];
const SITTINGS_LIMIT = 100;
export function MySittings({ client, owner }: { client: FurrixClient; owner: string }) {
  const [query, setQuery] = useRememberedSearch(owner, 'gardes');
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'error'; sittings: MySitting[]; threads: SittingThread[] }>({ status: 'loading', sittings: [], threads: [] });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true; setState((s) => ({ ...s, status: 'loading' }));
    void Promise.all([listMySittings(client), listSittingThreads(client)]).then(([sittings, threads]) => { if (current) setState({ status: 'ready', sittings, threads }); })
      .catch(() => { if (current) setState({ status: 'error', sittings: [], threads: [] }); });
    return () => { current = false; };
  }, [client, attempt]);
  const found = state.sittings.filter((s) => matches(query, searchableSitting(s)));
  const asOwner = found.filter((s) => s.role === 'owner');
  const asSitter = found.filter((s) => s.role === 'sitter');
  const allLoose = state.threads.filter((t) => !t.sitting_id);
  const loose = allLoose.filter((t) => matches(query, [t.other_name]));
  const total = state.sittings.length + allLoose.length, shown = found.length + loose.length;
  return <section aria-label="Mes gardes">
    <PageHeader back={{ label: 'Faire garder', onClick: () => { window.location.hash = gardeHref(); } }} title="Mes gardes" subtitle="Tes demandes de garde, et celles que l’on te confie si tu es gardien." showTitleOnPhone />
    <HelpLink topic="suivi">Aide : suivre une demande</HelpLink>
    <Row className="gd-shortcuts"><Button as="a" href={gardeHref({ vue: 'planning' })} variant="quiet" size="sm" icon="calendar">Planning</Button><Button as="a" href={gardeHref({ vue: 'profil' })} variant="quiet" size="sm" icon="homeDoor">Mon profil de gardien</Button></Row>
    {state.status === 'loading' ? <Loading label="Chargement de tes gardes…" />
      : state.status === 'error' ? <Alert tone="err" title="Tes gardes n’ont pas pu être chargées." actions={<Button variant="out" size="sm" icon="retry" onClick={() => setAttempt((a) => a + 1)}>Réessayer</Button>} />
      : !state.sittings.length && !loose.length ? <EmptyState icon="homeDoor" title="Pas encore de garde" action={<Button as="a" href={gardeHref()} variant="out" size="sm">Trouver un gardien</Button>}>
          Tes demandes et leurs réponses s’afficheront ici.
        </EmptyState>
      : <Stack gap={8}>
          <Stack gap={2}>
            <ListSearch id="gardes-recherche" label="Rechercher dans mes gardes" hint="Prénom de l’interlocuteur, animal ou formule. Les messages ne sont pas parcourus."
              value={query} onChange={setQuery} found={shown} total={total} />
            {state.sittings.length >= SITTINGS_LIMIT ? <Note>Seules les {SITTINGS_LIMIT} gardes les plus récentes sont chargées : la recherche porte sur elles, pas sur tout l’historique.</Note> : null}
          </Stack>
          {!shown ? <EmptyState icon="search" title="Aucune garde ne correspond à ta recherche"
            action={<Button variant="out" size="sm" onClick={() => setQuery('')}>Effacer la recherche</Button>}>Vérifie l’orthographe ou essaie un autre mot.</EmptyState> : null}
          {asSitter.length ? <Stack gap={2}><ListHeader title="On te confie" /><ResultList>{asSitter.map((s) => <SittingRow key={s.id} s={s} />)}</ResultList></Stack> : null}
          {asOwner.length ? <Stack gap={2}><ListHeader title="Tes demandes" /><ResultList>{asOwner.map((s) => <SittingRow key={s.id} s={s} />)}</ResultList></Stack> : null}
          {loose.length ? <Stack gap={2}><ListHeader title="Conversations" /><ResultList>{loose.map((t) => <li key={t.owner_id + t.sitter_id}>
            <ResultRow as="a" href={chatHref(t.owner_id, t.sitter_id)} initials={nameOf(t.other_name).charAt(0).toUpperCase()} name={nameOf(t.other_name, t.role === 'owner' ? 'Le gardien' : 'Le propriétaire')}
              meta={t.last_text ? `« ${t.last_text.length > 80 ? `${t.last_text.slice(0, 80)}…` : t.last_text} »` : 'Pas encore de message'} /></li>)}</ResultList></Stack> : null}
        </Stack>}
  </section>;
}

type Form = { kind: SitterKind; bio: string; city: string; place: { latitude: number; longitude: number; label: string } | null; species: string[];
  maxWeight: string; outdoor: SitterOutdoor; prices: Partial<Record<SittingService, string>>; active: boolean;
  weekdays: number[]; capacity: string; absences: SitterAbsence[] };
/** Aujourd'hui, en date locale AAAA-MM-JJ (comme les champs de date). */
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const addDays = (day: string, n: number) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dayFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
/** « sam. 20 déc. 2026 → dim. 28 déc. 2026 » ; un seul jour : « sam. 20 déc. 2026 ». */
const absenceLabel = (a: SitterAbsence) => { const from = dayFmt.format(new Date(`${a.starts_on}T12:00:00`)); return a.starts_on === a.ends_on ? from : `${from} → ${dayFmt.format(new Date(`${a.ends_on}T12:00:00`))}`; };
const MAX_ABSENCES = 30;

type SitterErrors = { bio?: string; place?: string; species?: string; prices?: string; weight?: string; availability?: string };
/** Erreurs du profil gardien, dans l'ordre du formulaire, chacune reliée au champ à corriger. */
function summaryOf(errors: SitterErrors, form: Form): FieldProblem[] {
  const firstPrice = SERVICES.find((x) => form.prices[x] !== undefined);
  return [
    errors.bio && { id: 'gd-bio', label: 'Présentation', message: errors.bio },
    errors.place && { id: 'gd-city', label: 'Ville', message: errors.place },
    errors.species && { id: 'gd-species', label: 'Animaux accueillis', message: errors.species },
    errors.weight && { id: 'gd-weight', label: 'Poids maximum', message: errors.weight },
    errors.prices && { id: firstPrice ? `gd-price-${firstPrice}` : 'gd-services', label: 'Formules et tarifs', message: errors.prices },
    errors.availability && { id: form.weekdays.length ? 'gd-capacity' : 'gd-weekdays', label: 'Disponibilités', message: errors.availability },
  ].filter((p): p is FieldProblem => !!p);
}

/** Jours proposés, capacité et absences : ce qui fait apparaître (ou non) le gardien pour des dates. */
function AvailabilityFields({ form, set, error }: { form: Form; set: (next: Partial<Form>) => void; error?: string }) {
  const [draft, setDraft] = useState({ from: '', to: '' });
  const [problem, setProblem] = useState('');
  const add = () => {
    const from = draft.from, to = draft.to || draft.from;
    if (!from) { setProblem('Choisis le premier jour de ton absence.'); return; }
    if (to < from) { setProblem('La fin de l’absence doit venir après son début.'); return; }
    if (to < today()) { setProblem('Cette période est déjà passée.'); return; }
    if (to > addDays(from, 366)) { setProblem('Une absence dure un an au plus.'); return; }
    if (form.absences.length >= MAX_ABSENCES) { setProblem(`${MAX_ABSENCES} périodes au plus : retire une période passée ou inutile.`); return; }
    setProblem(''); setDraft({ from: '', to: '' });
    set({ absences: [...form.absences, { starts_on: from, ends_on: to }].sort((a, b) => a.starts_on.localeCompare(b.starts_on)) });
  };
  return <Stack gap={4}>
    <Text variant="h2">Disponibilités</Text>
    <Stack gap={2}><Text variant="label" as="p">Jours proposés</Text>
      <div id="gd-weekdays"><OptionGroup multiple aria-label="Jours proposés" value={form.weekdays.map(String)} onChange={(list) => set({ weekdays: (list as string[]).map(Number).sort((a, b) => a - b) })}
        options={WEEKDAYS.map((d) => ({ value: String(d), label: dayLong[d - 1]!.charAt(0).toUpperCase() + dayLong[d - 1]!.slice(1) }))} /></div>
      <Text variant="body-sm">Une demande doit tomber entièrement sur ces jours : pour une garde de plusieurs nuits, coche tous les jours où l’animal sera chez toi.</Text>
    </Stack>
    <Field label="Capacité d’accueil" hint={`Nombre de gardes acceptées que tu peux assurer en même temps. ${capacityLabel(Number(form.capacity) || 1)}.`} error={error}>
      <Input id="gd-capacity" value={form.capacity} inputMode="numeric" maxLength={2} className="fx-num" placeholder="1" onChange={(e) => set({ capacity: digitsOnly(e.target.value, 2) })} />
    </Field>
    <Stack gap={2}><Text variant="label" as="p">Périodes indisponibles</Text>
      <Text variant="body-sm">Vacances, déplacements : tu n’apparais pas dans la recherche sur ces dates. Tu es la seule personne à les voir.</Text>
      {form.absences.length ? <ul className="gd-absences">{form.absences.map((a, i) => <li key={`${a.starts_on}-${a.ends_on}-${i}`}>
        <span className="fx-num">{absenceLabel(a)}</span>
        <Button variant="quiet" size="sm" icon="close" aria-label={`Retirer la période ${absenceLabel(a)}`} onClick={() => set({ absences: form.absences.filter((_, j) => j !== i) })}>Retirer</Button>
      </li>)}</ul> : <Text variant="body-sm">Aucune période pour l’instant.</Text>}
      <div className="gd-absence-add">
        <Field label="Du"><DateField mode="date" label="Du" value={draft.from} min={today()} onChange={(from) => { setProblem(''); setDraft((d) => ({ from, to: d.to && d.to < from ? '' : d.to })); }} /></Field>
        <Field label="Au" optional><DateField mode="date" label="Au" clearable value={draft.to} min={draft.from || today()} onChange={(to) => { setProblem(''); setDraft((d) => ({ ...d, to })); }} /></Field>
        <Button variant="out" size="sm" icon="calendar" onClick={add}>Ajouter la période</Button>
      </div>
      {problem ? <p className="fx-field__error" role="alert"><Icon name="warning" size={16} />{problem}</p> : null}
    </Stack>
  </Stack>;
}
const cents = (v: string) => euroCents(v) ?? Number.NaN;

/** Parties du profil modifiées depuis la dernière version enregistrée (celle que voient les propriétaires). */
export function changedParts(now: Form, saved: Form | null): string[] {
  if (!saved) return [];
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const parts: [string, boolean][] = [
    ['statut', now.kind !== saved.kind],
    ['présentation', now.bio.trim() !== saved.bio.trim()],
    ['commune', now.city.trim() !== saved.city.trim() || !same(now.place, saved.place)],
    ['animaux accueillis', !same([...now.species].sort(), [...saved.species].sort()) || now.maxWeight !== saved.maxWeight],
    ['extérieur', now.outdoor !== saved.outdoor],
    ['formules et tarifs', !same(now.prices, saved.prices)],
    ['disponibilités', !same(now.weekdays, saved.weekdays) || now.capacity !== saved.capacity || !same(now.absences, saved.absences)],
    ['visibilité', now.active !== saved.active],
  ];
  return parts.filter(([, changed]) => changed).map(([label]) => label);
}
const euros = (c: number) => (c / 100).toFixed(c % 100 ? 2 : 0).replace('.', ',');

/** Proposer des gardes : présentation, zone, animaux accueillis, formules et tarifs. Informations déclarées, non vérifiées. */
export function SitterProfileForm({ client, userId }: { client: FurrixClient; userId: string }) {
  const [form, setForm] = useState<Form | null>(null);
  const [exists, setExists] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [errors, setErrors] = useState<{ bio?: string; place?: string; species?: string; prices?: string; weight?: string; availability?: string }>({});
  const [busy, setBusy] = useState(false);
  /** Envois refusés : à chacun, le focus va au premier champ en erreur (téléphone : le bouton est loin des champs). */
  const [tries, setTries] = useState(0);
  const [result, setResult] = useState<'saved' | 'failed' | null>(null);
  /** Modifications non enregistrées : sur le web, l'inscription Stripe quitterait la page. */
  const [unsaved, setUnsaved] = useState(false);
  const [locating, setLocating] = useState<'town' | 'device' | null>(null);
  const locationVersion=useRef(0);
  useEffect(()=>()=>{locationVersion.current++;},[]);
  const [locError, setLocError] = useState('');
  /** Remplacement de photo ni confirmé ni écarté : proposer de relire la photo réellement enregistrée. */
  const [photoUnsure, setPhotoUnsure] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoMessage, setPhotoMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [removing, setRemoving] = useState(false);
  /** Dernière version enregistrée (ce que voient les propriétaires) et aperçu de la saisie en cours. */
  const [published, setPublished] = useState<Form | null>(null);
  const [preview, setPreview] = useState(false);
  const previewButton = useRef<HTMLButtonElement>(null);
  const photoUrl = usePetPhotoUrl(client, photo);
  useLeaveGuard(unsaved);
  useEffect(() => {
    let current = true; setLoadError(false);
    void mySitterProfile(client, userId).then((data) => {
      if (!current) return;
      setExists(!!data);
      setPhoto(data?.profile.photo ?? null);
      const loaded: Form = data ? {
        kind: data.profile.kind, bio: data.profile.bio, city: data.profile.city, species: data.profile.species, outdoor: data.profile.outdoor, active: data.profile.active,
        place: { latitude: data.profile.latitude, longitude: data.profile.longitude, label: data.profile.city }, maxWeight: data.profile.max_weight_kg ? String(data.profile.max_weight_kg) : '',
        prices: Object.fromEntries(data.services.map((s) => [s.service, euros(s.price_cents)])),
        weekdays: data.profile.weekdays?.length ? data.profile.weekdays : [...WEEKDAYS], capacity: String(data.profile.capacity ?? 1),
        absences: data.absences.filter((a) => a.ends_on >= today()),
      } : { kind: 'particulier', bio: '', city: '', place: null, species: ['chien'], maxWeight: '', outdoor: 'sans_jardin', prices: { chez_gardien: '' }, active: true,
        weekdays: [...WEEKDAYS], capacity: '1', absences: [] };
      setForm(loaded); setPublished(data ? loaded : null);
    }).catch(() => { if (current) setLoadError(true); });
    return () => { current = false; };
  }, [client, userId, loadAttempt]);
  if (loadError) return <Alert tone="err" title="Ton profil de gardien n’a pas pu être chargé." actions={<Button variant="out" size="sm" icon="retry" onClick={() => setLoadAttempt((a) => a + 1)}>Réessayer</Button>}>
    Vérifie ta connexion. Rien n’a été modifié.</Alert>;
  if (!form) return <Loading label="Chargement de ton profil de gardien…" />;
  const set = (next: Partial<Form>) => { setForm(current=>current?{...current,...next}:current); setResult(null); setUnsaved(true); };
  const locate = async (how: 'town' | 'device') => {
    const version=++locationVersion.current;setLocating(how); setLocError('');
    try {
      const found = how === 'town' ? await locateTown(form.city,AbortSignal.timeout(15000)) : { ...(await approximateLocation()), label: form.city || 'Ma position' };
      if(version===locationVersion.current)set({ place: { latitude: found.latitude, longitude: found.longitude, label: found.label }, city: form.city || found.label.split(' · ')[0] });
    } catch (e) { if(version===locationVersion.current)setLocError(e instanceof LocationError ? locationMessage[e.reason] : 'La zone n’a pas pu être trouvée. Réessaie.'); }
    finally { if(version===locationVersion.current)setLocating(null); }
  };
  /** Envoi d'une photo choisie et confirmée dans l'aperçu ; dit seulement ce qui est connu du remplacement. */
  const upload = async (file: File): Promise<PhotoSend> => {
    setPhotoBusy(true); setPhotoMessage(null); setPhotoUnsure(false);
    try {
      const saved = await setSitterPhoto(client, userId, file);
      setPhoto(saved.path);
      setPhotoMessage({ ok: true, text: saved.cleanupPending
        ? 'Photo enregistrée : elle s’affiche sur ta fiche. Le nettoyage de l’ancienne photo n’a pas pu être confirmé.'
        : 'Photo enregistrée : elle s’affiche sur ta fiche.' });
      return 'saved';
    } catch (e) {
      if (e instanceof PhotoUnconfirmed) {
        setPhotoUnsure(true);
        setPhotoMessage({ ok: false, text: 'Le remplacement de ta photo n’a pas pu être confirmé : elle a peut-être été remplacée, ou non. Vérifie la photo affichée avant de réessayer.' });
        return 'uncertain';
      }
      const why = e instanceof Error && e.message ? e.message : 'La photo n’a pas été enregistrée.';
      setPhotoMessage({ ok: false, text: `${why} Ta photo actuelle est conservée ; tu peux réessayer avec la même image.` });
      return 'retry';
    } finally { setPhotoBusy(false); }
  };
  /** Relit seulement la photo enregistrée (sans toucher au formulaire en cours). */
  const checkPhoto = async () => {
    setPhotoBusy(true);
    try {
      const data = await mySitterProfile(client, userId);
      setPhoto(data?.profile.photo ?? null); setPhotoUnsure(false);
      setPhotoMessage({ ok: true, text: 'Photo vérifiée : celle affichée ci-dessus est celle de ta fiche.' });
    } catch { setPhotoMessage({ ok: false, text: 'La vérification n’a pas abouti. Réessaie dans un instant.' }); }
    finally { setPhotoBusy(false); }
  };
  const remove = async () => {
    setPhotoBusy(true); setPhotoMessage(null);
    try { const result=await removeSitterPhoto(client, userId); setPhoto(null); setRemoving(false); setPhotoMessage({ ok: true, text: result.cleanupPending ? 'Photo retirée de ta fiche. Le nettoyage du fichier n’a pas pu être confirmé.' : 'Photo retirée : ta fiche affiche l’illustration par défaut.' }); }
    catch { setRemoving(false); setPhotoMessage({ ok: false, text: 'Le retrait de la photo n’a pas pu être confirmé. Actualise ton profil avant de réessayer.' }); }
    finally { setPhotoBusy(false); }
  };
  const save = async () => {
    const problems: typeof errors = {};
    const services: ServicePrice[] = [];
    if (form.bio.trim().length < 20) problems.bio = 'Présente-toi en quelques phrases (20 caractères au moins).';
    if (!form.place || form.city.trim().length < 2) problems.place = 'Indique ta ville, puis trouve-la pour situer ta zone.';
    if (!form.species.length) problems.species = 'Choisis au moins un animal accueilli.';
    for (const s of SERVICES) {
      const v = form.prices[s]; if (v === undefined) continue;
      const c = cents(v);
      if (!Number.isFinite(c) || c < 100 || c > 100000) { problems.prices = 'Chaque tarif va de 1 € à 1 000 €.'; break; }
      services.push({ service: s, price_cents: c });
    }
    if (!services.length && !problems.prices) problems.prices = 'Propose au moins une formule avec son tarif.';
    const weight = form.maxWeight.trim() ? Number(form.maxWeight) : null;
    if (weight !== null && (!Number.isInteger(weight) || weight < 1 || weight > 120)) problems.weight = 'Indique un poids entre 1 et 120 kg, ou laisse vide.';
    const capacity = Number(form.capacity);
    if (!form.weekdays.length) problems.availability = 'Choisis au moins un jour proposé.';
    else if (!Number.isInteger(capacity) || capacity < 1 || capacity > 10) problems.availability = 'Indique une capacité d’accueil entre 1 et 10.';
    setErrors(problems);
    if (Object.keys(problems).length) { setTries((n) => n + 1); return; }
    setBusy(true); setResult(null);
    try {
      await saveSitterOffer(client, { kind: form.kind, bio: form.bio, city: form.city, latitude: form.place!.latitude, longitude: form.place!.longitude,
        species: form.species, max_weight_kg: weight, outdoor: form.outdoor, services, active: form.active },
        { weekdays: form.weekdays, capacity, absences: form.absences.filter((a) => a.ends_on >= today()) });
      setExists(true); setResult('saved'); setUnsaved(false); setPublished(form);
    } catch { setResult('failed'); } finally { setBusy(false); }
  };
  const error = (text?: string) => text ? <p className="fx-field__error" role="alert"><Icon name="warning" size={16} />{text}</p> : null;
  if (preview) {
    const changes = changedParts(form, published);
    const services = SERVICES.flatMap((s) => {
      const v = form.prices[s]; if (v === undefined) return [];
      const c = euroCents(v);
      return c !== null && c >= 100 && c <= 100000 ? [{ service: s, price_cents: c }] : [];
    });
    const back = () => { setPreview(false); requestAnimationFrame(() => previewButton.current?.focus()); };
    return <SitterFiche client={client} onBack={back} service={services[0]?.service ?? 'chez_gardien'}
      sitter={{ sitter_id: userId, name: null, kind: form.kind, city: form.city.trim() || 'Commune à indiquer', bio: form.bio.trim() || 'Présentation à rédiger.',
        distance_km: null, species: form.species, max_weight_kg: form.maxWeight.trim() ? Number(form.maxWeight) : null, outdoor: form.outdoor,
        services, price_cents: null, busy: false, weekdays: form.weekdays, capacity: Number(form.capacity) || 1, photo }}
      preview={{ banner: <Alert tone="info" title="Aperçu non enregistré">
        {!exists ? 'Ton profil n’est pas encore publié : les propriétaires ne le voient pas. '
          : changes.length ? `Modifications en cours, pas encore visibles : ${changes.join(', ')}. Les propriétaires voient ta version enregistrée tant que tu n’as pas enregistré. `
          : 'Aucune modification en cours : c’est la version que voient les propriétaires. '}
        {exists && !form.active ? 'Ton profil est en pause : il n’apparaît pas dans la recherche. ' : ''}
        {SERVICES.some((s) => form.prices[s] !== undefined) && services.length < SERVICES.filter((s) => form.prices[s] !== undefined).length ? 'Un tarif à corriger n’est pas montré. ' : ''}
        Ton prénom s’affichera comme titre. Tes périodes d’absence restent privées : tu n’apparais simplement pas à ces dates.
      </Alert> }} />;
  }
  return <section aria-label="Mon profil de gardien">
    <PageHeader back={{ label: 'Faire garder', onClick: () => { window.location.hash = gardeHref(); } }} title={exists ? 'Mon profil de gardien' : 'Proposer des gardes'}
      status={exists ? <StatusBadge status={form.active ? 'ok' : 'stop'}>{form.active ? 'Visible' : 'En pause'}</StatusBadge> : undefined}
      subtitle="Les propriétaires voient ton prénom, ta ville, une distance arrondie, ton secteur sur la carte (≈ 5 km), ta présentation et tes tarifs. Jamais ton adresse." showTitleOnPhone />
    <DetailLayout
      aside={<Card calm><Stack gap={3}><Text variant="kicker">Bon à savoir</Text>
        <Text variant="body-sm">Tu restes libre d’accepter ou de refuser chaque demande, sans justification.</Text>
        <Text variant="body-sm">Une demande acceptée n’est réservée qu’après le paiement du propriétaire. La commission Furrix et le moment du versement sont encore à définir.</Text>
        <Text variant="body-sm">Tes jours, ta capacité et tes absences décident des dates où tu apparais. Une demande déjà reçue reste à toi d’accepter ou non.</Text>
        <Text variant="body-sm">Assurance et déclaration d’activité : ces conditions seront précisées avant l’ouverture des paiements.</Text>
        <HelpLink topic="garde">Aide : proposer une garde, étape par étape</HelpLink>
      </Stack></Card>}
      actions={<ActionBar><Button icon="check" loading={busy} onClick={() => { void save(); }}>{exists ? 'Enregistrer' : 'Publier mon profil'}</Button>
        <Button ref={previewButton} variant="out" disabled={busy} onClick={() => setPreview(true)}>Voir l’aperçu de ma fiche</Button></ActionBar>}>
      {result === 'saved' ? <Alert tone="ok" title={form.active ? 'Profil enregistré' : 'Profil en pause'}>{form.active ? 'Les propriétaires proches peuvent te trouver dans la recherche.' : 'Tu n’apparais plus dans la recherche. Tes gardes en cours ne changent pas.'}</Alert> : null}
      {result === 'failed' ? <Alert tone="err" title="Ton profil n’a pas été enregistré">Vérifie les informations et réessaie.</Alert> : null}
      <ErrorSummary problems={summaryOf(errors, form)} attempt={tries} />
      {exists ? <Stack gap={2}><Text variant="label" as="p">Visibilité</Text>
        <Segmented aria-label="Visibilité" value={form.active ? 'on' : 'off'} onChange={(v) => set({ active: v === 'on' })} options={[{ value: 'on', label: 'Je reçois des demandes' }, { value: 'off', label: 'En pause' }]} /></Stack> : null}
      {exists ? <div className="gd-payout"><PayoutOnboarding client={client} unsaved={unsaved} /></div>
        : <SetupSteps title="Trois étapes jusqu’à ta publication" steps={[
          { label: 'Te présenter et situer ta zone', text: 'Quelques phrases sur toi, ta ville puis « Trouver » pour placer ton secteur (jamais ton adresse).' },
          { label: 'Animaux, formules et disponibilités', text: 'Les animaux que tu accueilles, au moins une formule avec son tarif, tes jours et ta capacité.' },
          { label: 'Publier mon profil', text: 'Il apparaît aussitôt dans les recherches des propriétaires proches.' },
        ]} after="Ensuite, tu pourras ajouter ta photo et activer tes versements pour être payé." />}
      <Stack gap={5}>
        <Stack gap={2}><Text variant="label" as="p">Photo de ta fiche</Text>
          {exists ? <div className="gd-photoedit">
            {photoUrl ? <img className="gd-photo" src={photoUrl} alt="Ta photo de gardien" /> : <div className="gd-photo gd-photo--empty" role="img" aria-label="Pas encore de photo"><Icon name="paw" size={40} /></div>}
            {/* Même parcours que les photos d'animaux : préparation locale, aperçu, puis confirmer, changer ou annuler. */}
            <WebPhotoPicker hasPhoto={!!photo} busy={photoBusy} onConfirm={upload} labels={{
              input: 'Photo de ta fiche de gardien', change: 'Changer la nouvelle photo de ta fiche', section: 'Nouvelle photo de ta fiche',
              preview: 'Aperçu de ta nouvelle photo de gardien', add: 'Ajouter une photo', replace: 'Changer la photo',
            }} />
            {photo && !removing ? <Button variant="quiet" size="sm" disabled={photoBusy} onClick={() => { setRemoving(true); setPhotoMessage(null); }}>Retirer la photo</Button> : null}
            {photo && removing ? <div className="gd-photoremove" role="group" aria-label="Retirer ta photo ?">
              <p className="fx-t-body-sm" aria-live="polite"><b>Retirer ta photo ?</b> Ta fiche affichera l’illustration par défaut. Tu pourras en ajouter une autre.</p>
              <Row gap={2}>
                <Button variant="danger" size="sm" loading={photoBusy} onClick={() => { void remove(); }}>Oui, retirer</Button>
                <Button variant="out" size="sm" disabled={photoBusy} onClick={() => setRemoving(false)}>Garder la photo</Button>
              </Row>
            </div> : null}
            <Text variant="body-sm">Toi, ton jardin, un animal que tu gardes… JPEG, PNG ou WebP, 5 Mo maximum. Visible seulement des membres connectés.</Text>
            {photoMessage ? <p role="status" className={photoMessage.ok ? 'fx-hint' : 'fx-field__error'}>{photoMessage.text}</p> : null}
            {photoUnsure ? <Button variant="out" size="sm" icon="retry" loading={photoBusy} onClick={() => { void checkPhoto(); }}>Vérifier ma photo</Button> : null}
          </div> : <Text variant="body-sm">Tu pourras ajouter ta photo juste après avoir publié ton profil.</Text>}
        </Stack>
        <Stack gap={2}><Text variant="label" as="p">Tu es</Text>
          <OptionGroup aria-label="Statut" value={form.kind} onChange={(kind) => set({ kind })} options={(['particulier', 'professionnel'] as const).map((k) => ({ value: k, label: kindLabel[k] }))} />
          <Text variant="body-sm">« Professionnel » signifie déclaré comme tel : Furrix ne le vérifie pas encore.</Text></Stack>
        <Field label="Présentation" hint="Ton logement, ton rythme, tes balades : ce qui rassure un propriétaire." error={errors.bio}>
          <Textarea id="gd-bio" value={form.bio} maxLength={1000} rows={5} placeholder="J’habite une maison avec jardin. Je télétravaille, donc je suis là la journée…" onChange={(e) => set({ bio: e.target.value })} />
        </Field>
        <Stack gap={2}>
          <Field label="Ville" hint={form.place ? `Zone enregistrée autour de : ${form.place.label} (environ 1 km).` : 'Seule une zone d’environ 1 km est enregistrée, pour calculer les distances.'}>
            <CityInput id="gd-city" value={form.city} placeholder="Ex. Lambersart" onChange={(v) => {locationVersion.current++;setLocating(null);set({ city: v, place: null });}}
              onPick={(c) => { locationVersion.current++; setLocating(null); setLocError(''); set({ city: c.name, place: { latitude: c.latitude, longitude: c.longitude, label: cityLabel(c) } }); }} />
          </Field>
          <Row className="gd-locate">
            <Button variant="out" size="sm" icon="search" loading={locating === 'town'} disabled={!!locating || form.city.trim().length < 2} onClick={() => { void locate('town'); }}>Trouver la ville</Button>
            <Button variant="quiet" size="sm" icon="pin" loading={locating === 'device'} disabled={!!locating} onClick={() => { void locate('device'); }}>Utiliser ma position</Button>
          </Row>
          {error(locError || errors.place)}
        </Stack>
        <Stack gap={2}><Text variant="label" as="p">Animaux accueillis</Text>
          <div id="gd-species"><OptionGroup multiple aria-label="Animaux accueillis" value={form.species} onChange={(species) => set({ species })}
            options={['chien', 'chat', 'lapin', 'rongeur', 'oiseau', 'reptile'].map((s) => ({ value: s, label: speciesPlural[s] }))} /></div>
          {error(errors.species)}</Stack>
        <Field label="Poids maximum (kg)" optional hint="Pour les chiens, par exemple 15." error={errors.weight}>
          <Input id="gd-weight" value={form.maxWeight} inputMode="numeric" maxLength={3} placeholder="15" onChange={(e) => set({ maxWeight: digitsOnly(e.target.value, 3) })} />
        </Field>
        <Stack gap={2}><Text variant="label" as="p">Extérieur</Text>
          <OptionGroup aria-label="Extérieur" value={form.outdoor} onChange={(outdoor) => set({ outdoor })} options={(['jardin_clos', 'jardin', 'sans_jardin'] as const).map((o) => ({ value: o, label: outdoorLabel[o] }))} /></Stack>
        <Stack gap={3}><Text variant="label" as="p">Formules et tarifs</Text>
          <div id="gd-services"><OptionGroup multiple aria-label="Formules proposées" value={SERVICES.filter((s) => form.prices[s] !== undefined)}
            onChange={(list) => set({ prices: Object.fromEntries((list as SittingService[]).map((s) => [s, form.prices[s] ?? ''])) })} options={SERVICES.map((s) => ({ value: s, label: serviceLabel[s] }))} /></div>
          {SERVICES.filter((s) => form.prices[s] !== undefined).map((s) => <Field key={s} label={`${serviceLabel[s]} : tarif par ${unitLabel[s][0]} (€)`}>
            <Input id={`gd-price-${s}`} value={form.prices[s]} inputMode="decimal" maxLength={7} placeholder="20" className="fx-num" onChange={(e) => set({ prices: { ...form.prices, [s]: decimalInput(e.target.value, { integers: 4 }) } })} />
          </Field>)}
          {error(errors.prices)}
          <Note>La commission Furrix sera retenue sur tes tarifs. Son montant et les frais de paiement seront précisés avant l’activation du paiement.</Note>
        </Stack>
        <AvailabilityFields form={form} set={set} error={errors.availability} />
      </Stack>
    </DetailLayout>
  </section>;
}
