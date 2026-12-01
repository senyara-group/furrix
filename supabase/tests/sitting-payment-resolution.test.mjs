import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID as uuid } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { meetingsFixture } from './meetings-fixture.mjs';

test('résolution opérateur : autorisation, preuve, audit et reprise',async t=>{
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

 const operator=uuid(),operatorSession=uuid();
 const opPrepare=(f,id=uuid(),who=operator,sid=operatorSession)=>server('select prepare_sitting_payment_resolution($1,$2,$3,$4) result',[f.a.saved.id,id,who,sid]).then(r=>r[0].result);
 const opFinish=(op,outcome='expired',claim=op.claim,who=operator,sid=operatorSession)=>server('select finish_sitting_payment_resolution($1,$2,$3,$4,$5) result',[op.id,claim,who,sid,outcome]).then(r=>r[0].result);
 const opRelease=op=>server('select release_sitting_payment_resolution($1,$2,$3,$4)',[op.id,op.claim,operator,operatorSession]);
 const reviewed=async(attach=true,decline=false)=>{const f=await fixture(attach),c=decline?await prepare(f,'decline',f.s,f.ss):await prepare(f);await finish(f,c,'in_progress');return f;};
 try{
  await db.query('insert into auth.users(id) values($1)',[operator]);
  await db.query('insert into auth.sessions(id,user_id) values($1,$2)',[operatorSession,operator]);
  await t.test('aucun opérateur implicite, accès client et écriture directe interdits',async()=>{
   const f=await fixture();await assert.rejects(opPrepare(f),e=>e.code==='42501');
   await db.query('insert into sitting_payment_operators(user_id) values($1)',[operator]);await assert.rejects(opPrepare(f),e=>e.code==='42501');
   for(const role of ['anon','authenticated']){
    for(const table of ['sitting_payment_operators','sitting_payment_resolutions'])await assert.rejects(as(role,operator,'select * from '+table),/permission denied/);
    await assert.rejects(as(role,operator,'select prepare_sitting_payment_resolution($1,$2,$3,$4)',[f.a.saved.id,uuid(),operator,operatorSession]),/permission denied/);
    await assert.rejects(as(role,operator,'select finish_sitting_payment_resolution($1,$2,$3,$4,$5)',[uuid(),uuid(),operator,operatorSession,'expired']),/permission denied/);
    await assert.rejects(as(role,operator,'select release_sitting_payment_resolution($1,$2,$3,$4)',[uuid(),uuid(),operator,operatorSession]),/permission denied/);
   }
   await assert.rejects(server('insert into sitting_payment_operators(user_id,active) values($1,true)',[f.o]),/permission denied/);
   await assert.rejects(server('delete from sitting_payment_resolutions'),/permission denied/);
   await assert.rejects(server('select require_sitting_payment_operator($1,$2)',[operator,operatorSession]),/permission denied/);
   const tables=(await db.query("select relrowsecurity from pg_class where oid in('public.sitting_payment_operators'::regclass,'public.sitting_payment_resolutions'::regclass)")).rows;
   assert.equal(tables.length,2);assert.ok(tables.every(row=>row.relrowsecurity));
   const functions=(await db.query("select proconfig from pg_proc where proname in('require_sitting_payment_operator','prepare_sitting_payment_resolution','finish_sitting_payment_resolution','release_sitting_payment_resolution','guard_checkout_payment_review')")).rows;
   assert.equal(functions.length,5);assert.ok(functions.every(row=>row.proconfig.includes('search_path=""')));
   await db.query('update sitting_payment_operators set active=true where user_id=$1',[operator]);
  });
  await t.test('session courante et bon titulaire obligatoires',async()=>{
   const f=await fixture();await assert.rejects(opPrepare(f,uuid(),f.o,f.os),e=>e.code==='42501');
   await assert.rejects(opPrepare(f,uuid(),operator,f.os),e=>e.code==='42501');
   await db.query("update auth.sessions set not_after=now()-interval '1 minute' where id=$1",[operatorSession]);
   await assert.rejects(opPrepare(f),e=>e.code==='42501');await db.query('update auth.sessions set not_after=null where id=$1',[operatorSession]);
  });
  await t.test('clôture du retrait seulement après expiration prouvée, audit et notifications sans doublon',async()=>{
   const f=await reviewed(),op=await opPrepare(f);assert.equal(op.status,'prepared');assert.deepEqual(op.saved,f.a.saved);assert.equal(op.session,f.session);assert.equal(op.can_expire,true);
   assert.equal(await opFinish(op),'done');assert.equal((await state(f)).status,'withdrawn');assert.equal((await state(f)).payment_state,'expired');
   const audit=(await server('select * from sitting_payment_resolutions where id=$1',[op.id]))[0];assert.equal(audit.operator_id,operator);assert.equal(audit.state,'done');assert.equal(audit.outcome,'expired');assert.equal(audit.claim,null);assert.ok(audit.finished_at);
   assert.equal(await opFinish(op),'done');assert.deepEqual(await opPrepare(f,op.id),{status:'done'});
   assert.deepEqual((await server('select * from sitting_payment_resolutions where id=$1',[op.id]))[0],audit);
   await db.exec(await readFile(new URL('../checks/sitting-payment-resolution-history.sql',import.meta.url),'utf8'));
   assert.equal((await db.query("select count(*)::int n from app_notifications where target_id=$1 and kind='sitting_withdrawn'",[f.r.id])).rows[0].n,1);
  });
  await t.test('le refus garde son auteur et son action d’origine',async()=>{
   const f=await reviewed(true,true),op=await opPrepare(f);assert.equal(await opFinish(op),'done');assert.equal((await state(f)).status,'declined');
   assert.equal((await db.query('select actor_id,action from sitting_checkout_cancellations where attempt_id=$1',[f.a.saved.id])).rows[0].actor_id,f.s);
  });
  for(const outcome of ['open','payment_detected','in_progress','reconciliation_required'])await t.test(outcome+' : intervention tracée mais garde conservée',async()=>{
   const f=await reviewed(),op=await opPrepare(f);assert.equal(await opFinish(op,outcome),'held');assert.equal((await state(f)).status,'accepted');assert.equal((await state(f)).payment_state,'review');
   const audit=(await server('select state,outcome from sitting_payment_resolutions where id=$1',[op.id]))[0];assert.deepEqual(audit,{state:'held',outcome});assert.deepEqual(await opPrepare(f,op.id),{status:'held'});
  });
  await t.test('sans intention préalable ou sans session connue : aucune clôture même si expired est envoyé',async()=>{
   const f=await fixture(),op=await opPrepare(f);assert.equal(op.can_expire,false);assert.equal(await opFinish(op),'held');assert.equal((await state(f)).status,'accepted');
   const unknown=await reviewed(false),other=await opPrepare(unknown);assert.equal(other.session,null);assert.equal(await opFinish(other),'held');assert.equal((await state(unknown)).status,'accepted');
  });
  await t.test('baux actifs et anciens jetons : un seul traitement courant',async()=>{
   const f=await fixture(),c=await prepare(f);await assert.rejects(opPrepare(f),e=>e.code==='55P03');await finish(f,c,'in_progress');
   const first=await opPrepare(f);await assert.rejects(opPrepare(f),e=>e.code==='55P03');await opRelease({...first,claim:uuid()});await assert.rejects(opPrepare(f),e=>e.code==='55P03');
   await opRelease(first);const next=await opPrepare(f,first.id);assert.notEqual(first.claim,next.claim);assert.equal(await opFinish(first),'stale');assert.equal(await opFinish(next),'done');
  });
  await t.test('alerte sans intention de retrait : garder la demande et interdire un ancien lien payable',async()=>{
   const f=await fixture(),op=await opPrepare(f);assert.equal(await opFinish(op,'payment_detected'),'held');
   assert.equal((await state(f)).status,'accepted');assert.equal((await state(f)).payment_state,'review');
   await assert.rejects(server('select prepare_sitting_checkout($1,$2,$3,1250,3600)',[f.r.id,f.o,f.os]),e=>e.code==='55000');
   await assert.rejects(server('select attach_sitting_checkout($1,$2)',[f.a.saved.id,f.session]),e=>e.code==='55000');
  });
  await t.test('reprise après bail expiré : historique ancien conservé et nouveau jeton',async()=>{
   const f=await reviewed(),old=await opPrepare(f);await db.query("update sitting_payment_resolutions set lease_until=now()-interval '1 minute' where id=$1",[old.id]);
   assert.equal(await opFinish(old),'stale');const next=await opPrepare(f);assert.equal((await server('select outcome from sitting_payment_resolutions where id=$1',[old.id]))[0].outcome,'interrupted');
   assert.equal(await opFinish(old),'held');assert.equal(await opFinish(next),'done');
  });
  await t.test('révocation après lecture Stripe : pas de fin ni de libération par l’opérateur révoqué',async()=>{
   const f=await reviewed(),op=await opPrepare(f);await db.query('update sitting_payment_operators set active=false where user_id=$1',[operator]);
   await assert.rejects(opFinish(op),e=>e.code==='42501');await assert.rejects(opRelease(op),e=>e.code==='42501');assert.equal((await state(f)).status,'accepted');
   await db.query('update sitting_payment_operators set active=true where user_id=$1',[operator]);assert.equal(await opFinish(op),'done');
  });
  await t.test('référence réutilisée sur une autre tentative interdite',async()=>{
   const f=await reviewed(),op=await opPrepare(f),other=await reviewed();await assert.rejects(opPrepare(other,op.id),e=>e.code==='42501');
  });
  await t.test('signal de paiement concurrent : ne pas effacer l’alerte, même avec expired',async()=>{
   const f=await reviewed(),op=await opPrepare(f);assert.equal(await record(f),'review');assert.equal(await opFinish(op),'held');assert.equal((await state(f)).status,'accepted');assert.equal((await state(f)).payment_state,'review');
  });
  await t.test('signal payé tardif après clôture : le rejeu ne prétend pas résoudre la nouvelle alerte',async()=>{
   const f=await reviewed(),op=await opPrepare(f);assert.equal(await opFinish(op),'done');assert.equal(await record(f),'review');
   assert.equal(await opFinish(op),'held');assert.deepEqual(await opPrepare(f,op.id),{status:'held'});assert.equal((await state(f)).status,'withdrawn');assert.equal((await state(f)).payment_state,'review');
   assert.equal((await server('select state from sitting_payment_resolutions where id=$1',[op.id]))[0].state,'done');
  });
  await t.test('panne métier : annulation transactionnelle complète, intervention rejouable',async()=>{
   const f=await reviewed(),op=await opPrepare(f);await db.exec("create function fail_resolution_test() returns trigger language plpgsql as $$begin raise exception 'panne simulée';end $$;create trigger aaa_fail_resolution before update on sitting_requests for each row execute function fail_resolution_test()");
   await assert.rejects(opFinish(op),/panne simulée/);assert.equal((await state(f)).status,'accepted');assert.equal((await state(f)).payment_state,'review');assert.equal((await server('select state from sitting_payment_resolutions where id=$1',[op.id]))[0].state,'pending');
   await db.exec('drop trigger aaa_fail_resolution on sitting_requests;drop function fail_resolution_test()');assert.equal(await opFinish(op),'done');
  });
 }finally{await db.close();}
});
