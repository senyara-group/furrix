import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID as uuid} from 'node:crypto';
import {meetingsFixture} from './meetings-fixture.mjs';

test('gel métier : calendrier, signalements et observations sans autorisation financière',async t=>{
 const db=await meetingsFixture(),owner=uuid(),sitter=uuid(),operator=uuid(),session=uuid(),otherSession=uuid(),now=Math.floor(Date.now()/1000);
 const fixture=async(hoursAgo, paid=true)=>{
  const pet=uuid(),sitting=uuid(),attempt=uuid(),intent='pi_'+attempt.replaceAll('-',''),end=now-hoursAgo*3600,start=end-86400,prepared=start-7200,paidAt=new Date((prepared+60)*1000).toISOString();
  await db.query("insert into pets(id,owner_id,name,species) values($1,$2,'Animal fictif','chien')",[pet,owner]);
  await db.query("insert into sitting_requests(id,owner_id,sitter_id,pet_id,service,starts_at,ends_at,units,unit_price_cents,status,request_id,paid_at) values($1,$2,$3,$4,'visite',to_timestamp($5),to_timestamp($6),2,2000,$7,$1,$8)",[sitting,owner,sitter,pet,start,end,paid?'confirmed':'accepted',paid?paidAt:null]);
  await db.query(`insert into sitting_payment_attempts(id,sitting_id,owner_id,sitter_id,stripe_account,units,unit_price_cents,amount_cents,commission_basis_points,application_fee_cents,starts_at,prepared_at,expires_at,stripe_session_id,payment_state,payment_intent_id,paid_at)
  values($1,$2,$3,$4,'acct_guard',2,2000,4000,1500,600,to_timestamp($5),$6,$7,$8,$9,$10,$11)`,[attempt,sitting,owner,sitter,start,prepared,prepared+3600,'cs_test_'+attempt.replaceAll('-',''),paid?'paid':'prepared',paid?intent:null,paid?paidAt:null]);
  return {sitting,attempt,intent,end,prepared};
 };
 const as=async(role,user,sid,sql,args=[])=>{
  await db.exec('set role '+role);
  try{
   await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",[user??'',JSON.stringify({sub:user,session_id:sid,role})]);
   return (await db.query(sql,args)).rows;
  }finally{await db.exec('reset role;reset request.jwt.claim.sub;reset request.jwt.claims');}
 };
 const hold=async(id,user=operator,sid=session,role='authenticated')=>(await as(role,user,sid,'select operator_sitting_payout_hold($1) result',[id]))[0].result;
 const queue=async(limit=50,after=null)=>(await as('authenticated',operator,session,'select operator_sitting_payout_hold_queue($1,$2) result',[limit,after])).map(r=>r.result);
 try{
  await db.query('insert into auth.users(id) values($1),($2),($3)',[owner,sitter,operator]);
  await db.query('insert into auth.sessions(id,user_id) values($1,$2),($3,$4)',[session,operator,otherSession,owner]);
  await db.query('insert into sitting_payment_operators(user_id,active) values($1,true)',[operator]);
  const fresh=await fixture(47),past=await fixture(49),unpaid=await fixture(-48,false);
  await t.test('délai de 48 heures exact et jamais de libération automatique',async()=>{
   const waiting=await hold(fresh.attempt);assert.equal(waiting.business_state,'held');assert.deepEqual(waiting.reasons,['service_or_window_in_progress']);
   assert.equal(Date.parse(waiting.review_not_before),(fresh.end+48*3600)*1000);
   const elapsed=await hold(past.attempt);assert.equal(elapsed.business_state,'window_elapsed_review');assert.deepEqual(elapsed.reasons,[]);
   for(const r of [waiting,elapsed,await hold(unpaid.attempt)]){assert.equal(r.release_permitted,false);assert.equal(r.provider_control,'unverified');}
   assert.ok((await hold(unpaid.attempt)).reasons.includes('payment_unconfirmed'));
  });
  await t.test('session opérateur, rôle public et fonction interne protégés',async()=>{
   await assert.rejects(hold(past.attempt,owner,otherSession),e=>e.code==='42501');
   await assert.rejects(hold(past.attempt,operator,otherSession),e=>e.code==='42501');
   await assert.rejects(hold(past.attempt,null,null,'anon'),e=>e.code==='42501');
   await assert.rejects(as('service_role',null,null,'select sitting_payout_business_review($1)',[past.attempt]),e=>e.code==='42501');
   await assert.rejects(queue(101),e=>e.code==='22023');
   const all=await queue();assert.equal(all.length,2);assert.ok(all.every(r=>r.attempt_id!==unpaid.attempt));
   const page=await queue(1);assert.equal(page.length,2);assert.equal((await queue(1,page[0].attempt_id))[0].attempt_id,page[1].attempt_id);
  });
  await t.test('signalement de santé gèle aussi ; clôture ne vaut pas rapprochement',async()=>{
   const id=(await db.query("insert into sitting_reports(sitting_id,reporter_id,category,details) values($1,$2,'sante','Signalement fictif') returning id",[past.sitting,owner])).rows[0].id;
   assert.deepEqual((await hold(past.attempt)).reasons,['open_report']);
   await db.query("update sitting_reports set status='reviewing' where id=$1",[id]);assert.deepEqual((await hold(past.attempt)).reasons,['open_report']);
   await db.query("update sitting_reports set status='closed' where id=$1",[id]);assert.deepEqual((await hold(past.attempt)).reasons,['report_history']);
  });
  await t.test('remboursement échoué et litige gagné restent à rapprocher ; aucune mutation financière',async()=>{
   const before=(await db.query('select to_jsonb(a) a,to_jsonb(r) r from sitting_payment_attempts a join sitting_requests r on r.id=a.sitting_id where a.id=$1',[past.attempt])).rows;
   const receipt={event:'evt_payoutrefund',type:'refund.failed',account:'acct_guard',created:now,object:'re_test',kind:'refund',status:'failed',currency:'eur',amount:1000,intent:past.intent,charge:'ch_test',original_amount:4000,attempt_hint:past.attempt,due_by:null,livemode:false};
   await as('service_role',null,null,'select record_sitting_post_payment_observation($1)',[receipt]);
   await as('service_role',null,null,'select record_sitting_post_payment_observation($1)',[{...receipt,event:'evt_payoutdispute',type:'charge.dispute.closed',object:'du_test',kind:'dispute',status:'won'}]);
   assert.deepEqual((await hold(past.attempt)).reasons,['report_history','refund_observed','dispute_observed']);
   assert.deepEqual((await hold(fresh.attempt)).reasons,['service_or_window_in_progress']);
   assert.deepEqual((await db.query('select to_jsonb(a) a,to_jsonb(r) r from sitting_payment_attempts a join sitting_requests r on r.id=a.sitting_id where a.id=$1',[past.attempt])).rows,before);
  });
 }finally{await db.close();}
});
