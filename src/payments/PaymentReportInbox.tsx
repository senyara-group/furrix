import { useEffect, useRef, useState } from 'react';
import { Alert, Button, ButtonRow, Card, EmptyState, Loading, Note, Stack, StatusBadge, Text } from '../design-system';
import type { FurrixClient } from '../services/supabaseClient';
import { money, stamp } from '../sitting/format';
import { listPaymentReports, OperatorError, PAGE, paymentLabel, sittingLabel, type PaymentReportItem } from './operator';

/** Lecture à la demande : distincte de la résolution technique des tentatives Stripe. */
export function PaymentReportInbox({ client, dossierHref }: { client: FurrixClient; dossierHref: (attempt: string) => string }) {
  const [expanded, setExpanded] = useState(false);
  return <Card calm><Stack gap={3}>
    <Text variant="h2">Signalements de paiement</Text>
    <Note>Les signalements des propriétaires et gardiens sont distincts des anomalies techniques. Consultation uniquement : aucune décision de remboursement ici.</Note>
    <Button variant="out" onClick={() => setExpanded(v => !v)}>{expanded ? 'Masquer les signalements' : 'Consulter les signalements'}</Button>
    {expanded && <InboxList key="inbox" client={client} dossierHref={dossierHref}/>}
  </Stack></Card>;
}
function InboxList({ client, dossierHref }: { client: FurrixClient; dossierHref: (attempt: string) => string }) {
  const [rows, setRows] = useState<PaymentReportItem[] | null>(null);
  const [more,setMore] = useState(false), [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const revision = useRef(0), locked = useRef(false);
  const load = async (after?: number) => {
    if (locked.current) return;
    locked.current = true;
    const run = ++revision.current;
    setBusy(true);setError('');
    try {
      const page = await listPaymentReports(client,after);
      if (revision.current !== run) return;
      setRows(old => {
        const base = after === undefined ? [] : old ?? [];
        const seen = new Set(base.map(r=>r.report_id));
        return [...base,...page.filter(r=>!seen.has(r.report_id))];
      });
      setMore(page.length === PAGE);
    } catch (e) {
      if (revision.current !== run) return;
      // Sur refus ou indisponibilité, ne jamais confondre une liste ancienne avec une lecture réussie.
      setRows(null);setMore(false);
      setError(e instanceof OperatorError && e.problem === 'forbidden' ? 'Accès refusé : ce compte n’est plus autorisé.' : 'La liste des signalements est indisponible. Réessaie plus tard.');
    } finally { if (revision.current === run) { locked.current=false;setBusy(false); } }
  };
  useEffect(() => { setRows(null);setMore(false); void load(); return () => { revision.current++;locked.current=false; }; }, [client]);
  return <Stack gap={3}>
    {error && <Alert tone="err" title="Lecture impossible">{error}</Alert>}
    {!rows && !error && <Loading label="Chargement des signalements…"/>}
    {rows?.length === 0 && <EmptyState icon="check" title="Aucun signalement de paiement en cours"/>}
    {!!rows?.length && <ul className="app-payops__list" aria-label="Signalements de paiement en cours">{rows.map(r=><li key={r.report_id} className="app-payops__row">
      <span className="app-payops__head"><strong>Signalement n° {r.report_id}</strong><StatusBadge status="alert">{r.report_status==='reviewing' ? 'En cours d’examen' : 'Ouvert'}</StatusBadge></span>
      <span>Enregistré le {stamp(r.created_at)} · Garde {sittingLabel(r.sitting_status).toLowerCase()}</span>
      <span className="app-payops__meta">{r.payment_state===null ? 'Aucune tentative de paiement enregistrée' : 'Paiement : '+paymentLabel(r.payment_state)}{r.amount_cents!==null && ' · Montant de la tentative : '+money(r.amount_cents)}</span>
      {r.attempt_id && <Button as="a" variant="out" size="sm" href={dossierHref(r.attempt_id)}>Consulter le dossier technique</Button>}
    </li>)}</ul>}
    <ButtonRow>
      {more && <Button variant="out" disabled={busy} onClick={()=>{const last=rows?.[rows.length-1];if(last)void load(last.report_id);}}>Charger la suite des signalements</Button>}
      <Button variant="quiet" icon="retry" disabled={busy} loading={busy} onClick={()=>{void load();}}>Actualiser les signalements</Button>
    </ButtonRow>
  </Stack>;
}
