import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID as uuid } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { meetingsFixture } from './meetings-fixture.mjs';

test('clôture manuelle des refus : contrôle administratif, audit et absence de paiement',async t=>{
 const db=await meetingsFixture();
 const as=async(role,user,sql,args=[])=>{await db.exec('set role '+role);try{await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user??'']);return(await db.query(sql,args)).rows;}finally{await db.exec('reset role;reset request.jwt.claim.sub');}};
 const server=(sql,args=[])=>as('service_role',null,sql,args);
 const fixture=async(attach=true)=>{
  const o=uuid(),s=uuid(),p=uuid(),os=uuid(),ss=uuid();
  await db.query('insert into auth.users(id) values($1),($2)',[o,s]);
  await db.query("insert into private_beta_members(user_id,expires_at,accepted_at,notice_version,declared_adult) values($1,null,now(),'2026-11-17',true),($2,null,now(),'2026-11-17',true)",[o,s]);
  await db.query('insert into auth.sessions(id,user_id) values($1,$2),($3,$4)',[os,o,ss,s]);
  await db.query("insert into pets(id,owner_id,name,species) values($1,$2,'Animal fictif','chien')",[p,o]);
  await as('authenticated',s,"select save_sitter_profile('particulier','Présentation fictive suffisamment longue.','Lille',50,3,array['chien'],20,'jardin_clos',$1,true)",[JSON.stringify([{service:'visite',price_cents:2000}])]);
  const account='acct_'+s.replaceAll('-','');
  await db.query("insert into sitter_stripe_accounts(user_id,platform_id,stripe_account_id) values($1,'acct_1UfdgzLRlPFxqD3K',$2)",[s,account]);
  const r=(await as('authenticated',o,"select * from create_sitting_request($1,$2,'visite',now()+interval '2 days',now()+interval '3 days',null,$3)",[s,p,uuid()]))[0];
  await as('authenticated',s,"select update_sitting_request($1,'accept')",[r.id]);
  const a=(await server('select prepare_sitting_checkout($1,$2,$3,1250,3600) result',[r.id,o,os]))[0].result;
  const session='cs_test_'+a.saved.id.replaceAll('-',''),amount=a.saved.request.units*2000;
  if(attach)await server('select attach_sitting_checkout($1,$2)',[a.saved.id,session]);
  await server('select release_sitting_checkout($1,$2)',[a.saved.id,a.claim]);
  const receipt={event:'evt_'+uuid().replaceAll('-',''),type:'checkout.session.completed',account,created:a.saved.prepared_at,attempt:a.saved.id,reference:a.saved.id,
   session,livemode:false,mode:'payment',currency:'eur',amount,expires:a.saved.expires_at,session_status:'complete',payment_status:'paid',paid_event:true,charge_ok:true,
   intent:'pi_'+a.saved.id.replaceAll('-',''),intent_status:'succeeded',intent_livemode:false,intent_currency:'eur',intent_amount:amount,received:amount,fee:amount/8,intent_attempt:a.saved.id};
  return {o,s,os,ss,r,a,session,receipt};
 };

 const operator=uuid(),sid=uuid();
 const evidence=f=>({request_id:'req_'+f.a.saved.id.replaceAll('-',''),sha256:'a'.repeat(64),http_status:400,
  error_type:'invalid_request_error',error_param:'payment_method_types',reason:'unsupported_payment_method_types',
  all_creation_requests_reviewed:true,no_session_created:true,account:f.account??f.receipt.account,
  idempotency_key:'furrix-sitting-checkout-v1-'+f.a.saved.id});
 const close=(f,e=evidence(f),op=operator,session=sid)=>db.query('select close_rejected_sitting_checkout($1,$2,$3,$4) result',[f.a.saved.id,op,session,JSON.stringify(e)]).then(r=>r.rows[0].result);
 const ready=async(action='withdraw')=>{const f=await fixture(false);
  const actor=action==='withdraw'?f.o:f.s,session=action==='withdraw'?f.os:f.ss;
  const c=(await server('select prepare_sitting_checkout_cancellation($1,$2,$3,$4) result',[f.r.id,actor,session,action]))[0].result;
  await server("select finish_sitting_checkout_cancellation($1,$2,'reconciliation_required')",[f.a.saved.id,c.claim]);
  // Horloge simulée du registre : jamais de modification de données distantes.
  await db.query('update sitting_payment_attempts set prepared_at=prepared_at-7200,expires_at=expires_at-7200 where id=$1',[f.a.saved.id]);
  return f;};
 const state=async f=>(await db.query('select r.status,r.paid_at,a.payment_state,a.stripe_session_id,c.result from sitting_requests r join sitting_payment_attempts a on a.sitting_id=r.id left join sitting_checkout_cancellations c on c.attempt_id=a.id where r.id=$1',[f.r.id])).rows[0];
 try{
  await db.query('insert into auth.users(id) values($1)',[operator]);
  await db.query('insert into auth.sessions(id,user_id) values($1,$2)',[sid,operator]);
  await db.query('insert into sitting_payment_operators(user_id,active) values($1,true)',[operator]);
  await t.test('aucun accès applicatif même pour service_role ou un opérateur',async()=>{
   const f=await ready();
   for(const role of ['anon','authenticated','service_role']){
    await assert.rejects(as(role,operator,'select close_rejected_sitting_checkout($1,$2,$3,$4)',[f.a.saved.id,operator,sid,JSON.stringify(evidence(f))]),/permission denied/);
    await assert.rejects(as(role,operator,'insert into sitting_checkout_refusal_closures(attempt_id) values($1)',[f.a.saved.id]),/permission denied/);
   }
   for(const role of ['anon','authenticated'])await assert.rejects(as(role,operator,'select * from sitting_checkout_refusal_closures'),/permission denied/);
   assert.equal((await db.query("select relrowsecurity from pg_class where oid='sitting_checkout_refusal_closures'::regclass")).rows[0].relrowsecurity,true);
   assert.ok((await db.query("select proconfig from pg_proc where proname='close_rejected_sitting_checkout'")).rows[0].proconfig.includes('search_path=""'));
  });
  await t.test('session et rôle opérateur courants requis',async()=>{
   const f=await ready();await assert.rejects(close(f,evidence(f),f.o,f.os),e=>e.code==='42501');
   await assert.rejects(close(f,evidence(f),operator,f.os),e=>e.code==='42501');
   await db.query('update sitting_payment_operators set active=false where user_id=$1',[operator]);await assert.rejects(close(f),e=>e.code==='42501');
   await db.query('update sitting_payment_operators set active=true where user_id=$1',[operator]);
   await db.query("update auth.sessions set not_after=now()-interval '1 minute' where id=$1",[sid]);await assert.rejects(close(f),e=>e.code==='42501');
   await db.query('update auth.sessions set not_after=null where id=$1',[sid]);
  });
  await t.test('preuve incomplète, autre compte/clé et erreur incertaine refusés',async()=>{
   const f=await ready();
   for(const patch of [{request_id:null},{sha256:null},{http_status:500},{http_status:'400'},{error_type:'api_error'},
    {error_param:'other'},{reason:'timeout'},{all_creation_requests_reviewed:false},{no_session_created:false},
    {account:'acct_other'},{idempotency_key:'different'},{extra:'secret'}]){
    await assert.rejects(close(f,{...evidence(f),...patch}),e=>e.code==='22023');
   }
   assert.equal((await state(f)).status,'accepted');
   assert.equal((await db.query('select count(*)::int n from sitting_checkout_refusal_closures where attempt_id=$1',[f.a.saved.id])).rows[0].n,0);
  });
  await t.test('aucune clôture sans intention préalable ou avant la fin du délai',async()=>{
   const f=await fixture(false);await assert.rejects(close(f),e=>e.code==='55000');
   const c=(await server("select prepare_sitting_checkout_cancellation($1,$2,$3,'withdraw') result",[f.r.id,f.o,f.os]))[0].result;
   await server("select finish_sitting_checkout_cancellation($1,$2,'reconciliation_required')",[f.a.saved.id,c.claim]);
   await assert.rejects(close(f),e=>e.code==='55000');
  });
  await t.test('bail actif, session existante ou événement Stripe interdisent la clôture',async()=>{
   const f=await ready();await db.query("update sitting_payment_attempts set claim=$2,lease_until=now()+interval '1 minute' where id=$1",[f.a.saved.id,uuid()]).catch(e=>{assert.equal(e.code,'55000');});
   // Le déclencheur interdit déjà de reprendre Checkout dès l'intention d'annulation.
   await db.query("update sitting_checkout_cancellations set claim=$2,lease_until=now()+interval '1 minute' where attempt_id=$1",[f.a.saved.id,uuid()]);
   await assert.rejects(close(f),e=>e.code==='55P03');
   await db.query('update sitting_checkout_cancellations set claim=null,lease_until=null where attempt_id=$1',[f.a.saved.id]);
   const attached=await fixture(true);await assert.rejects(close(attached),e=>e.code==='55000');
   // Toute trace Stripe impose un rapprochement, même si ce n'est pas un succès de paiement.
   await db.query("insert into sitting_payment_events(event_id,attempt_id,stripe_account,event_type,result) values($1,$2,$3,'checkout.session.expired','review')",['evt_'+uuid().replaceAll('-',''),f.a.saved.id,f.receipt.account]);await assert.rejects(close(f),e=>e.code==='55000');
  });
  for(const action of ['withdraw','decline'])await t.test(action+' : échec attesté, historique intact et rejeu sans doublon',async()=>{
   const f=await ready(action);const before=(await db.query('select * from sitting_payment_attempts where id=$1',[f.a.saved.id])).rows[0];
   assert.equal(await close(f),'closed');assert.equal(await close(f),'closed');
   assert.deepEqual(await state(f),{status:action==='withdraw'?'withdrawn':'declined',paid_at:null,payment_state:'failed',stripe_session_id:null,result:'creation_rejected'});
   const after=(await db.query('select * from sitting_payment_attempts where id=$1',[f.a.saved.id])).rows[0];
   for(const key of ['id','prepared_at','expires_at','amount_cents','application_fee_cents','stripe_account'])assert.equal(after[key],before[key]);
   const audit=(await server('select * from sitting_checkout_refusal_closures where attempt_id=$1',[f.a.saved.id]))[0];
   assert.equal(audit.operator_id,operator);assert.equal(audit.operator_session_id,sid);assert.equal(audit.action,action);assert.equal(audit.evidence_sha256,'a'.repeat(64));
   await assert.rejects(close(f,{...evidence(f),sha256:'b'.repeat(64)}),e=>e.code==='22023');
   await assert.rejects(server('select attach_sitting_checkout($1,$2)',[f.a.saved.id,f.session]),e=>e.code==='55000');
   await assert.rejects(server('select prepare_sitting_checkout($1,$2,$3,1250,3600)',[f.r.id,f.o,f.os]),e=>e.code==='55000');
   assert.equal((await db.query("select count(*)::int n from app_notifications where target_id=$1 and kind=$2",[f.r.id,action==='withdraw'?'sitting_withdrawn':'sitting_declined'])).rows[0].n,1);
  });
  await t.test('contrôle après déploiement en lecture seule',async()=>{
   await db.exec(await readFile(new URL('../checks/sitting-checkout-refusal-postflight.sql',import.meta.url),'utf8'));
  });
  await t.test('contrôle après déploiement : incohérences détectées',async()=>{
   const check=await readFile(new URL('../checks/sitting-checkout-refusal-postflight.sql',import.meta.url),'utf8');
   const rejects=async pattern=>{try{await assert.rejects(db.exec(check),pattern);}finally{await db.exec('rollback');}};
   const paid=await fixture(true);
   assert.equal((await server('select record_sitting_payment($1) result',[JSON.stringify(paid.receipt)]))[0].result,'paid');
   await db.exec(check);
   await db.query("update sitting_payment_attempts set paid_at=paid_at+interval '1 second' where id=$1",[paid.a.saved.id]);
   try{await rejects(/Paiement encaissé incohérent/);}
   finally{await db.query("update sitting_payment_attempts set paid_at=paid_at-interval '1 second' where id=$1",[paid.a.saved.id]);}
   const closed=(await db.query('select attempt_id,action from sitting_checkout_refusal_closures limit 1')).rows[0];
   await db.query('update sitting_checkout_refusal_closures set action=$2 where attempt_id=$1',[closed.attempt_id,closed.action==='withdraw'?'decline':'withdraw']);
   try{await rejects(/Clôture incohérente/);}
   finally{await db.query('update sitting_checkout_refusal_closures set action=$2 where attempt_id=$1',[closed.attempt_id,closed.action]);}
   await db.exec(check);
  });
  await t.test('échec métier : audit et transitions annulés ensemble',async()=>{
   const f=await ready();
   await db.exec("create function refusal_fault() returns trigger language plpgsql as $$begin raise exception 'Échec simulé';end $$;create trigger refusal_fault before update on sitting_requests for each row execute function refusal_fault();");
   try{await assert.rejects(close(f),/Échec simulé/);}finally{await db.exec('drop trigger refusal_fault on sitting_requests;drop function refusal_fault()');}
   assert.equal((await state(f)).status,'accepted');assert.equal((await state(f)).payment_state,'review');
   assert.equal((await db.query('select count(*)::int n from sitting_checkout_refusal_closures where attempt_id=$1',[f.a.saved.id])).rows[0].n,0);
   assert.equal(await close(f),'closed');
  });
 }finally{await db.close();}
});
