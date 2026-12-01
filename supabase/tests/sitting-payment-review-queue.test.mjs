import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID as uuid } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { meetingsFixture } from './meetings-fixture.mjs';

test('paiements à vérifier : liste serveur privée, bornée et sans mutation',async t=>{
 const db=await meetingsFixture();
 const owner=uuid(),sitter=uuid();
 const as=async(role,sql,args=[])=>{await db.exec('set role '+role);try{return(await db.query(sql,args)).rows;}finally{await db.exec('reset role');}};
 const list=(limit=100,after=null,id=null)=>as('service_role','select * from list_sitting_payment_reviews($1,$2,$3)',[limit,after,id]);
 const now=Math.floor(Date.now()/1000);
 const fixture=async({state='prepared',session=true,age=0,expired=false,busy=false,cancel=null,cancelBusy=false,status='accepted',prepared}={})=>{
  const pet=uuid(),sitting=uuid(),attempt=uuid(),at=prepared??now-age;
  await db.query("insert into pets(id,owner_id,name,species) values($1,$2,'Animal fictif','chien')",[pet,owner]);
  await db.query("insert into sitting_requests(id,owner_id,sitter_id,pet_id,service,starts_at,ends_at,units,unit_price_cents,status,request_id) values($1,$2,$3,$4,'visite',now()+interval '2 days',now()+interval '3 days',1,2000,$5,$1)",[sitting,owner,sitter,pet,status]);
  await db.query(`insert into sitting_payment_attempts(id,sitting_id,owner_id,sitter_id,stripe_account,units,unit_price_cents,amount_cents,commission_basis_points,application_fee_cents,starts_at,prepared_at,expires_at,stripe_session_id,payment_state,claim,lease_until)
   values($1,$2,$3,$4,'acct_guard',1,2000,2000,1250,250,now()+interval '2 days',$5,$6,$7,$8,$9,$10)`,[attempt,sitting,owner,sitter,at,expired?at+1800:at+86400,session?'cs_test_'+attempt.replaceAll('-',''):null,state,busy?uuid():null,busy?new Date(Date.now()+60000).toISOString():null]);
  if(cancel)await db.query('insert into sitting_checkout_cancellations(attempt_id,actor_id,action,result,claim,lease_until) values($1,$2,$3,$4,$5,$6)',[attempt,owner,'withdraw',cancel,cancelBusy?uuid():null,cancelBusy?new Date(Date.now()+60000).toISOString():null]);
  return {attempt,sitting,at};
 };
 try {
  await db.query('insert into auth.users(id) values($1),($2)',[owner,sitter]);
  await t.test('aucune ouverture aux clients, même authentifiés ; fonction non privilégiée',async()=>{
   for(const role of ['anon','authenticated'])await assert.rejects(as(role,'select * from list_sitting_payment_reviews()'),/permission denied/);
   const f=(await db.query("select prosecdef,provolatile,proconfig from pg_proc where proname='list_sitting_payment_reviews'")).rows[0];
   assert.equal(f.prosecdef,false);assert.equal(f.provolatile,'s');assert.ok(f.proconfig.includes('search_path=""'));
   assert.ok((await db.query("select indexname from pg_indexes where indexname='sitting_payment_attempts_review_order'")).rows.length);
  });
  await t.test('limites et curseur incomplet refusés',async()=>{
   for(const limit of [null,0,-1,101])await assert.rejects(list(limit),e=>e.code==='22023');
   await assert.rejects(list(10,now,null),e=>e.code==='22023');await assert.rejects(list(10,null,uuid()),e=>e.code==='22023');await assert.rejects(list(10,-1,uuid()),e=>e.code==='22023');
  });
  await t.test('les dossiers normaux et les baux en cours ne sont pas déclarés interrompus',async()=>{
   await fixture();await fixture({session:false});await fixture({session:false,age:22*3600});
   await fixture({session:false,age:24*3600,busy:true});await fixture({expired:true,age:3600,busy:true});await fixture({cancel:'pending',cancelBusy:true});
   assert.deepEqual(await list(),[]);
  });
  await t.test('cinq motifs distincts, sans suppression ni nouveau traitement',async()=>{
   const cases=[
    [{state:'review'},'review_required'],[{cancel:'review'},'review_required'],
    [{cancel:'pending'},'cancellation_interrupted'],[{session:false,age:24*3600},'creation_unknown'],
    [{session:false,age:7200,expired:true},'creation_unknown'],
    [{expired:true,age:3600},'checkout_deadline_passed'],[{state:'failed'},'terminal_payment_unresolved'],[{state:'expired'},'terminal_payment_unresolved']
   ];
   for(const [options,reason] of cases){const f=await fixture(options);const row=(await list()).find(r=>r.attempt_id===f.attempt);assert.equal(row.reason,reason);assert.equal(row.sitting_id,f.sitting);}
  });
  await t.test('un dossier review reste visible même pendant un bail, sans autoriser une action',async()=>{
   const f=await fixture({state:'review',busy:true,cancel:'review',cancelBusy:true});const row=(await list()).find(r=>r.attempt_id===f.attempt);
   assert.equal(row.reason,'review_required');assert.equal(row.checkout_busy,true);assert.equal(row.cancellation_busy,true);
  });
  await t.test('une annulation close ne revient pas comme paiement expiré à traiter',async()=>{
   const f=await fixture({state:'expired',cancel:'expired',status:'withdrawn'});assert.equal((await list()).some(r=>r.attempt_id===f.attempt),false);
  });
  await t.test('pagination stable sur les mêmes secondes, sans doublons ni omission',async()=>{
   for(let i=0;i<5;i++)await fixture({state:'review',prepared:now-7200});
   const all=await list(),pages=[];let cursor=[null,null];
   while(true){const page=await list(2,...cursor);pages.push(...page);if(page.length<2)break;const last=page.at(-1);cursor=[last.prepared_at,last.attempt_id];}
   assert.deepEqual(pages,all);assert.equal(new Set(pages.map(r=>r.attempt_id)).size,all.length);
  });
  await t.test('projection minimale et transaction en lecture seule : registres inchangés',async()=>{
   const before=(await db.query('select jsonb_agg(to_jsonb(a) order by a.id) data from sitting_payment_attempts a')).rows[0].data;
   const beforeCancel=(await db.query('select jsonb_agg(to_jsonb(c) order by c.attempt_id) data from sitting_checkout_cancellations c')).rows[0].data;
   const beforeRequests=(await db.query('select jsonb_agg(to_jsonb(r) order by r.id) data from sitting_requests r')).rows[0].data;
   await db.exec('begin read only');let rows;try{rows=await list();}finally{await db.exec('rollback');}
   await db.exec(await readFile(new URL('../checks/sitting-payment-reviews.sql',import.meta.url),'utf8'));
   assert.deepEqual(Object.keys(rows[0]).sort(),['attempt_id','sitting_id','payment_state','cancellation_action','cancellation_state','reason','prepared_at','expires_at','has_session','checkout_busy','cancellation_busy'].sort());
   assert.deepEqual((await db.query('select jsonb_agg(to_jsonb(a) order by a.id) data from sitting_payment_attempts a')).rows[0].data,before);
   assert.deepEqual((await db.query('select jsonb_agg(to_jsonb(c) order by c.attempt_id) data from sitting_checkout_cancellations c')).rows[0].data,beforeCancel);
   assert.deepEqual((await db.query('select jsonb_agg(to_jsonb(r) order by r.id) data from sitting_requests r')).rows[0].data,beforeRequests);
  });
 }finally{await db.close();}
});
