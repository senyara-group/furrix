import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID as uuid } from 'node:crypto';
import { meetingsFixture } from './meetings-fixture.mjs';

test('retrait avant paiement : autorisation, reprise et coordination Stripe',async t=>{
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
 const prepare=(f,action='withdraw',actor=f.o,sid=f.os)=>server('select prepare_sitting_checkout_cancellation($1,$2,$3,$4) result',[f.r.id,actor,sid,action]).then(r=>r[0].result);
 const finish=(f,c,outcome='expired',claim=c.claim)=>server('select finish_sitting_checkout_cancellation($1,$2,$3) result',[f.a.saved.id,claim,outcome]).then(r=>r[0].result);
 const record=f=>server('select record_sitting_payment($1) result',[JSON.stringify(f.receipt)]).then(r=>r[0].result);
 const state=async f=>(await db.query('select r.status,r.paid_at,a.payment_state,c.result,c.claim from sitting_requests r join sitting_payment_attempts a on a.sitting_id=r.id left join sitting_checkout_cancellations c on c.attempt_id=a.id where r.id=$1',[f.r.id])).rows[0];
 try {
  await t.test('registre, fonctions de coordination et cœur du récepteur non accessibles aux clients',async()=>{
   for(const role of ['anon','authenticated']){
    await assert.rejects(as(role,null,'select * from sitting_checkout_cancellations'),/permission denied/);
    await assert.rejects(as(role,null,'select prepare_sitting_checkout_cancellation($1,$2,$3,$4)',[uuid(),uuid(),uuid(),'withdraw']),/permission denied/);
    await assert.rejects(as(role,null,'select finish_sitting_checkout_cancellation($1,$2,$3)',[uuid(),uuid(),'expired']),/permission denied/);
    await assert.rejects(as(role,null,'select release_sitting_checkout_cancellation($1,$2)',[uuid(),uuid()]),/permission denied/);
   }
   await assert.rejects(server("select record_sitting_payment_core('{}')"),/permission denied/);
   await assert.rejects(server('delete from sitting_checkout_cancellations'),/permission denied/);
   assert.equal((await db.query("select relrowsecurity from pg_class where oid='public.sitting_checkout_cancellations'::regclass")).rows[0].relrowsecurity,true);
   const funcs=(await db.query("select proconfig from pg_proc where proname in('prepare_sitting_checkout_cancellation','finish_sitting_checkout_cancellation','release_sitting_checkout_cancellation','record_sitting_payment')")).rows;
   assert.equal(funcs.length,4);assert.ok(funcs.every(f=>f.proconfig.includes('search_path=""')));
  });
  await t.test('propriétaire pour retirer, gardien pour refuser, session courante obligatoire',async()=>{
   const f=await fixture();
   await assert.rejects(prepare(f,'decline'),/Action non autorisée/);
   await assert.rejects(prepare(f,'withdraw',f.s,f.ss),/Action non autorisée/);
   await assert.rejects(prepare(f,'withdraw',f.o,f.ss),/Session terminée/);
   await assert.rejects(prepare(f,'cancel'),/Action invalide/);
   await db.query('update private_beta_members set active=false where user_id=$1',[f.o]);
   await assert.rejects(prepare(f),/Accès refusé/);
  });
  await t.test('réserver sans changer la garde et bloquer toute nouvelle ouverture Checkout',async()=>{
   const f=await fixture(),c=await prepare(f);assert.equal(c.status,'prepared');assert.deepEqual(c.saved,f.a.saved);assert.equal(c.session,f.session);
   const before=await state(f);assert.equal(before.status,'accepted');assert.equal(before.result,'pending');
   await assert.rejects(server('select prepare_sitting_checkout($1,$2,$3,1250,3600)',[f.r.id,f.o,f.os]),/Annulation en cours/);
   await assert.rejects(server('select attach_sitting_checkout($1,$2)',[f.a.saved.id,f.session]),/Annulation en cours/);
   await assert.rejects(as('authenticated',f.o,"select update_sitting_request($1,'withdraw')",[f.r.id]),e=>e.code==='P7101'&&/Paiement à rapprocher/.test(e.message));
   for(const user of [f.o,f.s]){
    const rows=await as('authenticated',user,'select * from list_my_sittings($1)',[f.r.id]);
    assert.equal(rows[0].cancellation_status,'pending');assert.equal(rows[0].cancellation_action,'withdraw');
    assert.equal('stripe_session_id' in rows[0],false);assert.equal('claim' in rows[0],false);
   }
   const outsider=await fixture();
   assert.equal((await as('authenticated',outsider.o,'select * from list_my_sittings($1)',[f.r.id])).length,0);
  });
  await t.test('reprise du même retrait et protection contre un ancien jeton de bail',async()=>{
   const f=await fixture(),first=await prepare(f);
   await server('select release_sitting_checkout_cancellation($1,$2)',[f.a.saved.id,uuid()]);await assert.rejects(prepare(f),/Préparation en cours/);
   await server('select release_sitting_checkout_cancellation($1,$2)',[f.a.saved.id,first.claim]);
   const next=await prepare(f);assert.deepEqual(next.saved,first.saved);assert.notEqual(next.claim,first.claim);
   assert.equal(await finish(f,first,'expired'),'stale');assert.equal((await state(f)).status,'accepted');
   await server('select release_sitting_checkout_cancellation($1,$2)',[f.a.saved.id,first.claim]);await assert.rejects(prepare(f),/Préparation en cours/);
   assert.equal(await finish(f,next),'done');assert.equal((await state(f)).status,'withdrawn');
   assert.deepEqual(await prepare(f),{status:'done'});assert.equal(await finish(f,next),'done');
   assert.deepEqual((await db.query("select user_id,other_id from app_notifications where target_id=$1 and kind='sitting_withdrawn'",[f.r.id])).rows,[{user_id:f.s,other_id:f.o}]);
  });
  await t.test('fermeture Stripe prouvée : refus du gardien avec conservation de l’historique',async()=>{
   const f=await fixture(),c=await prepare(f,'decline',f.s,f.ss);assert.equal(await finish(f,c),'done');
   const row=await state(f);assert.equal(row.status,'declined');assert.equal(row.payment_state,'expired');assert.equal(row.paid_at,null);
   assert.deepEqual((await db.query("select user_id,other_id from app_notifications where target_id=$1 and kind='sitting_declined'",[f.r.id])).rows,[{user_id:f.o,other_id:f.s}]);
   assert.equal((await db.query('select count(*)::int n from sitting_payment_attempts where id=$1',[f.a.saved.id])).rows[0].n,1);
  });
  await t.test('une création Checkout encore sous bail empêche de lancer une expiration concurrente',async()=>{
   const f=await fixture();await db.query("update sitting_payment_attempts set claim=gen_random_uuid(),lease_until=clock_timestamp()+interval '2 minutes' where id=$1",[f.a.saved.id]);
   await assert.rejects(prepare(f),/Préparation en cours/);assert.equal((await state(f)).result,null);
  });
  for(const outcome of ['payment_detected','in_progress','reconciliation_required'])await t.test(outcome+' : conserver la garde et imposer une vérification',async()=>{
   const f=await fixture(),c=await prepare(f);assert.equal(await finish(f,c,outcome),'review');
   const row=await state(f);assert.equal(row.status,'accepted');assert.equal(row.payment_state,'review');assert.equal(row.paid_at,null);
   assert.deepEqual(await prepare(f),{status:'review'});
  });
  await t.test('session inconnue : même un résultat expired ne peut pas retirer la garde',async()=>{
   const f=await fixture(false),c=await prepare(f);assert.equal(c.session,null);assert.equal(await finish(f,c),'review');assert.equal((await state(f)).status,'accepted');
  });
  await t.test('paiement arrivé après réservation du retrait : pas de confirmation ni retrait automatique',async()=>{
   const f=await fixture(),c=await prepare(f);assert.equal(await record(f),'review');
   assert.equal(await finish(f,c),'review');assert.equal((await state(f)).status,'accepted');assert.equal((await state(f)).paid_at,null);
  });
  await t.test('paiement confirmé avant retrait : annulation payée refusée',async()=>{
   const f=await fixture();assert.equal(await record(f),'paid');await assert.rejects(prepare(f),/Paiement à rapprocher/);assert.equal((await state(f)).status,'confirmed');
  });
  await t.test('échec de modification métier : retour arrière complet et reprise possible',async()=>{
   const f=await fixture(),c=await prepare(f);
   await db.exec("create function fail_cancel_test() returns trigger language plpgsql as $$begin raise exception 'panne métier simulée';end $$;create trigger aaa_fail_cancel before update on sitting_requests for each row execute function fail_cancel_test()");
   await assert.rejects(finish(f,c),/panne métier simulée/);
   const row=await state(f);assert.equal(row.status,'accepted');assert.equal(row.payment_state,'prepared');assert.equal(row.result,'pending');assert.equal(row.claim,c.claim);
   await db.exec('drop trigger aaa_fail_cancel on sitting_requests;drop function fail_cancel_test()');assert.equal(await finish(f,c),'done');
  });
 } finally {await db.close();}
});
