import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID as uuid } from 'node:crypto';
import { meetingsFixture } from './meetings-fixture.mjs';

test('signalements de paiement : projection minimale, autorisation et pagination en lecture seule',async t=>{
 const db=await meetingsFixture();
 const owner=uuid(),sitter=uuid(),operator=uuid(),session=uuid(),other=uuid(),otherSession=uuid();
 const as=async(role,user,sid,sql,args=[])=>{
  await db.exec('set role '+role);
  try{
   await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user??'']);
   await db.query("select set_config('request.jwt.claims',$1,false)",[user?JSON.stringify({sub:user,role,session_id:sid}):'']);
   return (await db.query(sql,args)).rows;
  }finally{await db.exec("reset role;reset request.jwt.claim.sub;reset request.jwt.claims");}
 };
 const rpc='select * from operator_sitting_payment_report_inbox';
 const op=(sql=rpc+'()',args=[],user=operator,sid=session)=>as('authenticated',user,sid,sql,args);
 const now=Math.floor(Date.now()/1000);
 const fixture=async({state='paid',category='paiement',status='open'}={})=>{
  const pet=uuid(),sitting=uuid(),attempt=state===null?null:uuid();
  await db.query("insert into pets(id,owner_id,name,species) values($1,$2,'Animal fictif','chien')",[pet,owner]);
  await db.query("insert into sitting_requests(id,owner_id,sitter_id,pet_id,service,starts_at,ends_at,units,unit_price_cents,status,request_id,paid_at) values($1,$2,$3,$4,'visite',now()+interval '2 days',now()+interval '3 days',2,2000,$5,$1,case when $5='confirmed' then now() end)",[sitting,owner,sitter,pet,state==='paid'?'confirmed':'accepted']);
  if(attempt)await db.query(`insert into sitting_payment_attempts(id,sitting_id,owner_id,sitter_id,stripe_account,units,unit_price_cents,amount_cents,commission_basis_points,application_fee_cents,starts_at,prepared_at,expires_at,stripe_session_id,payment_state,payment_intent_id,paid_at)
  values($1,$2,$3,$4,'acct_guard',2,2000,4000,1250,500,now()+interval '2 days',$5,$6,$7,$8,$9,$10)`,[attempt,sitting,owner,sitter,now,now+86400,'cs_test_'+attempt.replaceAll('-',''),state,state==='paid'?'pi_'+attempt.replaceAll('-',''):null,state==='paid'?new Date().toISOString():null]);
  const [{id}]=(await db.query("insert into sitting_reports(sitting_id,reporter_id,category,details,status) values($1,$2,$3,'Contenu privé du déclarant',$4) returning id",[sitting,owner,category,status])).rows;
  return {id,sitting,attempt};
 };
 try{
  await db.query('insert into auth.users(id) values($1),($2),($3),($4)',[owner,sitter,operator,other]);
  await db.query('insert into auth.sessions(id,user_id) values($1,$2),($3,$4)',[session,operator,otherSession,other]);
  await db.query('insert into sitting_payment_operators(user_id,active) values($1,false)',[operator]);
  const paid=await fixture(),review=await fixture({state:'review',status:'reviewing'}),missing=await fixture({state:null});
  await fixture({status:'closed'});await fixture({category:'sante'});
  await t.test('refuse toute session non autorisée, anonyme ou rôle serveur',async()=>{
   await assert.rejects(op(),e=>e.code==='42501');
   await db.query('update sitting_payment_operators set active=true where user_id=$1',[operator]);
   await assert.rejects(op(rpc+'()',[],other,otherSession),e=>e.code==='42501');
   await assert.rejects(op(rpc+'()',[],operator,null),e=>e.code==='42501');
   await assert.rejects(op(rpc+'()',[],operator,otherSession),e=>e.code==='42501');
   for(const role of ['anon','service_role'])await assert.rejects(as(role,null,null,rpc+'()'),e=>e.code==='42501');
   await db.query("update auth.sessions set not_after=now()-interval '1 minute' where id=$1",[session]);
   await assert.rejects(op(),e=>e.code==='42501');
   await db.query('update auth.sessions set not_after=null where id=$1',[session]);
  });
  await t.test('inclut aussi les paiements encaissés et absents, exclut les autres motifs et dossiers clos',async()=>{
   const before=(await db.query('select jsonb_agg(to_jsonb(r) order by r.id) reports from sitting_reports r')).rows;
   const beforePayments=(await db.query('select jsonb_agg(to_jsonb(a) order by a.id) payment from sitting_payment_attempts a')).rows;
   const rows=await op();
   assert.deepEqual(rows.map(r=>[r.report_id,r.attempt_id,r.report_status,r.payment_state,r.amount_cents]),[[paid.id,paid.attempt,'open','paid',4000],[review.id,review.attempt,'reviewing','review',4000],[missing.id,null,'open',null,null]]);
   assert.deepEqual(Object.keys(rows[0]).sort(),['report_id','attempt_id','report_status','payment_state','sitting_status','created_at','amount_cents'].sort());
   for(const secret of ['Contenu privé','Animal fictif',owner,sitter,'acct_','cs_test_','pi_'])assert.equal(JSON.stringify(rows).includes(secret),false);
   assert.deepEqual((await db.query('select jsonb_agg(to_jsonb(r) order by r.id) reports from sitting_reports r')).rows,before);
   assert.deepEqual((await db.query('select jsonb_agg(to_jsonb(a) order by a.id) payment from sitting_payment_attempts a')).rows,beforePayments);
  });
  await t.test('pagination bornée et révocation effective à chaque lecture',async()=>{
   assert.deepEqual((await op(rpc+'(1)')).map(r=>r.report_id),[paid.id]);
   assert.deepEqual((await op(rpc+'(1,$1)',[paid.id])).map(r=>r.report_id),[review.id]);
   assert.deepEqual((await op(rpc+'(1,$1)',[review.id])).map(r=>r.report_id),[missing.id]);
   assert.deepEqual(await op(rpc+'(1,$1)',[missing.id]),[]);
   for(const args of ['(0)','(101)','(null)','(1,0)'])await assert.rejects(op(rpc+args),e=>e.code==='22023');
   await db.query('update sitting_payment_operators set active=false where user_id=$1',[operator]);
   await assert.rejects(op(),e=>e.code==='42501');
  });
 }finally{await db.close();}
});
