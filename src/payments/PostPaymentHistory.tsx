import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, EmptyState, Loading, Note, Stack, Text } from '../design-system';
import type { FurrixClient } from '../services/supabaseClient';
import { money, stamp } from '../sitting/format';

type Observation = {attempt_id:string;kind:'refund'|'dispute';event_type:string;current_status:string;amount_cents:number;event_created_at:string;observed_at:string;dispute_due_at:string|null};
const labels:Record<string,string> = {
  pending:'En attente',requires_action:'Action requise',succeeded:'Réussi',failed:'Échec',canceled:'Annulé',unknown:'Inconnu',
  warning_needs_response:'Alerte : réponse attendue',warning_under_review:'Alerte en examen',warning_closed:'Alerte close',
  needs_response:'Réponse attendue',under_review:'En examen',appeal_needs_response:'Appel : réponse attendue',appeal_under_review:'Appel en examen',
  won:'Gagné',lost:'Perdu',prevented:'Contestation évitée',
};
const eventLabels:Record<string,string> = {
  'refund.created':'Création du remboursement','refund.updated':'Mise à jour du remboursement','refund.failed':'Échec du remboursement',
  'charge.dispute.created':'Ouverture du litige Stripe','charge.dispute.updated':'Mise à jour du litige Stripe','charge.dispute.closed':'Clôture du litige Stripe',
  'charge.dispute.funds_withdrawn':'Retrait de fonds signalé','charge.dispute.funds_reinstated':'Restitution de fonds signalée',
};
const LIMIT=50;

/** Aucun chargement avant demande explicite ; les statuts sont des observations historiques. */
export function PostPaymentHistory({client,attempt,dossierHref}:{client:FurrixClient;attempt?:string;dossierHref?:(attempt:string)=>string}){
 const [open,setOpen]=useState(false);
 return <Card calm><Stack gap={3}>
  <Text variant="h2">Remboursements et litiges Stripe</Text>
  <Note>Historique des observations en mode test. Ni le statut relu à une date passée ni un événement ne constituent une décision de Furrix. Ne pas additionner ces montants.</Note>
  <Button variant="out" onClick={()=>setOpen(v=>!v)}>{open?'Masquer l’historique Stripe':'Consulter l’historique Stripe'}</Button>
  {open&&<History key={attempt??"all"} client={client} attempt={attempt} dossierHref={dossierHref}/>}
 </Stack></Card>;
}
function History({client,attempt,dossierHref}:{client:FurrixClient;attempt?:string;dossierHref?:(attempt:string)=>string}){
 const [rows,setRows]=useState<Observation[]|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const generation=useRef(0),lock=useRef(false);
 const load=async()=>{
  if(lock.current)return;
  lock.current=true;const g=++generation.current;setBusy(true);setError('');setRows(null);
  try{
   const {data,error:err}=await client.rpc('operator_sitting_post_payment_history',{...(attempt?{p_attempt:attempt}:{}),p_limit:LIMIT});
   if(generation.current!==g)return;
   if(err||!Array.isArray(data)){
    setError(err?.code==='42501'?'Accès refusé : ce compte n’est plus autorisé.':'Historique Stripe indisponible.');return;
   }
   setRows(data as unknown as Observation[]);
  }catch{if(generation.current===g)setError('Historique Stripe indisponible.');}
  finally{if(generation.current===g){lock.current=false;setBusy(false);}}
 };
 useEffect(()=>{void load();return()=>{generation.current++;lock.current=false;};},[client,attempt]);
 return <Stack gap={3}>
  {error&&<Alert tone="err" title="Lecture impossible">{error}</Alert>}
  {busy&&<Loading label="Chargement de l’historique Stripe…"/>}
  {rows?.length===0&&<EmptyState icon="check" title="Aucune observation enregistrée">Cela ne confirme pas l’absence de remboursement ou de litige chez Stripe.</EmptyState>}
  {!!rows?.length&&<ul className="app-payops__list" aria-label="Observations Stripe historiques">{rows.slice(0,LIMIT).map((r,i)=><li className="app-payops__row" key={i}>
    <strong>{eventLabels[r.event_type]??'Événement Stripe'}</strong>
    <span>État relu : {labels[r.current_status]??'Inconnu'} · Montant de l’objet : {money(r.amount_cents)}</span>
    <span className="app-payops__meta">Événement du {stamp(r.event_created_at)} · Observé le {stamp(r.observed_at)}</span>
    {r.dispute_due_at&&<span>Échéance lors de cette observation : {stamp(r.dispute_due_at)}</span>}
    {!attempt&&dossierHref&&<Button as="a" variant="out" size="sm" href={dossierHref(r.attempt_id)}>Consulter le dossier technique</Button>}
  </li>)}</ul>}
  {!!rows&&rows.length>LIMIT&&<Note>Historique partiel : dernières {LIMIT} observations affichées.</Note>}
  <Button icon="retry" variant="quiet" disabled={busy} onClick={()=>{void load();}}>Actualiser l’historique Stripe</Button>
 </Stack>;
}
