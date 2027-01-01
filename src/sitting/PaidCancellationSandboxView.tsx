import {useEffect,useRef,useState} from 'react';
import {Alert,Button,ButtonRow,Card,DetailLayout,Loading,Note,PageHeader,Recap,RecapRow,Stack,StatusBadge,Text} from '../design-system';
import type {FurrixClient} from '../services/supabaseClient';
import type {MySitting} from './types';
import {money,period,stamp} from './format';
import {gardeHref} from './links';
import {paidProblemLabel,paidStateLabel,quotePaidReview,readPaidReview,stripeRefundLabel,submitPaidReview,type PaidRead,type PaidQuote} from './paidCancellationSandbox';

const storageKey=(s:MySitting)=>'furrix:paid-cancellation-sandbox:'+s.id+':'+s.role;
function saved(s:MySitting){try{const v=sessionStorage.getItem(storageKey(s));return v&&/^[0-9a-f-]{36}$/i.test(v)?v:null;}catch{return null;}}
function remember(s:MySitting,id:string|null){try{if(id)sessionStorage.setItem(storageKey(s),id);else sessionStorage.removeItem(storageKey(s));}catch{/* référence gardée en mémoire */}}
/** Pas de montant calculé côté client, ni de transition locale de la garde. */
export function PaidCancellationSandboxView({client,s}:{client:FurrixClient;s:MySitting}){
 const [read,setRead]=useState<PaidRead|null>(null),[quote,setQuote]=useState<PaidQuote|null>(null);
 const [busy,setBusy]=useState<'read'|'quote'|'submit'|null>(null),[error,setError]=useState(''),[needsRead,setNeedsRead]=useState(false);
 const ref=useRef<string|null>(null),generation=useRef(0),lock=useRef(false);
 const begin=(action:NonNullable<typeof busy>)=>{if(lock.current)return false;lock.current=true;setBusy(action);setError('');return true;};
 const done=(run:number)=>{if(generation.current===run){lock.current=false;setBusy(null);}};
 const load=async()=>{
  if(!begin('read'))return;const run=generation.current;
  try{
   const next=await readPaidReview(client,s.id);if(generation.current!==run)return;
   setRead(next);setNeedsRead(false);
   if(next.review&&next.review.state!=='rejected'){setQuote(null);ref.current=null;remember(s,null);}
  }catch(e){if(generation.current===run){setRead(null);setNeedsRead(true);setError(paidProblemLabel(e));}}
  finally{done(run);}
 };
 useEffect(()=>{setRead(null);setQuote(null);setNeedsRead(false);ref.current=saved(s);void load();return()=>{generation.current++;lock.current=false;};},[client,s.id,s.role]);
 const simulate=async(fresh=false)=>{
  if(!read?.can_quote||needsRead||!begin('quote'))return;
  const run=generation.current;
  try{
   if(fresh){ref.current=null;setQuote(null);}
   const id=ref.current??crypto.randomUUID();ref.current=id;remember(s,id);
   const next=await quotePaidReview(client,s.id,id);
   if(generation.current!==run)return;
   if(next.actor_role!==s.role)throw Error('wrong_role');
   setQuote(next);
  }catch(e){if(generation.current===run){setQuote(null);setError(paidProblemLabel(e));setNeedsRead(true);}}
  finally{done(run);}
 };
 const send=async()=>{
  if(needsRead||!read?.can_quote||!quote||!begin('submit'))return;
  const run=generation.current;
  try{
   await submitPaidReview(client,quote.request_id);
   if(generation.current!==run)return;
   const next=await readPaidReview(client,s.id);
   if(generation.current!==run)return;
   setRead(next);
   if(next.review?.request_id===quote.request_id){setQuote(null);ref.current=null;remember(s,null);setNeedsRead(false);}
   else {setNeedsRead(true);setError('La soumission n’est pas encore confirmée. Actualise le suivi avant tout nouvel envoi.');}
  }catch(e){if(generation.current===run){setNeedsRead(true);setError(paidProblemLabel(e));}}
  finally{done(run);}
 };
 const follow=gardeHref({vue:'suivi',demande:s.id}),r=read?.review;
 return <section aria-label="Annulation de garde en sandbox">
  <PageHeader back={{label:'Réservation',onClick:()=>{window.location.hash=follow;}}} title="Annulation après paiement" status={<StatusBadge status="wait">Mode test</StatusBadge>} showTitleOnPhone/>
  <DetailLayout aside={<Card calm><Stack gap={3}><Text variant="h2">{s.pet_name}</Text><Text variant="body">{period(s.starts_at,s.ends_at)}</Text><Recap><RecapRow label="Montant initial" value={money(s.units*s.unit_price_cents)}/>{quote&&<RecapRow label="Remboursement simulé" value={money(quote.proposed_refund_cents)}/>}</Recap></Stack></Card>}
   actions={<ButtonRow><Button as="a" href={follow} variant="out">Retour à la réservation</Button><Button as="a" href={gardeHref({vue:'probleme',demande:s.id})+'&motif=paiement'} variant="ink">Contacter l’équipe Furrix</Button></ButtonRow>}>
   <Alert tone="info" title="Sandbox — réservation inchangée">Tu peux simuler et soumettre une annulation de test. L’envoi, la validation et une observation Stripe ne modifient pas ta réservation réelle.</Alert>
   {error&&<Alert tone="warn" title="Suivi à vérifier">{error}</Alert>}
   {busy==='read'&&<Loading label="Chargement de la demande…"/>}
   {r&&<Card><Stack gap={3}>
    <Text variant="h2">{paidStateLabel[r.state]}</Text>
    <Text variant="body">Demande du {r.actor_role==='owner'?'propriétaire':'gardien'} · {stamp(r.submitted_at)}</Text>
    <Recap><RecapRow label="Montant simulé" value={money(r.proposed_refund_cents)}/><RecapRow label="Montant initial" value={money(r.original_amount_cents)}/>{r.stripe_status&&<RecapRow label="État Stripe lors de l’observation" value={stripeRefundLabel[r.stripe_status]??'Inconnu'}/>}</Recap>
    <Note>{r.state==='rejected'?'Ce dossier de test a été refusé. Un nouveau devis peut être demandé si le serveur le permet.':'La réservation reste valable ; aucune décision réelle d’annulation ni de remboursement n’est déduite de ce statut.'}</Note>
   </Stack></Card>}
   {read?.can_quote&&!needsRead&&<Card><Stack gap={3}>
    <Text variant="h2">{quote?'Ton devis de test':'Simuler une annulation'}</Text>
    {quote?<><Recap><RecapRow label="Montant proposé" value={money(quote.proposed_refund_cents)}/><RecapRow label="Commission de plateforme" value={quote.refund_application_fee?'Restitution prévue selon Stripe':'Non restituée dans cette simulation'}/></Recap>
      <Note>Simulation valable 10 minutes. Les frais réels et le solde remboursable restent à rapprocher. Envoyer la demande ne déclenche pas de remboursement.</Note>
      <Button variant="ink" loading={busy==='submit'} disabled={!!busy} onClick={()=>{void send();}}>Envoyer la demande de test</Button>
      <Button variant="out" disabled={!!busy} onClick={()=>{void simulate(true);}}>Nouveau devis de test</Button>
    </>:<><Text variant="body">Le serveur calcule le montant selon la politique de test configurée pour {s.role==='owner'?'le propriétaire':'le gardien'}.</Text><Button variant="out" loading={busy==='quote'} disabled={!!busy} onClick={()=>{void simulate();}}>Calculer le devis de test</Button>
      {ref.current&&<Button variant="quiet" disabled={!!busy} onClick={()=>{void simulate(true);}}>Calculer un nouveau devis</Button>}</>}
   </Stack></Card>}
   {read&&!read.can_quote&&!r&&<Note>La simulation standard n’est pas disponible pour cette garde ou cette politique de test. Tu peux contacter Furrix.</Note>}
   <Button variant="quiet" icon="retry" disabled={!!busy} onClick={()=>{void load();}}>Actualiser le suivi de test</Button>
  </DetailLayout>
 </section>;
}
