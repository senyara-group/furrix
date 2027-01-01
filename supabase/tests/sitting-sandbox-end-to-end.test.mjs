import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID as uuid,createHmac,timingSafeEqual} from 'node:crypto';
import {meetingsFixture} from './meetings-fixture.mjs';
import {wiredCancellationSandbox} from '../functions/sitting-paid-cancellation-sandbox/handler.ts';
import {cancellationSandboxReadiness} from '../functions/sitting-paid-cancellation-sandbox/readiness.ts';
import {SandboxError} from '../functions/sitting-paid-cancellation-sandbox/core.ts';
import {paymentEventsHandler} from '../functions/sitting-payment-events/core.ts';
import {paymentReceiptReader} from '../functions/sitting-payment-events/provider.ts';
import {postPaymentEventsHandler} from '../functions/sitting-post-payment-events/core.ts';
import {postPaymentReceiptReader} from '../functions/sitting-post-payment-events/provider.ts';
import {FURRIX_STRIPE_SANDBOX} from '../functions/sitter-stripe-onboarding/stripe.ts';

// Recette de transports locaux : aucune clé réelle, aucun réseau. Signature HMAC
// de fixture uniquement ; le point d'entrée Deno utilise le vérificateur SDK Stripe.
const key='sk_test_fixture',project='https://jemikzqgbpaivlujnfgl.supabase.co',checkoutSecret='whsec_checkoutfixture',postSecret='whsec_postfixture';
const sign=(secret,raw)=>createHmac('sha256',secret).update(raw).digest('hex');
const verifier=secret=>async(raw,sig)=>{
 const actual=Buffer.from(sig),expected=Buffer.from(sign(secret,raw));
 if(actual.length!==expected.length||!timingSafeEqual(actual,expected))throw Error('signature');
 return JSON.parse(raw);
};
const eventRequest=(event,bad=false,secret=checkoutSecret)=>{const body=JSON.stringify(event);return new Request('https://local.test/event',{method:'POST',headers:{'stripe-signature':bad?'invalid':sign(secret,body)},body});};
const json=x=>JSON.parse(JSON.stringify(x));
const policy={version:'fixture-e2e',owner:{'7_days_to_48h':{refund_basis_points:5000,refund_application_fee:false}},sitter:{'7_days_to_48h':{refund_basis_points:10000,refund_application_fee:true}}};
const config={requested:'true',project,key,recipe:'true',policy:JSON.stringify(policy),execution:'true',checkoutEvents:'true',checkoutSecret,postEvents:'true',postSecret};
const settings=cancellationSandboxReadiness(config);

