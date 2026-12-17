import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Note, Recap, RecapRow, Stack, Text } from '../design-system';
import { openSecureBrowser } from '../platform/secureBrowser';
import type { FurrixClient } from '../services/supabaseClient';
import { checkoutProblems, prepareSittingCheckout, SittingCheckoutError, type CheckoutProblem } from './checkout';
import { listMySittings } from './service';
import { money, price, serviceLabel, units } from './format';
import type { MySitting } from './types';

/** Recette seulement : le serveur décide du prix, du compte gardien et du droit de préparer Checkout. */
export function CheckoutPanel({client,s,onChange}:{client:FurrixClient;s:MySitting;onChange:(s:MySitting)=>void}){
 const [busy,setBusy]=useState<'start'|'refresh'|null>(null),[problem,setProblem]=useState<CheckoutProblem|null>(null),[message,setMessage]=useState(''),[refreshError,setRefreshError]=useState(false);
 const locked=useRef(false),alive=useRef(true),release=useRef<(()=>void)|null>(null),generation=useRef(0);
 const closedDuringStart=useRef(false);
 // eslint-disable-next-line react-hooks/exhaustive-deps -- compteur de génération lu au démontage exprès (remontage StrictMode)
 useEffect(()=>{alive.current=true;const version=++generation.current;return()=>{if(generation.current===version){alive.current=false;release.current?.();release.current=null;}};},[s.id]);
 const refresh=async()=>{
  if(locked.current)return;locked.current=true;setBusy('refresh');setRefreshError(false);
  const version=generation.current;
  try{
   const current=(await listMySittings(client,s.id)).find(item=>item.id===s.id);
   if(!current)throw Error('missing');
   if(alive.current&&version===generation.current){onChange(current);setMessage(current.status==='accepted'?'Le paiement n’est pas encore confirmé dans le suivi. Actualise de nouveau si tu viens de terminer chez Stripe.':'Le suivi de la demande a été actualisé.');}
  }catch{if(alive.current&&version===generation.current)setRefreshError(true);}
  finally{locked.current=false;if(alive.current&&version===generation.current)setBusy(null);}
 };
 const eligible=s.role==='owner'&&s.status==='accepted'&&!s.paid_at&&Date.parse(s.starts_at)>Date.now()&&s.cancellation_status!=='pending'&&s.cancellation_status!=='review';
 const start=async()=>{
  if(locked.current||!eligible)return;locked.current=true;setBusy('start');setProblem(null);setMessage('');setRefreshError(false);
  const version=generation.current;
  try{
   const url=await prepareSittingCheckout(client,s.id);
   if(!alive.current||version!==generation.current)return;
   setMessage('Le retour de Stripe ne confirme pas le paiement. Actualise le suivi pour connaître la situation de ta garde.');
   release.current?.();release.current=null;
   let detach:()=>void;
   try{detach=await openSecureBrowser(url,()=>{if(alive.current&&version===generation.current){if(locked.current)closedDuringStart.current=true;else void refresh();}});}
   catch{throw new SittingCheckoutError('browser');}
   if(alive.current&&version===generation.current)release.current=detach;else detach();
  }catch(e){if(alive.current&&version===generation.current)setProblem(e instanceof SittingCheckoutError?e.problem:'unavailable');}
  finally{locked.current=false;if(alive.current&&version===generation.current){setBusy(null);if(closedDuringStart.current){closedDuringStart.current=false;void refresh();}}}
 };
 const info=problem?checkoutProblems[problem]:null;
 return <Card className="gd-pay"><Stack gap={4}>
  <Text variant="h2">Paiement de test</Text>
  <Alert tone="info" title="Recette Stripe : aucun argent réel">Utilise uniquement les moyens de paiement de test Stripe. Les conditions commerciales définitives de Furrix ne sont pas encore fixées.</Alert>
  <Recap><RecapRow label={`${serviceLabel[s.service]} · ${units(s.service,s.units)} × ${price(s.unit_price_cents)}`} value={money(s.units*s.unit_price_cents)}/><RecapRow label="Montant de la garde de test" value={money(s.units*s.unit_price_cents)} total/></Recap>
  <Text variant="body">Le paiement s’ouvre sur une page sécurisée Stripe. La garde sera confirmée uniquement après vérification côté serveur.</Text>
  {info&&<Alert tone="warn" title={info.title}>{info.detail}</Alert>}
  {message&&<Note>{message}</Note>}
  {refreshError&&<Alert tone="err" title="Le suivi n’a pas pu être actualisé">Vérifie ta connexion puis réessaie. Aucun paiement n’est supposé confirmé.</Alert>}
  {!eligible&&<Note>Cette demande n’est pas payable. Consulte son suivi avant toute nouvelle action.</Note>}
  <Button variant="ink" icon="card" loading={busy==='start'} disabled={!eligible||busy==='refresh'||!!info&&!info.retry} onClick={()=>{void start();}}>{problem?'Réessayer la préparation':'Ouvrir Stripe en mode test'}</Button>
  <Button variant="out" icon="retry" loading={busy==='refresh'} disabled={busy==='start'} onClick={()=>{void refresh();}}>Actualiser le suivi du paiement</Button>
 </Stack></Card>;
}
