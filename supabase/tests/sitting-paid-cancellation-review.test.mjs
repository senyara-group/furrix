import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID as uuid } from 'node:crypto';
import { meetingsFixture } from './meetings-fixture.mjs';

test('circuit privé de validation et bail de remboursement sandbox',async t=>{
 const db=await meetingsFixture();
 const owner=uuid(),sitter=uuid(),operator=uuid(),other=uuid(),op2=uuid();
 const ownerSession=uuid(),sitterSession=uuid(),operatorSession=uuid(),otherSession=uuid(),op2Session=uuid();
 const now=Math.floor(Date.now()/1000);
 const policy={version:'fixture-v1',owner:{'7_days_to_48h':{refund_basis_points:5000,refund_application_fee:false}},sitter:{'7_days_to_48h':{refund_basis_points:10000,refund_application_fee:true}}};
 const wrongPolicy={...policy,version:'fixture-v2'};
 const zeroPolicy={...policy,owner:{'7_days_to_48h':{refund_basis_points:0,refund_application_fee:false}}};
 const rpc=async(name,args,role='service_role')=>{
  await db.exec('set role '+role);
  try{return (await db.query('select '+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') result',args)).rows[0].result;}
  finally{await db.exec('reset role');}
 };
 const simulate=async(f,actor=owner,p=policy,id=uuid())=>{
  await rpc('simulate_sitting_paid_cancellation',[f.sitting,actor,id,JSON.stringify(p)]);return id;
 };
 const submit=(id,actor=owner,session=ownerSession,p=policy,role='service_role')=>rpc('submit_sitting_paid_cancellation_review',[id,actor,session,JSON.stringify(p)],role);
 const decide=(id,action='approve',p=policy,actor=operator,session=operatorSession)=>rpc('decide_sitting_paid_cancellation_review',[id,actor,session,action,JSON.stringify(p)]);
 const claim=(id,p=policy,actor=operator,session=operatorSession)=>rpc('claim_sitting_paid_refund_sandbox',[id,actor,session,JSON.stringify(p)]);
 const revalidate=(id,lease,p=policy,actor=operator,session=operatorSession)=>rpc('revalidate_sitting_paid_refund_sandbox',[id,lease,actor,session,JSON.stringify(p)]);
 const finish=(id,lease,outcome,receipt=null,actor=operator,session=operatorSession)=>rpc('finish_sitting_paid_refund_sandbox',[id,lease,actor,session,outcome,receipt===null?null:JSON.stringify(receipt)]);
 const fixture=async()=>{
  const pet=uuid(),sitting=uuid(),attempt=uuid(),paid=new Date((now-3600)*1000).toISOString();
  const starts=new Date((now+3*86400)*1000).toISOString(),ends=new Date((now+4*86400)*1000).toISOString();
  await db.query("insert into pets(id,owner_id,name,species) values($1,$2,'Animal fictif','chien')",[pet,owner]);
  await db.query("insert into sitting_requests(id,owner_id,sitter_id,pet_id,service,starts_at,ends_at,units,unit_price_cents,status,request_id,paid_at) values($1,$2,$3,$4,'visite',$5,$6,2,2000,'confirmed',$1,$7)",[sitting,owner,sitter,pet,starts,ends,paid]);
  await db.query(`insert into sitting_payment_attempts(id,sitting_id,owner_id,sitter_id,stripe_account,units,unit_price_cents,amount_cents,commission_basis_points,application_fee_cents,starts_at,prepared_at,expires_at,stripe_session_id,payment_state,payment_intent_id,paid_at)
  values($1,$2,$3,$4,'acct_guard',2,2000,4000,1500,600,$5,$6,$7,$8,'paid',$9,$10)`,[attempt,sitting,owner,sitter,starts,now-7200,now+3600,'cs_test_'+attempt.replaceAll('-',''),'pi_'+attempt.replaceAll('-',''),paid]);
  return {sitting,attempt,intent:'pi_'+attempt.replaceAll('-','')};
 };
 const snapshot=async()=> (await db.query("select (select jsonb_agg(to_jsonb(a) order by a.id) from sitting_payment_attempts a) payments,(select jsonb_agg(to_jsonb(r) order by r.id) from sitting_requests r) reservations")).rows;
 try{
  await db.query('insert into auth.users(id) values($1),($2),($3),($4),($5)',[owner,sitter,operator,other,op2]);
  await db.query('insert into auth.sessions(id,user_id) values($1,$2),($3,$4),($5,$6),($7,$8),($9,$10)',[ownerSession,owner,sitterSession,sitter,operatorSession,operator,otherSession,other,op2Session,op2]);
  await db.query('insert into sitting_payment_operators(user_id,active) values($1,true),($2,true),($3,true)',[operator,op2,owner]);
  const a=await fixture(),b=await fixture(),c=await fixture(),z=await fixture(),e=await fixture(),d=await fixture();
  const id=await simulate(a),id2=await simulate(a,sitter),bid=await simulate(b),cid=await simulate(c),zid=await simulate(z,owner,zeroPolicy),eid=await simulate(e),did=await simulate(d);
  const before=await snapshot();
  await t.test('soumission : client direct, tiers, session expirée et politique changée refusés',async()=>{
   for(const role of ['anon','authenticated'])await assert.rejects(submit(id,owner,ownerSession,policy,role),err=>err.code==='42501');
   await assert.rejects(submit(id,other,otherSession),err=>err.code==='42501');
   await assert.rejects(submit(id,owner,sitterSession),err=>err.code==='42501');
   await db.query("update auth.sessions set not_after=now()-interval '1 minute' where id=$1",[ownerSession]);
   await assert.rejects(submit(id),err=>err.code==='42501');
   await db.query('update auth.sessions set not_after=null where id=$1',[ownerSession]);
   await assert.rejects(submit(id,owner,ownerSession,wrongPolicy),err=>err.code==='55000');
   await assert.rejects(submit(id,owner,ownerSession,{...policy,owner:{'7_days_to_48h':{refund_basis_points:10000,refund_application_fee:false}}}),err=>err.code==='55000');
   await db.query("update sitting_paid_cancellation_drafts set created_at=now()-interval '11 minutes' where request_id=$1",[did]);
   await assert.rejects(submit(did),err=>err.code==='55000');
   await db.exec('set role service_role');try{await assert.rejects(db.exec('select * from sitting_paid_cancellation_reviews'),err=>err.code==='42501');}finally{await db.exec('reset role');}
  });
  await t.test('une demande active, rejeu idempotent et exclusion d’un opérateur partie à la garde',async()=>{
   assert.equal(await submit(id),'submitted');assert.equal(await submit(id,owner,ownerSession,wrongPolicy),'submitted');
   await assert.rejects(submit(id2,sitter,sitterSession),err=>err.code==='55000');
   await assert.rejects(decide(id,'approve',policy,other,otherSession),err=>err.code==='42501');
   await assert.rejects(decide(id,'approve',policy,owner,ownerSession),err=>err.code==='42501');
   await assert.rejects(claim(id),err=>err.code==='42501');
   await assert.rejects(decide(id,'approve',wrongPolicy),err=>err.code==='55000');
   assert.equal(await decide(id),'approved_for_sandbox');assert.equal(await decide(id),'approved_for_sandbox');
   await assert.rejects(decide(id,'reject'),err=>err.code==='55000');
   await assert.rejects(decide(id,'approve',policy,op2,op2Session),err=>err.code==='55000');
  });
  await t.test('après rejet, nouveau dossier explicite permis mais ancienne décision immuable',async()=>{
   assert.equal(await submit(bid),'submitted');assert.equal(await decide(bid,'reject'),'rejected');assert.equal(await decide(bid,'reject'),'rejected');
   await assert.rejects(decide(bid),err=>err.code==='55000');await assert.rejects(claim(bid),err=>err.code==='42501');
   const fresh=await simulate(b,sitter);
   assert.equal(await submit(fresh,sitter,sitterSession),'submitted');assert.equal(await decide(fresh),'approved_for_sandbox');
  });
  await t.test('bail, même référence après coupure, ancien bail inutilisable et reçu strictement lié',async()=>{
   const one=await claim(id);
   assert.equal(one.state,'sandbox_command');assert.equal(await revalidate(id,one.claim),true);assert.equal(await revalidate(id,one.claim,wrongPolicy),false);assert.equal(await revalidate(id,one.claim,policy,op2,op2Session),false);assert.equal(one.request_id,id);assert.equal(one.attempt_id,a.attempt);assert.equal(one.refund_amount_cents,2000);assert.equal(one.refund_application_fee,false);assert.equal(one.payment_intent,a.intent);
   await assert.rejects(claim(id),err=>err.code==='55P03');
   assert.equal(await finish(id,one.claim,'retry_required'),'retry_required');
   const two=await claim(id);
   assert.equal(two.request_id,one.request_id);assert.equal(two.first_claimed_at,one.first_claimed_at);assert.notEqual(two.claim,one.claim);assert.equal(await revalidate(id,one.claim),false);assert.equal(await revalidate(id,two.claim),true);
   const receipt={request_id:id,account:'acct_guard',intent:a.intent,refund_id:'re_fixture',currency:'eur',amount:2000,status:'succeeded',livemode:false};
   assert.equal(await finish(id,one.claim,'observed',receipt),'stale');
   assert.equal(await finish(id,two.claim,'observed',receipt,op2,op2Session),'stale');
   for(const change of [{livemode:true},{livemode:'false'},{amount:1},{intent:'pi_other'},{request_id:uuid()},{status:'invented'},{account:'acct_other'}])await assert.rejects(finish(id,two.claim,'observed',{...receipt,...change}),err=>err.code==='22023');
   assert.equal(await finish(id,two.claim,'observed',receipt),'stripe_observed');
   assert.deepEqual(await claim(id),{state:'stripe_observed'});
   assert.equal(await finish(id,two.claim,'observed',receipt),'stale');
   assert.equal((await db.query('select stripe_status from sitting_paid_cancellation_reviews where request_id=$1',[id])).rows[0].stripe_status,'succeeded');
  });
  await t.test('révocation, expiration de bail et limite de rejeu : arrêt sans commande nouvelle',async()=>{
   await submit(cid);await decide(cid);const one=await claim(cid);
   await db.query('update sitting_payment_operators set active=false where user_id=$1',[operator]);
   await assert.rejects(finish(cid,one.claim,'retry_required'),err=>err.code==='42501');
   await assert.rejects(revalidate(cid,one.claim),err=>err.code==='42501');
   await db.query('update sitting_payment_operators set active=true where user_id=$1',[operator]);
   await db.query("update sitting_paid_cancellation_reviews set lease_until=now()-interval '1 second' where request_id=$1",[cid]);
   assert.equal(await finish(cid,one.claim,'retry_required'),'stale');
   const two=await claim(cid,policy,op2,op2Session);
   assert.notEqual(two.claim,one.claim);assert.equal(two.first_claimed_at,one.first_claimed_at);
   await db.query("update sitting_paid_cancellation_reviews set first_claimed_at=now()-interval '23 hours',lease_until=now()-interval '1 second' where request_id=$1",[cid]);
   assert.deepEqual(await claim(cid),{state:'review_required'});
   assert.deepEqual(await claim(cid),{state:'review_required'});
  });
  await t.test('zéro euro : aucune commande Stripe ; changement de politique après décision : revue',async()=>{
   await submit(zid,owner,ownerSession,zeroPolicy);await decide(zid,'approve',zeroPolicy);
   assert.deepEqual(await claim(zid,zeroPolicy),{state:'zero_refund_no_command'});
   await submit(eid);await decide(eid);assert.deepEqual(await claim(eid,wrongPolicy),{state:'review_required'});
   assert.deepEqual(await claim(eid),{state:'review_required'});
  });
  await t.test('aucun changement de garde ou paiement même sur réponse Stripe réussie',async()=>{
   assert.deepEqual(await snapshot(),before);
  });
 }finally{await db.close();}
});
