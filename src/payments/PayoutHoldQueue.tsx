import {useEffect,useRef,useState} from 'react';
import {Alert,Button,Card,EmptyState,Loading,Note,Stack,StatusBadge,Text} from '../design-system';
import type {FurrixClient} from '../services/supabaseClient';
import {stamp} from '../sitting/format';

const labels={
 payment_unconfirmed:'Paiement non confirmé',booking_inconsistent:'Réservation à vérifier',
 service_or_window_in_progress:'Prestation ou délai de 48 h en cours',open_report:'Signalement ouvert ou en examen',
 report_history:'Signalement passé à rapprocher',paid_cancellation_review:'Annulation payée à rapprocher',
 refund_observed:'Remboursement Stripe observé',dispute_observed:'Litige Stripe observé',account_review:'Compte à vérifier',
} as const;
type Reason=keyof typeof labels;
type Hold={attempt_id:string;review_not_before:string;business_state:'held'|'window_elapsed_review';reasons:Reason[];provider_control:'unverified';release_permitted:false};
function parse(v:unknown):Hold {
 const r=v as Partial<Hold>|null;
 if(!r||typeof r.attempt_id!=='string'||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(r.attempt_id)
  ||typeof r.review_not_before!=='string'||!Number.isFinite(Date.parse(r.review_not_before))
  ||r.provider_control!=='unverified'||r.release_permitted!==false||!Array.isArray(r.reasons)
  ||!r.reasons.every(x=>typeof x==='string'&&Object.prototype.hasOwnProperty.call(labels,x))
  ||r.business_state!==(r.reasons.length?'held':'window_elapsed_review'))throw Error('invalid');
 return r as Hold;
}
const PAGE=50;
/** Lecture opérateur uniquement : aucune action de versement ou de modification Stripe. */
export function PayoutHoldQueue({client,attempt,dossierHref}:{client:FurrixClient;attempt?:string;dossierHref?:(id:string)=>string}){
 const [open,setOpen]=useState(false);
 return <Card calm><Stack gap={3}>
  <Text variant="h2">Gel métier des versements</Text>
  <Note>Le contrôle financier Stripe n’est pas vérifié. Cette liste indique les obstacles métier ; elle ne bloque pas les retraits chez Stripe et n’autorise aucun versement.</Note>
  <Button variant="out" onClick={()=>setOpen(v=>!v)}>{open?'Masquer le suivi des versements':'Consulter le suivi des versements'}</Button>
  {open&&<Results key={attempt??'all'} client={client} attempt={attempt} dossierHref={dossierHref}/>}
 </Stack></Card>;
}
function Results({client,attempt,dossierHref}:{client:FurrixClient;attempt?:string;dossierHref?:(id:string)=>string}){
 const [rows,setRows]=useState<Hold[]|null>(null),[more,setMore]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const gen=useRef(0),lock=useRef(false);
 const load=async(after?:string)=>{
  if(lock.current)return;lock.current=true;const run=gen.current;setBusy(true);setError('');if(!after)setRows(null);
  try{
   const result=attempt?await client.rpc('operator_sitting_payout_hold',{p_attempt:attempt}):
    await client.rpc('operator_sitting_payout_hold_queue',{p_limit:PAGE,...(after?{p_after_id:after}:{})});
   if(gen.current!==run)return;
   if(result.error)throw Error(result.error.code==='42501'?'forbidden':'unavailable');
   if(!attempt&&(!Array.isArray(result.data)||result.data.length>PAGE+1))throw Error('invalid');
   const data=attempt?[parse(result.data)]:(result.data as unknown[]).map(parse);
   setMore(!attempt&&data.length>PAGE);
   setRows(old=>{
    const base=after?old??[]:[],seen=new Set(base.map(r=>r.attempt_id));return [...base,...data.slice(0,PAGE).filter(r=>!seen.has(r.attempt_id))];
   });
  }catch(e){if(gen.current===run){setRows(null);setMore(false);setError(e instanceof Error&&e.message==='forbidden'?'Accès réservé à l’équipe autorisée.':'Suivi indisponible : aucun versement ne peut être considéré comme autorisé.');}}
  finally{if(gen.current===run){lock.current=false;setBusy(false);}}
 };
 useEffect(()=>{setRows(null);setMore(false);void load();return()=>{gen.current++;lock.current=false;};},[client,attempt]);
 return <Stack gap={3}>
  {error&&<Alert tone="warn" title="Lecture impossible">{error}</Alert>}
  {busy&&!rows&&<Loading label="Chargement du suivi des versements…"/>}
  {rows?.length===0&&<EmptyState icon="check" title="Aucun paiement à examiner"/>}
  {!!rows?.length&&<ul className="app-payops__list" aria-label="Versements à examiner">{rows.map(r=><li className="app-payops__row" key={r.attempt_id}>
    <StatusBadge status="wait">{r.business_state==='held'?'Gel métier':'Délai écoulé · contrôle requis'}</StatusBadge>
    <span>Examen au plus tôt le {stamp(r.review_not_before)}</span>
    {r.reasons.map(reason=><span key={reason}>{labels[reason]}</span>)}
    <span>Contrôle Stripe non vérifié · aucun versement autorisé par Furrix.</span>
    {!attempt&&dossierHref&&<Button as="a" variant="out" size="sm" href={dossierHref(r.attempt_id)}>Consulter le dossier technique</Button>}
  </li>)}</ul>}
  {more&&<Button variant="out" disabled={busy} onClick={()=>{const last=rows?.[rows.length-1];if(last)void load(last.attempt_id);}}>Charger la suite des versements</Button>}
  <Button variant="quiet" icon="retry" disabled={busy} onClick={()=>{void load();}}>Actualiser les versements</Button>
 </Stack>;
}