test('recette locale intégrée : paiement signé, devis, opérateur, remboursement et litige',async t=>{
 const db=await meetingsFixture(),owner=uuid(),sitter=uuid(),op=uuid(),stranger=uuid(),ownerSession=uuid(),sitterSession=uuid(),opSession=uuid(),strangerSession=uuid();
 const account='acct_'+sitter.replaceAll('-',''),tokens=new Map(),fixtures=new Map();
 for(const [id,session] of [[owner,ownerSession],[sitter,sitterSession],[op,opSession],[stranger,strangerSession]])tokens.set(id,'x.'+Buffer.from(JSON.stringify({sub:id,session_id:session,role:'authenticated'})).toString('base64url')+'.x');
 const as=async(role,user,session,sql,args=[])=>{
  await db.exec('set role '+role);
  try{
   await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",[user??'',JSON.stringify({sub:user,session_id:session,role})]);
   return (await db.query(sql,args)).rows;
  }finally{await db.exec('reset role;reset request.jwt.claim.sub;reset request.jwt.claims');}
 };
 const rpc=async(name,args)=>{
  const keys=Object.keys(args),params=Object.values(args).map(v=>v&&typeof v==='object'?JSON.stringify(v):v);
  const syntax=keys.map((k,i)=>k+'=>$'+(i+1)).join(',');
  try{
   const isList=name==='list_sitting_paid_cancellation_operator_sandbox';
   const rows=await as('service_role',null,null,'select '+(isList?'* from ':'')+'public.'+name+'('+syntax+')'+(isList?'':' result'),params);
   return json(isList?rows:rows[0].result);
  }catch(e){throw new SandboxError(e.code==='42501'?'forbidden':e.code==='55P03'?'busy':e.code==='22023'||e.code==='55000'?'request_unavailable':'unavailable');}
 };
 const record=async receipt=>as('service_role',null,null,'select record_sitting_payment($1)',[JSON.stringify(receipt)]);
 const postRecord=async receipt=>as('service_role',null,null,'select record_sitting_post_payment_observation($1)',[JSON.stringify(receipt)]);
 const state=async f=>(await db.query('select r.status,a.payment_state from sitting_requests r join sitting_payment_attempts a on a.sitting_id=r.id where a.id=$1',[f.attempt])).rows[0];
 const hold=async f=>(await as('authenticated',op,opSession,'select operator_sitting_payout_hold($1) result',[f.attempt]))[0].result;
 const fakeStripe=async(raw,init={})=>{
  const u=new URL(raw),method=init.method??'GET',h=new Headers(init.headers);
  assert.equal(u.origin,'https://api.stripe.com');assert.equal(h.get('authorization'),'Bearer '+key);
  if(u.pathname==='/v1/account'){assert.equal(method,'GET');assert.equal(h.get('stripe-account'),null);return Response.json({id:FURRIX_STRIPE_SANDBOX});}
  assert.equal(h.get('stripe-account'),account);
  const path=u.pathname.split('/').slice(2),[kind,id]=path;
  const f=[...fixtures.values()].find(x=>[x.intent,x.session,x.refund?.id,x.dispute?.id].includes(id??u.searchParams.get('payment_intent')??(method==='POST'?init.body.get('payment_intent'):null)));
  assert.ok(f,'référence Stripe fictive connue');
  const pi={object:'payment_intent',id:f.intent,livemode:false,status:'succeeded',currency:'eur',amount:f.amount,amount_received:f.amount,application_fee_amount:f.fee,metadata:{furrix_attempt:f.attempt}};
  const charge={object:'charge',id:f.charge,payment_intent:f.intent,livemode:false,status:'succeeded',paid:true,captured:true,currency:'eur',amount:f.amount,amount_captured:f.amount,amount_refunded:f.refund?.amount??0,refunded:f.refund?.amount===f.amount,disputed:!!f.dispute};
  if(kind==='checkout'&&path[1]==='sessions')throw Error('unexpected path');
  if(kind==='payment_intents')return Response.json({...pi,latest_charge:charge});
  if(kind==='refunds'&&method==='POST'){
   assert.equal(h.get('idempotency-key'),'furrix-refund-'+f.request);
   assert.equal(init.body.get('metadata[furrix_refund_request]'),f.request);
   assert.equal(Number(init.body.get('amount')),Math.floor((f.amount*5000+5000)/10000));
   assert.equal(init.body.get('refund_application_fee'),'false');
   f.posts++;assert.equal(f.posts,1,'une seule création');
   f.refund={id:'re_'+f.attempt.replaceAll('-',''),object:'refund',livemode:false,currency:'eur',amount:Number(init.body.get('amount')),payment_intent:f.intent,charge:f.charge,metadata:{furrix_refund_request:f.request},status:'pending'};
   if(f.loseResponse)throw Error('réponse perdue après création');
   return Response.json(f.refund);
  }
  if(kind==='refunds'&&!id)return Response.json({object:'list',has_more:false,data:f.refund?[f.refund]:[]});
  if(kind==='disputes'&&!id)return Response.json({object:'list',has_more:false,data:f.dispute?[f.dispute]:[]});
  const expanded={...charge,payment_intent:{...pi,latest_charge:f.charge}};
  if(kind==='refunds'&&id)return Response.json(u.searchParams.has('expand[0]')?{...f.refund,charge:expanded}:f.refund);
  if(kind==='disputes'&&id)return Response.json({...f.dispute,charge:expanded});
  throw Error('appel Stripe non prévu '+u.pathname);
 };
 // Le transport de simulation expose les mêmes formes Checkout et objets Connect.
 const send=async(raw,init={})=>{
  const u=new URL(raw);
  if(u.pathname.startsWith('/v1/checkout/sessions/')){
   assert.equal(new Headers(init.headers).get('stripe-account'),account);
   const f=[...fixtures.values()].find(x=>x.session===u.pathname.split('/').at(-1));assert.ok(f);
   const charge={object:'charge',id:f.charge,payment_intent:f.intent,livemode:false,status:'succeeded',paid:true,captured:true,currency:'eur',amount:f.amount,amount_captured:f.amount,amount_refunded:0,refunded:false,disputed:false};
   return Response.json({id:f.session,livemode:false,mode:'payment',metadata:{furrix_attempt:f.attempt},client_reference_id:f.attempt,amount_total:f.amount,expires_at:f.expires,currency:'eur',status:'complete',payment_status:'paid',payment_intent:{id:f.intent,status:'succeeded',livemode:false,currency:'eur',amount:f.amount,amount_received:f.amount,application_fee_amount:f.fee,metadata:{furrix_attempt:f.attempt},latest_charge:charge}});
  }
  return fakeStripe(raw,init);
 };
 const paymentHandler=paymentEventsHandler({verify:verifier(checkoutSecret),retrieve:paymentReceiptReader(key,send)},record,true);
 const postHandler=postPaymentEventsHandler({verify:verifier(postSecret),retrieve:postPaymentReceiptReader(key,send)},postRecord,true);
 const createHandler=(cfg=settings)=>wiredCancellationSandbox({project,key,settings:cfg,rpc,verify:async token=>[...tokens].find(([,v])=>v===token)?.[0]??null,send});
 const ask=async(handler,id,body)=>{const r=await handler(new Request('https://local.test/cancel',{method:'POST',headers:{authorization:'Bearer '+tokens.get(id)},body:JSON.stringify(body)}));return {http:r.status,...await r.json()};};
 const fixture=async(loseResponse=false)=>{
  const pet=uuid();
  await db.query("insert into pets(id,owner_id,name,species) values($1,$2,'Animal fictif','chien')",[pet,owner]);
  const r=(await as('authenticated',owner,ownerSession,"select * from create_sitting_request($1,$2,'visite',now()+$4::interval,now()+$5::interval,null,$3)",[sitter,pet,uuid(),loseResponse?'5 days':'3 days',loseResponse?'6 days':'4 days']))[0];
  await as('authenticated',sitter,sitterSession,"select update_sitting_request($1,'accept')",[r.id]);
  const a=(await as('service_role',null,null,'select prepare_sitting_checkout($1,$2,$3,1500,3600) result',[r.id,owner,ownerSession]))[0].result.saved;
  const suffix=a.id.replaceAll('-','');
  const amount=a.request.units*2000, f={sitting:r.id,attempt:a.id,session:'cs_test_'+suffix,intent:'pi_'+suffix,charge:'ch_'+suffix,amount,fee:Math.floor((amount*1500+5000)/10000),expires:a.expires_at,created:a.prepared_at,request:uuid(),posts:0,loseResponse};
  fixtures.set(f.attempt,f);
  await as('service_role',null,null,'select attach_sitting_checkout($1,$2)',[a.id,f.session]);
  f.payEvent={id:'evt_paid'+suffix,type:'checkout.session.completed',account,created:f.created,livemode:false,data:{object:{id:f.session,status:'complete',payment_status:'paid'}}};
  assert.deepEqual(await state(f),{status:'accepted',payment_state:'prepared'});
  assert.equal((await paymentHandler(eventRequest(f.payEvent,true))).status,400);
  assert.equal((await paymentHandler(eventRequest(f.payEvent,false,postSecret))).status,400);
  assert.deepEqual(await state(f),{status:'accepted',payment_state:'prepared'});
  assert.equal((await paymentHandler(eventRequest(f.payEvent))).status,200);
  assert.equal((await paymentHandler(eventRequest(f.payEvent))).status,200);
  assert.deepEqual(await state(f),{status:'confirmed',payment_state:'paid'});
  return f;
 };
 const handler=createHandler();
 const approve=async f=>{
  const quote=await ask(handler,owner,{action:'quote',sitting_id:f.sitting,request_id:f.request});
  assert.equal(quote.http,200);assert.equal(quote.data.proposed_refund_cents,Math.floor((f.amount*5000+5000)/10000));
  assert.equal((await ask(handler,sitter,{action:'read',sitting_id:f.sitting})).data.review,null);
  assert.equal((await ask(handler,stranger,{action:'read',sitting_id:f.sitting})).http,403);
  assert.equal((await ask(handler,owner,{action:'submit',request_id:f.request})).state,'submitted');
  assert.equal((await ask(handler,sitter,{action:'read',sitting_id:f.sitting})).data.review.state,'submitted');
  assert.equal((await ask(handler,op,{action:'operator_list'})).data.some(r=>r.request_id===f.request&&r.can_approve),true);
  assert.equal((await ask(handler,owner,{action:'decide',request_id:f.request,decision:'approve'})).http,403);
  assert.equal((await ask(handler,op,{action:'decide',request_id:f.request,decision:'approve'})).state,'approved_for_sandbox');
  assert.equal(f.posts,0);assert.ok((await hold(f)).reasons.includes('paid_cancellation_review'));
 };
 const observeRefund=async(f,status,eventId)=>{
  f.refund.status=status;
  const e={id:eventId,type:'refund.updated',account,created:Math.floor(Date.now()/1000),livemode:false,data:{object:{id:f.refund.id,status:'wrong_untrusted_body'}}};
  assert.equal((await postHandler(eventRequest(e,true))).status,400);
  assert.equal((await postHandler(eventRequest(e))).status,400);
  assert.equal((await postHandler(eventRequest(e,false,postSecret))).status,200);
  assert.equal((await postHandler(eventRequest(e,false,postSecret))).status,200);
 };
 try{
  await db.query('insert into auth.users(id) values($1),($2),($3),($4)',[owner,sitter,op,stranger]);
  await db.query("insert into private_beta_members(user_id,expires_at,accepted_at,notice_version,declared_adult) values($1,null,now(),'2026-11-17',true),($2,null,now(),'2026-11-17',true)",[owner,sitter]);
  await db.query('insert into auth.sessions(id,user_id) values($1,$2),($3,$4),($5,$6),($7,$8)',[ownerSession,owner,sitterSession,sitter,opSession,op,strangerSession,stranger]);
  await db.query('insert into sitting_payment_operators(user_id,active) values($1,true)',[op]);
  await as('authenticated',sitter,sitterSession,"select save_sitter_profile('particulier','Présentation fictive suffisamment longue.','Lille',50,3,array['chien'],20,'jardin_clos',$1,true)",[JSON.stringify([{service:'visite',price_cents:2000}])]);
  await db.query("insert into sitter_stripe_accounts(user_id,platform_id,stripe_account_id) values($1,$2,$3)",[sitter,FURRIX_STRIPE_SANDBOX,account]);
  await t.test('paiement confirmé via webhook, simulation et revue, POST unique, puis événements signés',async()=>{
   const f=await fixture();await approve(f);
   for(const invalid of [{execution:undefined},{checkoutEvents:undefined},{checkoutSecret:postSecret},{postSecret:''}]){
    const locked=createHandler(cancellationSandboxReadiness({...config,...invalid}));
    assert.equal((await ask(locked,op,{action:'execute',request_id:f.request})).http,503);assert.equal(f.posts,0);
   }
   assert.equal((await ask(handler,op,{action:'execute',request_id:f.request})).status,'stripe_observed');assert.equal(f.posts,1);
   assert.equal((await ask(handler,op,{action:'execute',request_id:f.request})).status,'stripe_observed');assert.equal(f.posts,1);
   await observeRefund(f,'succeeded','evt_refund'+f.attempt.replaceAll('-',''));
   f.dispute={id:'du_'+f.attempt.replaceAll('-',''),object:'dispute',livemode:false,currency:'eur',amount:f.amount,charge:f.charge,payment_intent:f.intent,status:'needs_response',evidence_details:{due_by:Math.floor(Date.now()/1000)+3600}};
   const event={id:'evt_dispute'+f.attempt.replaceAll('-',''),type:'charge.dispute.created',account,created:Math.floor(Date.now()/1000),livemode:false,data:{object:{id:f.dispute.id}}};
   assert.equal((await postHandler(eventRequest(event,false,postSecret))).status,200);
   const obs=(await db.query('select kind,current_status from sitting_post_payment_observations where attempt_id=$1 order by kind',[f.attempt])).rows;
   assert.deepEqual(obs,[{kind:'dispute',current_status:'needs_response'},{kind:'refund',current_status:'succeeded'}]);
   assert.deepEqual(await state(f),{status:'confirmed',payment_state:'paid'});
   const frozen=await hold(f);assert.ok(frozen.reasons.includes('refund_observed'));assert.ok(frozen.reasons.includes('dispute_observed'));assert.equal(frozen.release_permitted,false);
  });
  await t.test('POST effectué mais réponse perdue : reprise sans second POST, événement réconcilié',async()=>{
   const f=await fixture(true);await approve(f);
   assert.equal((await ask(handler,op,{action:'execute',request_id:f.request})).status,'retry_required');assert.equal(f.posts,1);
   assert.equal((await ask(handler,op,{action:'execute',request_id:f.request})).status,'review_required');assert.equal(f.posts,1);
   await observeRefund(f,'succeeded','evt_lost'+f.attempt.replaceAll('-',''));
   assert.ok((await hold(f)).reasons.includes('refund_observed'));
   assert.deepEqual(await state(f),{status:'confirmed',payment_state:'paid'});
  });
 }finally{await db.close();}
});
