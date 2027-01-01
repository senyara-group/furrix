import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID as uuid } from 'node:crypto';
import { meetingsFixture } from './meetings-fixture.mjs';

test('rapprochement post-paiement : lien exact, déduplication et historique sans mutation financière',async t=>{
 const db=await meetingsFixture();
 const owner=uuid(),sitter=uuid(),now=Math.floor(Date.now()/1000);
 const fixture=async(paid=true)=>{
  const pet=uuid(),sitting=uuid(),attempt=uuid(),intent='pi_'+attempt.replaceAll('-','');
  await db.query("insert into pets(id,owner_id,name,species) values($1,$2,'Animal fictif','chien')",[pet,owner]);
  await db.query("insert into sitting_requests(id,owner_id,sitter_id,pet_id,service,starts_at,ends_at,units,unit_price_cents,status,request_id,paid_at) values($1,$2,$3,$4,'visite',now()+interval '2 days',now()+interval '3 days',2,2000,$5,$1,case when $5='confirmed' then now() end)",[sitting,owner,sitter,pet,paid?'confirmed':'accepted']);
  await db.query(`insert into sitting_payment_attempts(id,sitting_id,owner_id,sitter_id,stripe_account,units,unit_price_cents,amount_cents,commission_basis_points,application_fee_cents,starts_at,prepared_at,expires_at,stripe_session_id,payment_state,payment_intent_id,paid_at)
  values($1,$2,$3,$4,'acct_guard',2,2000,4000,1250,500,now()+interval '2 days',$5,$6,$7,$8,$9,$10)`,[attempt,sitting,owner,sitter,now-3600,now+3600,'cs_test_'+attempt.replaceAll('-',''),paid?'paid':'prepared',paid?intent:null,paid?new Date().toISOString():null]);
  return {sitting,attempt,intent};
 };
 const rpc=async(r,role='service_role')=>{
  await db.exec('set role '+role);
  try{return (await db.query('select record_sitting_post_payment_observation($1) result',[JSON.stringify(r)])).rows[0].result;}
  finally{await db.exec('reset role');}
 };
 const records=async()=> (await db.query('select * from sitting_post_payment_observations order by event_id')).rows;
 try{
  await db.query('insert into auth.users(id) values($1),($2)',[owner,sitter]);
  const a=await fixture(),b=await fixture(),pending=await fixture(false);
  const event={event:'evt_refund',type:'refund.created',account:'acct_guard',created:now-5,object:'re_test',kind:'refund',status:'pending',currency:'eur',amount:1500,intent:a.intent,charge:'ch_fixture',original_amount:4000,attempt_hint:a.attempt,due_by:null,livemode:false};
  await t.test('aucun droit client, pas de mutation directe service_role',async()=>{
   for(const role of ['anon','authenticated'])await assert.rejects(rpc(event,role),e=>e.code==='42501');
   await db.exec('set role service_role');
   try{await assert.rejects(db.exec("delete from sitting_post_payment_observations"),e=>e.code==='42501');}
   finally{await db.exec('reset role');}
  });
  await t.test('ignore autres paiements, attend si Checkout n’a pas encore lié le PI',async()=>{
   assert.equal(await rpc({...event,intent:'pi_unrelated',attempt_hint:null}),'ignored');
   assert.equal(await rpc({...event,account:'acct_other'}),'ignored');
   assert.equal(await rpc({...event,intent:'pi_unrelated',attempt_hint:a.attempt}),'ignored');
   await assert.rejects(rpc({...event,intent:pending.intent,attempt_hint:pending.attempt}),e=>e.code==='55P03');
   assert.equal((await records()).length,0);
  });
  await t.test('montant, type, compte, mode, échéance et métadonnée incohérents rejetés',async()=>{
   for(const change of [{livemode:true},{livemode:'false'},{original_amount:3999},{amount:4001},{amount:'1500'},{type:'charge.dispute.created'},{created:now+601},{due_by:now+3600},{attempt_hint:b.attempt},{account:'acct_1UfdgzLRlPFxqD3K'}])
    await assert.rejects(rpc({...event,...change}),e=>e.code==='22023');
   assert.equal((await records()).length,0);
  });
  await t.test('rejeu, remboursement partiel, second remboursement, événement ancien et litige distincts',async()=>{
   const before=await db.query("select (select jsonb_agg(to_jsonb(a) order by a.id) from sitting_payment_attempts a) payments,(select jsonb_agg(to_jsonb(r) order by r.id) from sitting_requests r) reservations");
   assert.equal(await rpc(event),'recorded');
   assert.equal(await rpc({...event,status:'succeeded'}),'duplicate');
   assert.equal((await records())[0].current_status,'pending');
   await assert.rejects(rpc({...event,object:'re_other'}),e=>e.code==='22023');
   await assert.rejects(rpc({...event,intent:b.intent,attempt_hint:b.attempt}),e=>e.code==='22023');
   assert.equal(await rpc({...event,event:'evt_update',type:'refund.updated',status:'succeeded'}),'recorded');
   assert.equal(await rpc({...event,event:'evt_second',object:'re_second',status:'succeeded',amount:2500}),'recorded');
   assert.equal(await rpc({...event,event:'evt_late',created:now-300,status:'succeeded'}),'recorded');
   const d={...event,event:'evt_dispute',type:'charge.dispute.created',kind:'dispute',object:'du_test',status:'needs_response',amount:4000,due_by:now+3600};
   assert.equal(await rpc(d),'recorded');
   assert.equal(await rpc({...d,event:'evt_closed',type:'charge.dispute.closed',status:'won',due_by:null}),'recorded');
   const rows=await records();assert.equal(rows.length,6);
   assert.equal(rows.filter(r=>r.kind==='refund').length,4);
   assert.equal(rows.find(r=>r.event_id==='evt_dispute').current_status,'needs_response');
   assert.equal(rows.find(r=>r.event_id==='evt_closed').current_status,'won');
   assert.deepEqual((await db.query("select (select jsonb_agg(to_jsonb(a) order by a.id) from sitting_payment_attempts a) payments,(select jsonb_agg(to_jsonb(r) order by r.id) from sitting_requests r) reservations")).rows,before.rows);
  });
  await t.test('historique opérateur privé, borné, sans identification Stripe et sans regroupement trompeur',async()=>{
   const operator=uuid(),session=uuid(),otherSession=uuid();
   await db.query('insert into auth.users(id) values($1)',[operator]);
   await db.query('insert into auth.sessions(id,user_id) values($1,$2),($3,$4)',[session,operator,otherSession,owner]);
   await db.query('insert into sitting_payment_operators(user_id,active) values($1,true)',[operator]);
   const history=async(user,sid,limit=50,attempt=null,role='authenticated')=>{
    await db.exec('set role '+role);
    try{
     await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user??'']);
     await db.query("select set_config('request.jwt.claims',$1,false)",[user?JSON.stringify({sub:user,role,session_id:sid}):'']);
     return(await db.query('select * from operator_sitting_post_payment_history($1,$2)',[attempt,limit])).rows;
    }finally{await db.exec("reset role;reset request.jwt.claim.sub;reset request.jwt.claims");}
   };
   await assert.rejects(history(owner,otherSession),e=>e.code==='42501');
   await assert.rejects(history(operator,null),e=>e.code==='42501');
   await assert.rejects(history(null,null,50,null,'anon'),e=>e.code==='42501');
   await assert.rejects(history(operator,session,101),e=>e.code==='22023');
   assert.equal((await history(operator,session,1)).length,2);
   const detail=await history(operator,session,50,a.attempt);
   assert.equal(detail.length,6);assert.deepEqual(Object.keys(detail[0]).sort(),['attempt_id','kind','event_type','current_status','amount_cents','event_created_at','observed_at','dispute_due_at'].sort());
   assert.equal((await history(operator,session,50,b.attempt)).length,0);
   for(const secret of ['acct_guard','re_test','du_test','pi_',owner,sitter])assert.equal(JSON.stringify(detail).includes(secret),false);
   await db.query('update sitting_payment_operators set active=false where user_id=$1',[operator]);
   await assert.rejects(history(operator,session),e=>e.code==='42501');
  });
 }finally{await db.close();}
});
