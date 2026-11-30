import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID as uuid } from 'node:crypto';
import { meetingsFixture } from './meetings-fixture.mjs';

test('paiements : confirmation atomique et événements dédupliqués',async t=>{
 const db=await meetingsFixture();
 const as=async(role,user,sql,args=[])=>{await db.exec('set role '+role);try{await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user??'']);return(await db.query(sql,args)).rows;}finally{await db.exec('reset role;reset request.jwt.claim.sub');}};
 const server=(sql,args=[])=>as('service_role',null,sql,args);
 const record=receipt=>server('select record_sitting_payment($1) result',[JSON.stringify(receipt)]).then(r=>r[0].result);
 const fixture=async(attach=true)=>{
  const o=uuid(),s=uuid(),p=uuid(),sid=uuid(),account='acct_'+s.replaceAll('-','');
  await db.query('insert into auth.users(id) values($1),($2)',[o,s]);
  await db.query("insert into private_beta_members(user_id,expires_at,accepted_at,notice_version,declared_adult) values($1,null,now(),'2026-11-17',true),($2,null,now(),'2026-11-17',true)",[o,s]);
  await db.query('insert into auth.sessions(id,user_id) values($1,$2)',[sid,o]);
  await db.query("insert into pets(id,owner_id,name,species) values($1,$2,'Animal fictif','chien')",[p,o]);
  await as('authenticated',s,"select save_sitter_profile('particulier','Présentation fictive suffisamment longue.','Lille',50,3,array['chien'],20,'jardin_clos',$1,true)",[JSON.stringify([{service:'visite',price_cents:1001}])]);
  await db.query("insert into sitter_stripe_accounts(user_id,platform_id,stripe_account_id) values($1,'acct_1UfdgzLRlPFxqD3K',$2)",[s,account]);
  const r=(await as('authenticated',o,"select * from create_sitting_request($1,$2,'visite',now()+interval '2 days',now()+interval '3 days',null,$3)",[s,p,uuid()]))[0];
  await as('authenticated',s,"select update_sitting_request($1,'accept')",[r.id]);
  const a=(await server('select prepare_sitting_checkout($1,$2,$3,1234,3600) result',[r.id,o,sid]))[0].result;
  const id=a.saved.id,amount=a.saved.request.units*1001;
  const receipt={event:'evt_'+uuid().replaceAll('-',''),type:'checkout.session.completed',account,created:a.saved.prepared_at,
   attempt:id,reference:id,session:'cs_test_'+id.replaceAll('-',''),livemode:false,mode:'payment',currency:'eur',amount,
   expires:a.saved.expires_at,session_status:'complete',payment_status:'paid',paid_event:true,charge_ok:true,intent:'pi_'+id.replaceAll('-',''),
   intent_status:'succeeded',intent_livemode:false,intent_currency:'eur',intent_amount:amount,received:amount,
   fee:Math.floor((amount*1234+5000)/10000),intent_attempt:id};
  if(attach)await server('select attach_sitting_checkout($1,$2)',[id,receipt.session]);
  return {o,s,r,id,receipt};
 };
 const state=async f=>(await db.query('select r.status,r.paid_at,a.payment_state,a.stripe_session_id from sitting_requests r join sitting_payment_attempts a on a.sitting_id=r.id where a.id=$1',[f.id])).rows[0];
 try {
  await t.test('registre et fonction interdits aux clients ; RLS et search_path présents',async()=>{
   for(const role of ['anon','authenticated']){
    await assert.rejects(as(role,null,'select * from sitting_payment_events'),/permission denied/);
    await assert.rejects(as(role,null,"select record_sitting_payment('{}')"),/permission denied/);
   }
   await assert.rejects(server('delete from sitting_payment_events'),/permission denied/);
   assert.equal((await db.query("select relrowsecurity from pg_class where oid='public.sitting_payment_events'::regclass")).rows[0].relrowsecurity,true);
   assert.deepEqual((await db.query("select proconfig from pg_proc where proname='record_sitting_payment'")).rows[0].proconfig,['search_path=""']);
  });
  await t.test('paiement reçu avant attach : attendre notre session vérifiée, puis confirmer une fois',async()=>{
   const f=await fixture(false);await assert.rejects(record(f.receipt),/Session Stripe non rattachée/);
   assert.equal((await state(f)).status,'accepted');assert.equal((await state(f)).paid_at,null);
   await server('select attach_sitting_checkout($1,$2)',[f.id,f.receipt.session]);
   assert.equal(await record(f.receipt),'paid');
   const row=await state(f);assert.equal(row.status,'confirmed');assert.equal(row.payment_state,'paid');assert.equal(row.stripe_session_id,f.receipt.session);
   assert.equal(row.paid_at.getTime(),f.receipt.created*1000);
   await server('select attach_sitting_checkout($1,$2)',[f.id,f.receipt.session]);
   const before=(await db.query('select updated_at from sitting_requests where id=$1',[f.r.id])).rows[0].updated_at;
   assert.equal(await record(f.receipt),'duplicate');
   assert.equal(await record({...f.receipt,event:'evt_'+uuid().replaceAll('-','')}),'duplicate');
   assert.equal((await db.query('select updated_at from sitting_requests where id=$1',[f.r.id])).rows[0].updated_at.getTime(),before.getTime());
  });
  await t.test('ni corps de retour ni service privilégié ne peuvent confirmer sans paiement enregistré',async()=>{
   const f=await fixture();await assert.rejects(db.query("update sitting_requests set status='confirmed',paid_at=now() where id=$1",[f.r.id]),/Paiement à rapprocher/);
  });
  for(const [name,patch] of Object.entries({montant:{amount:1},devise:{currency:'usd'},commission:{fee:999},reference:{reference:uuid()},
   mode_live:{livemode:true},intent_non_paye:{intent_status:'processing'},intent_live:{intent_livemode:true},montant_recu:{received:0},
   metadata_intent:{intent_attempt:uuid()},expiration:{expires:1},intent_absent:{intent:null},champ_manquant:{fee:null},charge_remboursee_ou_invalide:{charge_ok:false}})) {
   await t.test('incohérence '+name+' : vérification requise, garde non confirmée',async()=>{
    const f=await fixture();assert.equal(await record({...f.receipt,...patch}),'review');
    assert.equal((await state(f)).status,'accepted');assert.equal((await state(f)).paid_at,null);
    assert.equal((await state(f)).payment_state,'review');
    // Une anomalie déjà signalée ne disparaît pas à la réception d'un autre événement.
    assert.equal(await record({...f.receipt,event:'evt_'+uuid().replaceAll('-','')}),'review');
   });
  }
  await t.test('mauvais compte Connect : ignoré sans écrire ni confirmer',async()=>{
   const f=await fixture();assert.equal(await record({...f.receipt,account:'acct_other'}),'ignored');
   assert.equal((await state(f)).payment_state,'prepared');
   assert.equal((await db.query('select count(*)::int n from sitting_payment_events where attempt_id=$1',[f.id])).rows[0].n,0);
  });
  await t.test('session terminée sans paiement : attendre, sans confirmer',async()=>{
   const f=await fixture();assert.equal(await record({...f.receipt,payment_status:'unpaid',intent_status:'processing'}),'pending');
   assert.equal((await state(f)).status,'accepted');
   const g=await fixture();assert.equal(await record({...g.receipt,paid_event:false}),'pending');
   assert.equal((await state(g)).status,'accepted');
  });
  await t.test('expiration puis succès antérieur livré en retard : état courant payé prioritaire',async()=>{
   const f=await fixture(),now=Math.floor(Date.now()/1000);
   await db.query('update sitting_payment_attempts set prepared_at=$1,expires_at=$2 where id=$3',[now-3601,now-1,f.id]);
   const expired={...f.receipt,event:'evt_'+uuid().replaceAll('-',''),created:now,expires:now-1,type:'checkout.session.expired',session_status:'expired',payment_status:'unpaid',intent_status:'canceled'};
   assert.equal(await record(expired),'expired');assert.equal((await state(f)).status,'accepted');
   const paid={...f.receipt,created:now-10,expires:now-1};assert.equal(await record(paid),'paid');
   assert.equal(await record({...expired,event:'evt_'+uuid().replaceAll('-','')}),'duplicate');
   assert.equal((await state(f)).status,'confirmed');assert.equal((await state(f)).payment_state,'paid');
  });
  await t.test('paiement tardif au-delà du délai : vérification, sans confirmation',async()=>{
   const f=await fixture(),now=Math.floor(Date.now()/1000);
   await db.query('update sitting_payment_attempts set prepared_at=$1,expires_at=$2 where id=$3',[now-3601,now-1,f.id]);
   assert.equal(await record({...f.receipt,created:now,expires:now-1}),'review');assert.equal((await state(f)).status,'accepted');
  });
  await t.test('bêta retirée ou calendrier devenu indisponible : ne pas promettre la garde',async()=>{
   const f=await fixture();await db.query('update private_beta_members set active=false where user_id=$1',[f.s]);
   assert.equal(await record(f.receipt),'review');
   const g=await fixture();await db.query('update sitter_profiles set active=false where user_id=$1',[g.s]);
   assert.equal(await record(g.receipt),'review');
  });
  await t.test('un PaymentIntent ne confirme pas deux gardes',async()=>{
   const f=await fixture(),g=await fixture();assert.equal(await record(f.receipt),'paid');
   assert.equal(await record({...g.receipt,intent:f.receipt.intent}),'review');assert.equal((await state(g)).status,'accepted');
  });
  await t.test('échec de journalisation : tout est annulé, puis le rejeu réussit',async()=>{
   const f=await fixture();await db.exec("create function fail_payment_event() returns trigger language plpgsql as $$begin raise exception 'panne simulée';end $$;create trigger fail_payment_event before insert on sitting_payment_events for each row execute function fail_payment_event()");
   await assert.rejects(record(f.receipt),/panne simulée/);
   assert.deepEqual(await state(f),{status:'accepted',paid_at:null,payment_state:'prepared',stripe_session_id:f.receipt.session});
   await db.exec('drop trigger fail_payment_event on sitting_payment_events;drop function fail_payment_event()');
   assert.equal(await record(f.receipt),'paid');
  });
 } finally {await db.close();}
});
