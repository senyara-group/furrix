import { useCallback, useEffect, useRef, useState } from 'react';
import { PostPaymentHistory } from './PostPaymentHistory';
import { Alert, Button, ButtonRow, Card, EmptyState, Facts, FurrixScope, Loading, Log, LogItem, Note, PageHeader, Stack, StatusBadge, Text } from '../design-system';
import type { FurrixClient } from '../services/supabaseClient';
import { PayoutHoldQueue } from './PayoutHoldQueue';
import { PaidCancellationOperator } from './PaidCancellationOperator';
import { paidSandboxUiEnabled } from '../sitting/paidCancellationSandbox';
import { money, serviceLabel, stamp } from '../sitting/format';
import type { SittingService } from '../sitting/types';
import {
  answerText, eventLabel, finalAnswer, forgetResolution, isPaymentOperator, listPaymentReviews, OperatorError, outcomeLabel, paymentLabel,
  pendingResolution, plannedAction, readPaymentDossier, reasonText, rememberResolution, runResolution, sittingLabel,
  PAGE, type PaymentDossier, type PaymentReview, type ResolutionAnswer,
} from './operator';
import { PaymentReportInbox } from './PaymentReportInbox';
import './payments.css';

export const OPERATOR_HREF = '#/compte?vue=paiements';
const dossierHref = (attempt: string) => `${OPERATOR_HREF}&dossier=${attempt}`;
const read = () => new URLSearchParams(window.location.hash.split('?')[1] ?? '');
/** Vue courante de Mon compte : les changements de hash dans la même route ne remontent pas le composant. */
export function useAccountView() {
  const [query, setQuery] = useState(read);
  useEffect(() => { const on = () => setQuery(read()); window.addEventListener('hashchange', on); return () => window.removeEventListener('hashchange', on); }, []);
  return { vue: query.get('vue'), dossier: query.get('dossier') };
}
const seconds = (s: number) => stamp(new Date(s * 1000).toISOString());

/** Les droits vérifiés ne valent que pour le client qui a effectué la lecture. */
function useOperatorPermission(client: FurrixClient) {
  const [permission, setPermission] = useState<{ client: FurrixClient; allowed: boolean } | null>(null);
  useEffect(() => {
    let alive = true;
    setPermission(null);
    void isPaymentOperator(client)
      .then((allowed) => { if (alive) setPermission({ client, allowed }); })
      .catch(() => { if (alive) setPermission({ client, allowed: false }); });
    return () => { alive = false; };
  }, [client]);
  return permission?.client === client ? permission.allowed : null;
}

/** Entrée affichée seulement si la base reconnaît le compte comme opérateur actif. */
export function PaymentOperatorEntry({ client }: { client: FurrixClient }) {
  const allowed = useOperatorPermission(client);
  if (!allowed) return null;
  return <Card><Stack gap={3}><h2>Suivi des paiements</h2><p>Espace réservé à l’équipe : paiements bloqués ou à vérifier.</p><Button as="a" variant="out" href={OPERATOR_HREF}>Ouvrir le suivi des paiements</Button></Stack></Card>;
}

export function PaymentOperations({ client, dossier }: { client: FurrixClient; dossier: string | null }) {
  const allowed = useOperatorPermission(client);
  return <FurrixScope><section className="app-page app-payops">
    {allowed === null ? <Loading label="Vérification de tes droits…" />
      : !allowed ? <Stack gap={4}><PageHeader title="Suivi des paiements" back={{ label: 'Mon compte', onClick: () => { window.location.hash = '#/compte'; } }} />
        <Alert tone="err" title="Accès réservé">Cet espace est réservé aux comptes de l’équipe autorisés à suivre les paiements.</Alert></Stack>
      : dossier ? <Dossier key={dossier} client={client} attempt={dossier} /> : <Stack gap={4}><ReviewList client={client} />{paidSandboxUiEnabled()&&<><PaidCancellationOperator client={client} dossierHref={dossierHref}/><PayoutHoldQueue client={client} dossierHref={dossierHref}/></>}</Stack>}
  </section></FurrixScope>;
}

