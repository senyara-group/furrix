import {useEffect,useRef,useState} from 'react';
import {Alert,Button,ButtonRow,Card,EmptyState,Loading,Note,Stack,StatusBadge,Text} from '../design-system';
import type {FurrixClient} from '../services/supabaseClient';
import {money,stamp} from '../sitting/format';
import {actPaidReview,listPaidReviews,paidProblemLabel,paidStateLabel,stripeRefundLabel,type PaidOperatorRow} from '../sitting/paidCancellationSandbox';

type Action='approve'|'reject'|'execute';
const label:Record<Action,string>={approve:'Valider pour test',reject:'Refuser la demande',execute:'Exécuter le remboursement de test'};
const PAGE=50;
export function PaidCancellationOperator({client,dossierHref}:{client:FurrixClient;dossierHref:(id:string)=>string}){
 const [open,setOpen]=useState(false);
 return <Card calm><Stack gap={3}>
  <Text variant="h2">Annulations après paiement — sandbox</Text>
  <Note>La validation et l’exécution Stripe de test sont deux actions distinctes. Aucune action ici ne modifie une réservation réelle.</Note>
  <Button variant="out" onClick={()=>setOpen(v=>!v)}>{open?'Masquer les demandes d’annulation':'Consulter les demandes d’annulation'}</Button>
  {open&&<Queue client={client} dossierHref={dossierHref}/>}
 </Stack></Card>;
}
function Queue({client,dossierHref}:{client:FurrixClient;dossierHref:(id:string)=>string}){
 const [rows,setRows]=useState<PaidOperatorRow[]|null>(null),[more,setMore]=useState(false),[enabled,setEnabled]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [confirm,setConfirm]=useState<{id:string;action:Action}|null>(null);
 const gen=useRef(0),lock=useRef(false);
 const begin=()=>{if(lock.current)return false;lock.current=true;setBusy(true);setError('');return true;};
 const done=(run:number)=>{if(gen.current===run){lock.current=false;setBusy(false);}};
 const page=async(run:number,after?:PaidOperatorRow)=>{
  const result=await listPaidReviews(client,after);
  if(gen.current!==run)return;
  setEnabled(result.executionEnabled);
  setRows(old=>{const base=after?old??[]:[];const seen=new Set(base.map(r=>r.request_id));return [...base,...result.rows.filter(r=>!seen.has(r.request_id))];});
  setMore(result.rows.length===PAGE);
 };
 const clear=()=>{setRows(null);setMore(false);setEnabled(false);setConfirm(null);};
 const load=async(after?:PaidOperatorRow)=>{
  if(!begin())return;const run=gen.current;setConfirm(null);if(!after){setRows(null);setEnabled(false);}
  try{await page(run,after);}catch(e){if(gen.current===run){clear();setError(paidProblemLabel(e));}}
  finally{done(run);}
 };
 useEffect(()=>{clear();setNotice('');void load();return()=>{gen.current++;lock.current=false;};},[client]);
 const permitted=(r:PaidOperatorRow,a:Action)=>a==='approve'?r.can_approve:a==='reject'?r.can_reject:enabled&&r.can_execute;
 const execute=async(r:PaidOperatorRow,a:Action)=>{
  if(!permitted(r,a)||!begin())return;
  const run=gen.current;setConfirm(null);setNotice('');
  try{
   const status=await actPaidReview(client,r.request_id,a);
   if(gen.current!==run)return;
   // Ne jamais réécrire localement un dossier à partir du seul retour d'action.
   setNotice(a==='execute'?(status==='stripe_observed'?'Observation Stripe de test journalisée.':'Le traitement nécessite une vérification du suivi.'):'Décision de test enregistrée. Actualisation de la file.');
   clear();await page(run);
  }catch(e){if(gen.current===run){clear();setError(paidProblemLabel(e));}}
  finally{done(run);}
 };
 return <Stack gap={3}>
  {error&&<Alert tone="warn" title="File à actualiser">{error} Aucun nouvel envoi sans relecture.</Alert>}
  {notice&&<Alert tone="info" title={notice}/>}
  {busy&&!rows&&<Loading label="Chargement des demandes de test…"/>}
  {rows?.length===0&&<EmptyState icon="check" title="Aucune demande d’annulation à examiner"/>}
  {rows&&rows.length>0&&<ul className="app-payops__list" aria-label="Demandes d’annulation de test">{rows.map(r=><li className="app-payops__row" key={r.request_id}>
   <Stack gap={2}>
    <Text variant="h3">{paidStateLabel[r.state]}</Text>
    <span>Demande du {r.actor_role==='owner'?'propriétaire':'gardien'} · {stamp(r.submitted_at)}</span>
    <span>Montant simulé : {money(r.proposed_refund_cents)} sur {money(r.original_amount_cents)}.</span>
    <span className="app-payops__meta">Politique {r.policy_version} · {r.refund_application_fee?'Commission à restituer selon Stripe':'Commission non restituée'}{r.stripe_status?' · État Stripe observé : '+(stripeRefundLabel[r.stripe_status]??'Inconnu'):''}</span>
    {r.state==='approved_for_sandbox'&&r.proposed_refund_cents===0&&<Note>Montant nul : aucune commande Stripe.</Note>}
    {!enabled&&r.can_execute&&<StatusBadge status="wait">Exécution de test verrouillée</StatusBadge>}
    <Button as="a" variant="out" size="sm" href={dossierHref(r.attempt_id)}>Consulter le dossier technique</Button>
    {confirm?.id===r.request_id?<Stack gap={2}>
     <Alert tone="warn" title={label[confirm.action]+' ?'}>{confirm.action==='execute'?'Cette action peut créer un remboursement Stripe en sandbox uniquement. Elle est distincte de l’annulation de la réservation.':'Cette décision porte uniquement sur la demande de test.'}</Alert>
     <ButtonRow><Button variant="ink" disabled={busy||!permitted(r,confirm.action)} onClick={()=>{void execute(r,confirm.action);}}>Confirmer : {label[confirm.action]}</Button><Button variant="out" disabled={busy} onClick={()=>setConfirm(null)}>Retour</Button></ButtonRow>
    </Stack>:<ButtonRow>{(['approve','reject','execute'] as const).filter(a=>permitted(r,a)).map(a=><Button key={a} variant={a==='reject'?'out':'ink'} disabled={busy||confirm!==null} onClick={()=>setConfirm({id:r.request_id,action:a})}>{label[a]}</Button>)}</ButtonRow>}
   </Stack>
  </li>)}</ul>}
  <ButtonRow>{more&&<Button variant="out" disabled={busy} onClick={()=>{const last=rows?.[rows.length-1];if(last)void load(last);}}>Charger la suite des annulations</Button>}
   <Button variant="quiet" icon="retry" disabled={busy} onClick={()=>{void load();}}>Actualiser les annulations de test</Button></ButtonRow>
 </Stack>;
}
