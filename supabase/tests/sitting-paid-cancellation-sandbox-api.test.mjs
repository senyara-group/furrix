import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID as uuid} from 'node:crypto';
import {meetingsFixture} from './meetings-fixture.mjs';

test('API sandbox annulations : projection participant et file opérateur privée',async t=>{
 const db=await meetingsFixture();
 const owner=uuid(),sitter=uuid(),operator=uuid(),other=uuid(),ownerSession=uuid(),sitterSession=uuid(),operatorSession=uuid(),otherSession=uuid();
 const stamp=Math.floor(Date.now()/1000),paid=new Date((stamp-3600)*1000).toISOString();
 const policy=JSON.stringify({version:'fixture',owner:{'7_days_to_48h':{refund_basis_points:5000,refund_application_fee:false}},sitter:{'7_days_to_48h':{refund_basis_points:10000,refund_application_fee:true}}});
 const rpc=async(name,args,role='service_role')=>{
  await db.exec('set role '+role);
  try{return (await db.query('select '+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') result',args)).rows[0].result;}
  finally{await db.exec('reset role');}
 };
 const preview=(s,id,actor=owner,session=ownerSession,role='service_role')=>rpc('preview_sitting_paid_cancellation_sandbox',[s,actor,session,id,policy],role);
 const read=(s,actor=owner,session=ownerSession,role='service_role')=>rpc('read_sitting_paid_cancellation_sandbox',[s,actor,session,policy],role);
 const submit=(id,actor=owner,session=ownerSession)=>rpc('submit_sitting_paid_cancellation_review',[id,actor,session,policy]);
 const decide=(id,decision='approve')=>rpc('decide_sitting_paid_cancellation_review',[id,operator,operatorSession,decision,policy]);
 const list=async(actor=operator,session=operatorSession,cursor=null,limit=50,role='service_role')=>{
  await db.exec('set role '+role);
  try{return (await db.query('select * from list_sitting_paid_cancellation_operator_sandbox($1,$2,$3,$4,$5,$6)',[actor,session,policy,limit,cursor?.submitted_at??null,cursor?.request_id??null])).rows;}
  finally{await db.exec('reset role');}
 };
 const fixture=async()=>{
  const pet=uuid(),sitting=uuid(),attempt=uuid(),intent='pi_'+attempt.replaceAll('-','');
  const starts=new Date((stamp+3*86400)*1000).toISOString(),ends=new Date((stamp+4*86400)*1000).toISOString();
  await db.query("insert into pets(id,owner_id,name,species) values($1,$2,'Animal fictif','chien')",[pet,owner]);
  await db.query("insert into sitting_requests(id,owner_id,sitter_id,pet_id,service,starts_at,ends_at,units,unit_price_cents,status,request_id,paid_at) values($1,$2,$3,$4,'visite',$5,$6,2,2000,'confirmed',$1,$7)",[sitting,owner,sitter,pet,starts,ends,paid]);
  await db.query(`insert into sitting_payment_attempts(id,sitting_id,owner_id,sitter_id,stripe_account,units,unit_price_cents,amount_cents,commission_basis_points,application_fee_cents,starts_at,prepared_at,expires_at,stripe_session_id,payment_state,payment_intent_id,paid_at)
  values($1,$2,$3,$4,'acct_guard',2,2000,4000,1500,600,$5,$6,$7,$8,'paid',$9,$10)`,[attempt,sitting,owner,sitter,starts,stamp-7200,stamp+3600,'cs_test_'+attempt.replaceAll('-',''),intent,paid]);
  return {sitting,attempt,intent};
 };
 try{
  await db.query('insert into auth.users(id) values($1),($2),($3),($4)',[owner,sitter,operator,other]);
  await db.query('insert into auth.sessions(id,user_id) values($1,$2),($3,$4),($5,$6),($7,$8)',[ownerSession,owner,sitterSession,sitter,operatorSession,operator,otherSession,other]);
  await db.query('insert into sitting_payment_operators(user_id,active) values($1,true),($2,true)',[operator,owner]);
  const a=await fixture(),b=await fixture(),doc=uuid(),bid=uuid();
  await t.test('aucun droit client ou tiers, session authentifiée obligatoire',async()=>{
   for(const role of ['anon','authenticated']){
    await assert.rejects(preview(a.sitting,doc,owner,ownerSession,role),e=>e.code==='42501');
    await assert.rejects(read(a.sitting,owner,ownerSession,role),e=>e.code==='42501');
    await assert.rejects(list(operator,operatorSession,null,50,role),e=>e.code==='42501');
   }
   await assert.rejects(preview(a.sitting,doc,other,otherSession),e=>e.code==='42501');
   await assert.rejects(read(a.sitting,other,otherSession),e=>e.code==='42501');
   await assert.rejects(read(a.sitting,owner,sitterSession),e=>e.code==='42501');
  });
  await t.test('simulation privée, puis même état projeté aux deux parties sans PII',async()=>{
   assert.deepEqual(await read(a.sitting),{can_quote:true,review:null});
   const q=await preview(a.sitting,doc);assert.equal(q.proposed_refund_cents,2000);
   assert.deepEqual(await read(a.sitting,sitter,sitterSession),{can_quote:true,review:null});
   assert.equal(await submit(doc),'submitted');
   const own=await read(a.sitting),guard=await read(a.sitting,sitter,sitterSession);
   assert.deepEqual(own,guard);assert.equal(own.can_quote,false);assert.equal(own.review.state,'submitted');assert.equal(own.review.actor_role,'owner');
   assert.deepEqual(Object.keys(own.review).sort(),['request_id','state','actor_role','original_amount_cents','proposed_refund_cents','submitted_at','stripe_status'].sort());
   await assert.rejects(preview(a.sitting,uuid(),sitter,sitterSession),e=>e.code==='55000');
  });
  await t.test('file bornée et projection opérateur : conflit d’intérêt, droits et pagination',async()=>{
   await preview(b.sitting,bid,sitter,sitterSession);await submit(bid,sitter,sitterSession);
   await assert.rejects(list(other,otherSession),e=>e.code==='42501');
   await assert.rejects(list(operator,otherSession),e=>e.code==='42501');
   await assert.rejects(list(operator,operatorSession,null,101),e=>e.code==='22023');
   const rows=await list();assert.equal(rows.length,2);
   assert.ok(rows.every(r=>r.can_approve&&r.can_reject&&!r.can_execute));
   assert.ok((await list(owner,ownerSession)).every(r=>!r.can_approve&&!r.can_reject&&!r.can_execute));
   const page=await list(operator,operatorSession,null,1);
   const next=await list(operator,operatorSession,page[0],1);assert.equal(next.length,1);assert.notEqual(page[0].request_id,next[0].request_id);
   for(const forbidden of [owner,sitter,operator,'acct_guard','pi_','cs_test_','claim'])assert.equal(JSON.stringify(rows).includes(forbidden),false);
  });
  await t.test('approuvé ne signifie ni annulé ni remboursé, rejet sort de la file',async()=>{
   assert.equal(await decide(doc),'approved_for_sandbox');
   assert.equal((await read(a.sitting)).review.state,'approved_for_sandbox');
   assert.equal((await list()).find(r=>r.request_id===doc).can_execute,true);
   assert.equal(await decide(bid,'reject'),'rejected');assert.equal((await read(b.sitting)).can_quote,true);
   assert.equal((await list()).some(r=>r.request_id===bid),false);
   assert.equal((await db.query('select status from sitting_requests where id=$1',[a.sitting])).rows[0].status,'confirmed');
  });
 }finally{await db.close();}
});