function ReviewList({ client }: { client: FurrixClient }) {
  const [rows, setRows] = useState<PaymentReview[] | null>(null), [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const load = useCallback(async (after?: PaymentReview) => {
    setBusy(true); setError('');
    try {
      const page = await listPaymentReviews(client, after);
      if (!alive.current) return;
      // La liste est recalculée à chaque lecture : un dossier peut apparaître deux fois entre deux pages.
      setRows((old) => { const base = after ? old ?? [] : []; const seen = new Set(base.map((r) => r.attempt_id)); return [...base, ...page.filter((r) => !seen.has(r.attempt_id))]; });
      setMore(page.length === PAGE);
    } catch (e) { if (alive.current) setError(e instanceof OperatorError && e.problem === 'forbidden' ? 'Accès refusé : ce compte n’est plus autorisé.' : 'La liste n’a pas pu être chargée. Vérifie ta connexion puis réessaie.'); }
    finally { if (alive.current) setBusy(false); }
  }, [client]);
  useEffect(() => { void load(); }, [load]);
  return <Stack gap={4}>
    <PageHeader title="Suivi des paiements" subtitle="Paiements bloqués ou à vérifier. Mode test Stripe." back={{ label: 'Mon compte', onClick: () => { window.location.hash = '#/compte'; } }} showTitleOnPhone />
    <PostPaymentHistory client={client} dossierHref={dossierHref}/>
    <Note>Ces dossiers sont des signaux de vérification, jamais une preuve de paiement. Seul Stripe confirme un paiement.</Note>
    {error && <Alert tone="err" title="Chargement impossible">{error}</Alert>}
    {rows === null && !error ? <Loading label="Chargement des dossiers…" />
      : rows && rows.length === 0 ? <EmptyState icon="check" title="Aucun dossier à vérifier">Aucune anomalie technique dans cette liste. Les signalements de paiement sont distincts.</EmptyState>
      : rows && <ul className="app-payops__list" aria-label="Dossiers de paiement à vérifier">{rows.map((r) => <li key={r.attempt_id}>
        <a className="app-payops__row" href={dossierHref(r.attempt_id)}>
          <span className="app-payops__head"><strong>{reasonText[r.reason].title}</strong>{(r.checkout_busy || r.cancellation_busy || r.resolution_busy) && <StatusBadge status="wait">Traitement en cours</StatusBadge>}</span>
          <span>{serviceLabel[r.service as SittingService] ?? r.service} · {money(r.amount_cents)} · garde du {stamp(r.starts_at)}</span>
          <span className="app-payops__meta">Paiement {paymentLabel(r.payment_state).toLowerCase()} · demande {sittingLabel(r.sitting_status).toLowerCase()} · préparé le {seconds(r.prepared_at)}</span>
        </a></li>)}</ul>}
    <ButtonRow>
      {more && <Button variant="out" loading={busy} onClick={() => { const last = rows?.[rows.length - 1]; if (last) void load(last); }}>Charger la suite</Button>}
      <Button variant="quiet" icon="retry" loading={busy && !more} disabled={busy} onClick={() => { void load(); }}>Actualiser la liste</Button>
    </ButtonRow>
    <PaymentReportInbox client={client} dossierHref={dossierHref}/>
  </Stack>;
}

function Dossier({ client, attempt }: { client: FurrixClient; attempt: string }) {
  const [d, setD] = useState<PaymentDossier | null>(null), [problem, setProblem] = useState<OperatorError['problem'] | null>(null);
  const [confirming, setConfirming] = useState(false), [running, setRunning] = useState(false);
  const [refreshing, setRefreshing] = useState(true);
  const [answer, setAnswer] = useState<ResolutionAnswer | null>(null), [resume, setResume] = useState<string | null>(() => pendingResolution(attempt));
  const lock = useRef(false), alive = useRef(true), readRevision = useRef(0);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const load = useCallback(async () => {
    const revision = ++readRevision.current;
    const current = () => alive.current && readRevision.current === revision;
    setProblem(null);
    setRefreshing(true);
    // Une confirmation donnée sur un ancien état ne vaut pas pour une nouvelle lecture.
    setConfirming(false);
    try {
      const next = await readPaymentDossier(client, attempt);
      if (!current()) return;
      if (!next || next.attempt_id !== attempt) throw new OperatorError('unavailable');
      setD(next);
    } catch (e) { if (current()) setProblem(e instanceof OperatorError ? e.problem : 'unavailable'); }
    finally { if (current()) setRefreshing(false); }
  }, [client, attempt]);
  useEffect(() => { void load(); return () => { readRevision.current++; }; }, [load]);
  const busy = !!d && (d.checkout_busy || !!d.cancellation?.busy || d.resolutions.some((r) => r.busy));
  const blocked = refreshing || !!problem || busy;
  const run = async () => {
    if (lock.current || blocked || (!confirming && !resume) || !d || d.attempt_id !== attempt || plannedAction(d).kind === 'none') return;
    lock.current = true; setRunning(true); setAnswer(null);
    // Une seule référence par intervention, conservée avant l'envoi pour reprendre sans doublon.
    const request = pendingResolution(attempt) ?? crypto.randomUUID();
    rememberResolution(attempt, request);
    try {
      const result = await runResolution(client, attempt, request);
      if (finalAnswer(result)) forgetResolution(attempt);
      if (!alive.current) return;
      setAnswer(result); setResume(finalAnswer(result) ? null : request); setConfirming(false);
      await load();
    } finally { lock.current = false; if (alive.current) setRunning(false); }
  };
  const back = { label: 'Dossiers à vérifier', onClick: () => { window.location.hash = OPERATOR_HREF; } };
  if (problem) return <Stack gap={4}><PageHeader title="Dossier de paiement" back={back} />
    <Alert tone={problem === 'missing' ? 'info' : 'err'} title={problem === 'missing' ? 'Dossier introuvable' : problem === 'forbidden' ? 'Accès refusé' : 'Dossier non chargé'}>
      {problem === 'missing' ? 'Ce dossier n’existe pas ou n’est plus suivi.' : problem === 'forbidden' ? 'Ce compte n’est plus autorisé à suivre les paiements.' : 'Vérifie ta connexion puis réessaie.'}</Alert>
    {problem === 'unavailable' && <Button variant="out" icon="retry" onClick={() => { void load(); }}>Réessayer</Button>}</Stack>;
  if (!d) return <Loading label="Chargement du dossier…" />;
  const plan = plannedAction(d), why = d.reason ? reasonText[d.reason] : null;
  const info = answer ? answerText[answer] : null;
  return <Stack gap={4}>
    <PageHeader title="Dossier de paiement" subtitle={`Référence ${d.attempt_id}`} back={back} status={<StatusBadge status={d.reason ? 'alert' : 'ok'}>{why?.title ?? 'Pas d’anomalie technique'}</StatusBadge>} showTitleOnPhone />
    <Card><Stack gap={3}>
      <Text variant="h2">Le problème</Text>
      <p>{why ? why.detail : 'Ce paiement n’est plus dans la liste des dossiers techniques à vérifier. Cela ne préjuge pas du traitement des signalements.'}</p>
      <Facts items={[
        { label: 'Garde', value: `${serviceLabel[d.sitting.service as SittingService] ?? d.sitting.service}, du ${stamp(d.sitting.starts_at)} au ${stamp(d.sitting.ends_at)}` },
        { label: 'Demande', value: sittingLabel(d.sitting.status) },
        { label: 'Paiement', value: paymentLabel(d.payment_state) },
        { label: 'Montant', value: `${money(d.amount_cents)} (dont commission de test ${money(d.application_fee_cents)})` },
        { label: 'Page Stripe', value: d.has_session ? 'Connue' : 'Inconnue' },
        { label: 'Délai de paiement', value: `jusqu’au ${seconds(d.expires_at)}` },
      ]} />
      <Note>Pour retrouver ce paiement chez Stripe (mode test), cherche la référence du dossier dans les métadonnées des paiements du compte du gardien.</Note>
    </Stack></Card>
    <Card><Stack gap={3}>
      <Text variant="h2">Historique</Text>
      <Log>
        <LogItem time={seconds(d.prepared_at)}>Paiement préparé par Furrix</LogItem>
        {d.cancellation && <LogItem time={stamp(d.cancellation.created_at)}>{d.cancellation.action === 'decline' ? 'Refus' : 'Retrait'} demandé par {d.cancellation.by === 'sitter' ? 'le gardien' : d.cancellation.by === 'owner' ? 'le propriétaire' : 'un participant'} · {d.cancellation.result === 'expired' ? 'terminé' : d.cancellation.result === 'review' ? 'à vérifier' : 'non terminé'}</LogItem>}
        {d.events.map((e, i) => <LogItem key={i} time={stamp(e.received_at)}>{eventLabel(e.type, e.result)}</LogItem>)}
        {d.resolutions.map((r, i) => <LogItem key={'r' + i} time={stamp(r.created_at)}>Intervention de l’équipe · {r.state === 'pending' ? 'en cours' : outcomeLabel(r.outcome)}</LogItem>)}
        {d.closure && <LogItem time={stamp(d.closure.reviewed_at)}>Clôture administrative après revue Stripe</LogItem>}
      </Log>
    </Stack></Card>
    <PostPaymentHistory client={client} attempt={attempt}/>
    {paidSandboxUiEnabled()&&<PayoutHoldQueue client={client} attempt={attempt}/>}
    <Card><Stack gap={3}>
      <Text variant="h2">Traiter le dossier</Text>
      {refreshing && <Loading label="Actualisation du dossier…" />}
      {info && <Alert tone={info.tone} title={info.title}>{info.detail}</Alert>}
      {plan.kind === 'none' ? <Note>{plan.detail}</Note> : <>
        <p>{plan.detail}</p>
        <Note>Il n’existe aucune action pour déclarer un paiement réussi : seule la confirmation de Stripe le fait.</Note>
        {resume && !running && <Alert tone="warn" title="Une intervention n’a pas reçu de réponse">Reprends-la : la même référence sera utilisée et rien ne sera fait deux fois.</Alert>}
        {busy && <Note>Un traitement est en cours sur ce dossier. Attends sa fin (deux minutes au plus) avant d’intervenir.</Note>}
        {confirming || resume
          ? <ButtonRow>
              <Button variant="ink" loading={running} disabled={blocked} onClick={() => { void run(); }}>{resume ? 'Reprendre l’intervention' : `Confirmer : ${plan.label.toLowerCase()}`}</Button>
              {!resume && <Button variant="out" disabled={running} onClick={() => setConfirming(false)}>Annuler</Button>}
            </ButtonRow>
          : <Button variant="ink" disabled={blocked || running} onClick={() => setConfirming(true)}>{plan.label}</Button>}
      </>}
      <Button variant="quiet" icon="retry" disabled={running || refreshing} onClick={() => { void load(); }}>Actualiser le dossier</Button>
    </Stack></Card>
  </Stack>;
}
