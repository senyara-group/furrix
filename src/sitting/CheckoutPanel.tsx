import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Note, Recap, RecapRow, Stack, Text } from '../design-system';
import { openSecureBrowser } from '../platform/secureBrowser';
import type { FurrixClient } from '../services/supabaseClient';
import { checkoutProblems, prepareSittingCheckout, SittingCheckoutError, type CheckoutProblem } from './checkout';
import { listMySittings } from './service';
import { money, price, serviceLabel, units } from './format';
import type { MySitting } from './types';
import { markCheckoutStart, readCheckoutStart, useCheckoutSettle } from './paymentReturn';

/** Recette seulement : le serveur décide du prix, du compte gardien et du droit de préparer Checkout. */
export function CheckoutPanel({client,s,onChange}:{client:FurrixClient;s:MySitting;onChange:(s:MySitting)=>void}){
 const [busy,setBusy]=useState<'start'|'refresh'|null>(null),[problem,setProblem]=useState<CheckoutProblem|null>(null),[message,setMessage]=useState(''),[refreshError,setRefreshError]=useState(false);
 const locked=useRef(false),alive=useRef(true),release=useRef<(()=>void)|null>(null),generation=useRef(0);
 const closedDuringStart=useRef(false);
 // Après Stripe : relectures espacées ; tant qu'elles durent, aucune invitation à repayer.
 const settle=useCheckoutSettle(client,s.id,onChange);
 const startSettle=settle.start;
 useEffect(()=>{if(s.status==='accepted'&&readCheckoutStart()===s.id)startSettle();},[s.id,s.status,startSettle]);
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
   setMessage('');
   markCheckoutStart(s.id);
   release.current?.();release.current=null;
   let detach:()=>void;
   try{detach=await openSecureBrowser(url,()=>{if(alive.current&&version===generation.current){if(locked.current)closedDuringStart.current=true;else startSettle();}});}
   catch{throw new SittingCheckoutError('browser');}
   if(alive.current&&version===generation.current)release.current=detach;else detach();
  }catch(e){if(alive.current&&version===generation.current)setProblem(e instanceof SittingCheckoutError?e.problem:'unavailable');}
  finally{locked.current=false;if(alive.current&&version===generation.current){setBusy(null);if(closedDuringStart.current){closedDuringStart.current=false;startSettle();}}}
 };
 const info=problem?checkoutProblems[problem]:null;
 const checking=settle.phase==='checking',offline=settle.phase==='offline',late=settle.phase==='slow'||offline,closed=settle.phase==='closed';
 return <Card className="gd-pay"><Stack gap={4}>
  <Text variant="h2">Paiement de test</Text>
  <Alert tone="info" title="Recette Stripe : aucun argent réel">Utilise uniquement les moyens de paiement de test Stripe. Les conditions commerciales définitives de Furrix ne sont pas encore fixées.</Alert>
  <Recap><RecapRow label={`${serviceLabel[s.service]} · ${units(s.service,s.units)} × ${price(s.unit_price_cents)}`} value={money(s.units*s.unit_price_cents)}/><RecapRow label="Montant de la garde de test" value={money(s.units*s.unit_price_cents)} total/></Recap>
  <Text variant="body">Le paiement s’ouvre sur une page sécurisée Stripe. La garde sera confirmée uniquement après vérification côté serveur.</Text>
  <Note icon="card">Sur la page Stripe : carte bancaire, ou Apple Pay sur iPhone et Google Pay sur Android quand ton appareil et ton portefeuille le proposent.</Note>
  {checking&&<Alert tone="info" title="Paiement en cours de vérification">Stripe nous transmet la confirmation, cela prend en général quelques secondes. Ne relance pas le paiement.</Alert>}
  {settle.phase==='confirmed'&&<Alert tone="ok" title="Paiement confirmé">Stripe a confirmé ton paiement : la garde est réservée.</Alert>}
  {closed&&<Alert tone="info" title="Paiement indisponible">La demande n’est plus accessible ou n’attend plus de paiement. Ne relance pas de paiement ; actualise son suivi.</Alert>}
  {late&&<Alert tone="info" title="Confirmation pas encore reçue">{offline?'La connexion semble interrompue. ':''}Ce n’est pas un échec : si tu as terminé le paiement chez Stripe, il sera pris en compte dès réception de sa confirmation. Ne paie pas une deuxième fois ; actualise dans quelques minutes.{!offline&&' Si tu n’as pas terminé, tu peux rouvrir la même page Stripe.'}</Alert>}
  {info&&<Alert tone="warn" title={info.title}>{info.detail}</Alert>}
  {message&&<Note>{message}</Note>}
  {refreshError&&<Alert tone="err" title="Le suivi n’a pas pu être actualisé">Vérifie ta connexion puis réessaie. Aucun paiement n’est supposé confirmé.</Alert>}
  {!eligible&&<Note>Cette demande n’est pas payable. Consulte son suivi avant toute nouvelle action.</Note>}
  {!checking&&!closed&&!offline&&settle.phase!=='confirmed'&&<Button variant={late?'out':'ink'} icon="card" loading={busy==='start'} disabled={!eligible||busy==='refresh'||!!info&&!info.retry} onClick={()=>{void start();}}>{problem?'Réessayer la préparation':late?'Rouvrir la page de paiement':'Ouvrir Stripe en mode test'}</Button>}
  <Button variant="out" icon="retry" loading={busy==='refresh'||checking} disabled={busy==='start'||checking} onClick={()=>{if(late||closed)startSettle();else void refresh();}}>Actualiser le suivi du paiement</Button>
 </Stack></Card>;
}
