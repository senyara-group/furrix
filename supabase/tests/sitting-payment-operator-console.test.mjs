import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID as uuid } from 'node:crypto';
import { meetingsFixture } from './meetings-fixture.mjs';

test('espace opérateur des paiements : lecture réservée, sans écriture ni donnée privée',async t=>{
 const db=await meetingsFixture();
 const owner=uuid(),sitter=uuid(),operator=uuid(),session=uuid(),other=uuid(),otherSession=uuid();
 const as=async(role,user,sid,sql,args=[])=>{
  await db.exec('set role '+role);
  try{
   await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user??'']);
   await db.query("select set_config('request.jwt.claims',$1,false)",[user?JSON.stringify({sub:user,role,session_id:sid}):'']);
   return(await db.query(sql,args)).rows;
  }finally{await db.exec("reset role;reset request.jwt.claim.sub;reset request.jwt.claims");}
 };
 const op=(sql,args=[],user=operator,sid=session)=>as('authenticated',user,sid,sql,args);
 const now=Math.floor(Date.now()/1000);
 const fixture=async({state='prepared',hasSession=true,age=0,expired=false,cancel=null,status='accepted'}={})=>{
  const pet=uuid(),sitting=uuid(),attempt=uuid(),at=now-age;
  await db.query("insert into pets(id,owner_id,name,species) values($1,$2,'Animal fictif','chien')",[pet,owner]);
  await db.query("insert into sitting_requests(id,owner_id,sitter_id,pet_id,service,starts_at,ends_at,units,unit_price_cents,status,request_id,paid_at) values($1,$2,$3,$4,'visite',now()+interval '2 days',now()+interval '3 days',2,2000,$5,$1,case when $5='confirmed' then now() end)",[sitting,owner,sitter,pet,status]);
  await db.query(`insert into sitting_payment_attempts(id,sitting_id,owner_id,sitter_id,stripe_account,units,unit_price_cents,amount_cents,commission_basis_points,application_fee_cents,starts_at,prepared_at,expires_at,stripe_session_id,payment_state,payment_intent_id,paid_at)
   values($1,$2,$3,$4,'acct_guard',2,2000,4000,1250,500,now()+interval '2 days',$5,$6,$7,$8,$9,$10)`,[attempt,sitting,owner,sitter,at,expired?at+1800:at+86400,hasSession?'cs_test_'+attempt.replaceAll('-',''):null,state,state==='paid'?'pi_'+attempt.replaceAll('-',''):null,state==='paid'?new Date().toISOString():null]);
  if(cancel)await db.query("insert into sitting_checkout_cancellations(attempt_id,actor_id,action,result) values($1,$2,'withdraw',$3)",[attempt,owner,cancel]);
  return {attempt,sitting};
 };
 try{
  await db.query('insert into auth.users(id) values($1),($2),($3),($4)',[owner,sitter,operator,other]);
  await db.query('insert into auth.sessions(id,user_id) values($1,$2),($3,$4)',[session,operator,otherSession,other]);
  const review=await fixture({state:'review'});
  const unknown=await fixture({hasSession:false,age:24*3600});
  await fixture();

  await t.test('aucun accès sans rôle opérateur actif, même connecté',async()=>{
   assert.equal((await op('select is_sitting_payment_operator() ok',[],other,otherSession))[0].ok,false);
   await assert.rejects(op('select * from operator_sitting_payment_reviews()',[],other,otherSession),e=>e.code==='42501');
   await assert.rejects(op('select operator_sitting_payment_dossier($1)',[review.attempt],other,otherSession),e=>e.code==='42501');
   await db.query('insert into sitting_payment_operators(user_id,active) values($1,false)',[operator]);
   assert.equal((await op('select is_sitting_payment_operator() ok'))[0].ok,false);
   await assert.rejects(op('select * from operator_sitting_payment_reviews()'),e=>e.code==='42501');
   await db.query('update sitting_payment_operators set active=true where user_id=$1',[operator]);
   assert.equal((await op('select is_sitting_payment_operator() ok'))[0].ok,true);
  });

  await t.test('session absente, autre session ou session expirée : refusées',async()=>{
   assert.equal((await op('select is_sitting_payment_operator() ok',[],operator,null))[0].ok,false);
   assert.equal((await op('select is_sitting_payment_operator() ok',[],operator,otherSession))[0].ok,false);
   assert.equal((await op('select is_sitting_payment_operator() ok',[],operator,'pas-un-uuid'))[0].ok,false);
   await db.query("update auth.sessions set not_after=now()-interval '1 minute' where id=$1",[session]);
   await assert.rejects(op('select * from operator_sitting_payment_reviews()'),e=>e.code==='42501');
   await db.query('update auth.sessions set not_after=null where id=$1',[session]);
  });

  await t.test('anonyme et rôle serveur sans droit direct sur ces lectures',async()=>{
   for(const fn of ['is_sitting_payment_operator()','operator_sitting_payment_reviews()',`operator_sitting_payment_dossier('${review.attempt}')`])
    await assert.rejects(as('anon',null,null,'select * from '+fn),/permission denied/);
   await assert.rejects(as('authenticated',operator,session,'select sitting_payment_operator_session()'),/permission denied/);
   const f=(await db.query("select proname,prosecdef,proconfig from pg_proc where proname in('is_sitting_payment_operator','operator_sitting_payment_reviews','operator_sitting_payment_dossier','sitting_payment_operator_session')")).rows;
   assert.equal(f.length,4);assert.ok(f.every(x=>x.proconfig.includes('search_path=""')));
  });

  await t.test('liste : mêmes motifs que la liste serveur, avec le contexte de la garde',async()=>{
   const rows=await op('select * from operator_sitting_payment_reviews()');
   assert.deepEqual(rows.map(r=>[r.attempt_id,r.reason]).sort(),[[review.attempt,'review_required'],[unknown.attempt,'creation_unknown']].sort());
   const row=rows.find(r=>r.attempt_id===review.attempt);
   assert.equal(row.sitting_status,'accepted');assert.equal(row.service,'visite');assert.equal(row.amount_cents,4000);assert.equal(row.resolution_busy,false);
   const keys=Object.keys(row).join(',');
   for(const forbidden of ['stripe','owner','sitter','name','message','claim','account'])assert.equal(keys.includes(forbidden),false,forbidden);
  });

  await t.test('dossier : chronologie sans identifiant Stripe, nom ni message',async()=>{
   await db.query("insert into sitting_payment_events(event_id,attempt_id,stripe_account,event_type,result) values('evt_fictif',$1,'acct_guard','checkout.session.expired','expired')",[review.attempt]);
   const d=(await op('select operator_sitting_payment_dossier($1) d',[review.attempt]))[0].d;
   assert.equal(d.reason,'review_required');assert.equal(d.amount_cents,4000);assert.equal(d.application_fee_cents,500);
   assert.equal(d.has_session,true);assert.equal(d.sitting.status,'accepted');
   assert.deepEqual(d.events.map(e=>[e.type,e.result]),[['checkout.session.expired','expired']]);
   const text=JSON.stringify(d);
   for(const forbidden of ['cs_test_','acct_','evt_','Animal fictif',owner,sitter])assert.equal(text.includes(forbidden),false,forbidden);
   await assert.rejects(op('select operator_sitting_payment_dossier($1)',[uuid()]),e=>e.code==='22023');
   const dn=(await op('select operator_sitting_payment_dossier($1) d',[unknown.attempt]))[0].d;
   assert.equal(dn.reason,'creation_unknown');assert.equal(dn.has_session,false);
  });

  await t.test('intervention en cours : signalée dans la liste et le dossier, lecture sans prise de bail',async()=>{
   await db.query("insert into sitting_payment_resolutions(id,attempt_id,operator_id,claim,lease_until) values($1,$2,$3,$4,now()+interval '2 minutes')",[uuid(),review.attempt,operator,uuid()]);
   const row=(await op('select * from operator_sitting_payment_reviews()')).find(r=>r.attempt_id===review.attempt);
   assert.equal(row.resolution_busy,true);
   const d=(await op('select operator_sitting_payment_dossier($1) d',[review.attempt]))[0].d;
   assert.equal(d.resolutions.length,1);assert.equal(d.resolutions[0].busy,true);assert.equal(d.resolutions[0].state,'pending');
   assert.equal((await db.query("select count(*)::int n from sitting_payment_resolutions where attempt_id=$1",[review.attempt])).rows[0].n,1);
   await db.query('delete from sitting_payment_resolutions where attempt_id=$1',[review.attempt]);
  });

  await t.test('un dossier sans problème s\'ouvre sans motif ; aucune écriture',async()=>{
   const ok=await fixture({state:'paid',status:'confirmed'});
   const before=(await db.query('select jsonb_agg(to_jsonb(a) order by a.id) d from sitting_payment_attempts a')).rows[0].d;
   const d=(await op('select operator_sitting_payment_dossier($1) d',[ok.attempt]))[0].d;
   assert.equal(d.reason,null);
   await op('select * from operator_sitting_payment_reviews()');
   assert.deepEqual((await db.query('select jsonb_agg(to_jsonb(a) order by a.id) d from sitting_payment_attempts a')).rows[0].d,before);
   assert.equal((await db.query('select count(*)::int n from sitting_payment_resolutions')).rows[0].n,0);
  });
 }finally{await db.close();}
});
