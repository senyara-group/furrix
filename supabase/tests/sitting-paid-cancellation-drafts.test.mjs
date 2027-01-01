import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID as uuid } from 'node:crypto';
import { meetingsFixture } from './meetings-fixture.mjs';

test('annulation payée : simulation privée, politique explicite, aucun remboursement',async t=>{
 const db=await meetingsFixture();
 const owner=uuid(),sitter=uuid(),other=uuid(),now=Math.floor(Date.now()/1000);
 const policy={version:'fixture-v1',owner:{'7_days_to_48h':{refund_basis_points:3333,refund_application_fee:true}},sitter:{'7_days_to_48h':{refund_basis_points:10000,refund_application_fee:false}}};
 const rpc=async(sitting,actor,request,p=policy,role='service_role')=>{
  await db.exec('set role '+role);
  try{return (await db.query('select simulate_sitting_paid_cancellation($1,$2,$3,$4) d',[sitting,actor,request,JSON.stringify(p)])).rows[0].d;}
  finally{await db.exec('reset role');}
 };
 const fixture=async({paid=true,phase='before'}={})=>{
  const pet=uuid(),sitting=uuid(),attempt=uuid();
  const start=new Date((now+(phase==='long'?8*86400:phase==='short'?86400:phase==='before'?3*86400:phase==='during'?-3600:-3*86400))*1000).toISOString();
  const end=new Date((now+(phase==='long'?9*86400:phase==='short'?2*86400:phase==='before'?4*86400:phase==='during'?3600:-2*86400))*1000).toISOString();
  const stamp=new Date((now-4*86400)*1000).toISOString(),prepared=now-5*86400;
  await db.query("insert into pets(id,owner_id,name,species) values($1,$2,'Animal fictif','chien')",[pet,owner]);
  await db.query("insert into sitting_requests(id,owner_id,sitter_id,pet_id,service,starts_at,ends_at,units,unit_price_cents,status,request_id,paid_at) values($1,$2,$3,$4,'visite',$5,$6,1,1001,$7,$1,$8)",[sitting,owner,sitter,pet,start,end,paid?'confirmed':'accepted',paid?stamp:null]);
  await db.query(`insert into sitting_payment_attempts(id,sitting_id,owner_id,sitter_id,stripe_account,units,unit_price_cents,amount_cents,commission_basis_points,application_fee_cents,starts_at,prepared_at,expires_at,stripe_session_id,payment_state,payment_intent_id,paid_at)
  values($1,$2,$3,$4,'acct_guard',1,1001,1001,1250,125,$5,$6,$7,$8,$9,$10,$11)`,[attempt,sitting,owner,sitter,start,prepared,prepared+86400,'cs_test_'+attempt.replaceAll('-',''),paid?'paid':'prepared',paid?'pi_'+attempt.replaceAll('-',''):null,paid?stamp:null]);
  return {sitting,attempt};
 };
 try{
  await db.query('insert into auth.users(id) values($1),($2),($3)',[owner,sitter,other]);
  const a=await fixture(),otherAttempt=await fixture(),unpaid=await fixture({paid:false}),during=await fixture({phase:'during'}),after=await fixture({phase:'after'}),long=await fixture({phase:'long'}),short=await fixture({phase:'short'});
  await t.test('aucun droit client, tiers ou tentative non payée',async()=>{
   for(const role of ['anon','authenticated'])await assert.rejects(rpc(a.sitting,owner,uuid(),policy,role),e=>e.code==='42501');
   await assert.rejects(rpc(a.sitting,other,uuid()),e=>e.code==='42501');
   await assert.rejects(rpc(unpaid.sitting,owner,uuid()),e=>e.code==='42501');
   await db.exec('set role service_role');
   try{await assert.rejects(db.query('select * from sitting_paid_cancellation_drafts'),e=>e.code==='42501');}
   finally{await db.exec('reset role');}
  });
  await t.test('politique absente, incomplète ou invalide : pas de valeur par défaut',async()=>{
   for(const p of [null,{}, {version:'v1',owner:{'7_days_to_48h':{refund_basis_points:10000}}},{...policy,owner:{'7_days_to_48h':{refund_basis_points:10001,refund_application_fee:true}}},{...policy,owner:{'7_days_to_48h':{refund_basis_points:'5000',refund_application_fee:true}}}])await assert.rejects(rpc(a.sitting,owner,uuid(),p),e=>e.code==='22023');
   await assert.rejects(rpc(during.sitting,owner,uuid()),e=>e.code==='22023');
   await assert.rejects(rpc(after.sitting,owner,uuid()),e=>e.code==='22023');
  });
  await t.test('simulation partielle et totale en centimes, aucun changement de réservation',async()=>{
   const snapshot=async()=> (await db.query("select (select jsonb_agg(to_jsonb(a) order by a.id) from sitting_payment_attempts a) payments,(select jsonb_agg(to_jsonb(r) order by r.id) from sitting_requests r) reservations")).rows;
   const before=await snapshot(),req=uuid(),d=await rpc(a.sitting,owner,req);
   assert.equal(d.state,'simulation_only');assert.equal(d.proposed_refund_cents,334);assert.equal(d.refund_application_fee,true);
   const full=await rpc(a.sitting,sitter,uuid());assert.equal(full.proposed_refund_cents,1001);assert.equal(full.actor_role,'sitter');assert.equal(full.refund_application_fee,false);
   const changed={...policy,version:'fixture-v2',owner:{'7_days_to_48h':{refund_basis_points:0,refund_application_fee:false}}};
   assert.deepEqual(await rpc(a.sitting,owner,req,changed),d);
   await assert.rejects(rpc(otherAttempt.sitting,owner,req),e=>e.code==='42501');
   await assert.rejects(rpc(a.sitting,sitter,req),e=>e.code==='42501');
   assert.equal((await rpc(a.sitting,owner,uuid(),changed)).proposed_refund_cents,0);
   assert.deepEqual(await snapshot(),before);
  });
  await t.test('frontières exactes : durées écoulées et palier médian inclusif',async()=>{
   const q="select sitting_paid_cancellation_band('2027-03-29T12:00:00Z','2027-03-30T12:00:00Z',$1::timestamptz) band";
   for(const [stamp,band] of [['2027-03-22T11:59:59Z','over_7_days'],['2027-03-22T12:00:00Z','7_days_to_48h'],['2027-03-27T12:00:00Z','7_days_to_48h'],['2027-03-27T12:00:01Z','under_48h'],['2027-03-29T12:00:00Z','during'],['2027-03-30T12:00:00Z','after']]){
    assert.equal((await db.query(q,[stamp])).rows[0].band,band);
   }
  });
  await t.test('barème du cadrage produit, simulé avec paramètres explicites de test',async()=>{
   const p={version:'fixture-cadrage-20261225',owner:{over_7_days:{refund_basis_points:10000,refund_application_fee:false},'7_days_to_48h':{refund_basis_points:5000,refund_application_fee:false},under_48h:{refund_basis_points:0,refund_application_fee:false}}};
   for(const [x,band,cents] of [[long,'over_7_days',1001],[a,'7_days_to_48h',501],[short,'under_48h',0]]){
    const d=await rpc(x.sitting,owner,uuid(),p);
    assert.equal(d.timing_band,band);assert.equal(d.proposed_refund_cents,cents);
   }
   await assert.rejects(rpc(during.sitting,owner,uuid(),p),e=>e.code==='22023');
  });
  await t.test('phases explicitement configurées : aucune inférence de barème',async()=>{
   const p={version:'test',owner:{during:{refund_basis_points:2000,refund_application_fee:false},after:{refund_basis_points:0,refund_application_fee:false}}};
   const middle=await rpc(during.sitting,owner,uuid(),p);assert.equal(middle.phase,'during');assert.equal(middle.proposed_refund_cents,200);
   const end=await rpc(after.sitting,owner,uuid(),p);assert.equal(end.phase,'after');assert.equal(end.proposed_refund_cents,0);
  });
 }finally{await db.close();}
});
