import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID as uuid } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { meetingsFixture } from './meetings-fixture.mjs';

test('suppression de compte : seules les tentatives impayées closes et prouvées ne bloquent plus',async t=>{
 const db=await meetingsFixture();
 const as=async(role,user,sql,args=[])=>{await db.exec('set role '+role);try{await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user??'']);return(await db.query(sql,args)).rows;}finally{await db.exec('reset role;reset request.jwt.claim.sub');}};
 const server=(sql,args=[])=>as('service_role',null,sql,args);
 const fixture=async(attach=true,message=null)=>{
  const o=uuid(),s=uuid(),p=uuid(),os=uuid(),ss=uuid();
  await db.query('insert into auth.users(id) values($1),($2)',[o,s]);
  await db.query("insert into private_beta_members(user_id,expires_at,accepted_at,notice_version,declared_adult) values($1,null,now(),'2026-11-17',true),($2,null,now(),'2026-11-17',true)",[o,s]);
  await db.query('insert into auth.sessions(id,user_id) values($1,$2),($3,$4)',[os,o,ss,s]);
  await db.query("insert into pets(id,owner_id,name,species) values($1,$2,'Animal fictif','chien')",[p,o]);
  await as('authenticated',s,"select save_sitter_profile('particulier','Présentation fictive suffisamment longue.','Lille',50,3,array['chien'],20,'jardin_clos',$1,true)",[JSON.stringify([{service:'visite',price_cents:2000}])]);
  const account='acct_'+s.replaceAll('-','');
  await db.query("insert into sitter_stripe_accounts(user_id,platform_id,stripe_account_id) values($1,'acct_1UfdgzLRlPFxqD3K',$2)",[s,account]);
  const r=(await as('authenticated',o,"select * from create_sitting_request($1,$2,'visite',now()+interval '2 days',now()+interval '3 days',$4,$3)",[s,p,uuid(),message]))[0];
  await as('authenticated',s,"select update_sitting_request($1,'accept')",[r.id]);
  const a=(await server('select prepare_sitting_checkout($1,$2,$3,1250,3600) result',[r.id,o,os]))[0].result;
  const session='cs_test_'+a.saved.id.replaceAll('-',''),amount=a.saved.request.units*2000;
  if(attach)await server('select attach_sitting_checkout($1,$2)',[a.saved.id,session]);
  await server('select release_sitting_checkout($1,$2)',[a.saved.id,a.claim]);
  const receipt={event:'evt_'+uuid().replaceAll('-',''),type:'checkout.session.completed',account,created:a.saved.prepared_at,attempt:a.saved.id,reference:a.saved.id,
   session,livemode:false,mode:'payment',currency:'eur',amount,expires:a.saved.expires_at,session_status:'complete',payment_status:'paid',paid_event:true,charge_ok:true,
   intent:'pi_'+a.saved.id.replaceAll('-',''),intent_status:'succeeded',intent_livemode:false,intent_currency:'eur',intent_amount:amount,received:amount,fee:amount/8,intent_attempt:a.saved.id};
  return {o,s,os,ss,r,a,session,receipt,account};
 };
 const operator=uuid(),sid=uuid();
 const evidence=f=>({request_id:'req_'+uuid().replaceAll('-',''),sha256:'a'.repeat(64),http_status:400,
  error_type:'invalid_request_error',error_param:'payment_method_types',reason:'unsupported_payment_method_types',
  all_creation_requests_reviewed:true,no_session_created:true,account:f.account,idempotency_key:'furrix-sitting-checkout-v1-'+f.a.saved.id});
 const cancel=async(f,action)=>{const actor=action==='withdraw'?f.o:f.s,session=action==='withdraw'?f.os:f.ss;
  return (await server('select prepare_sitting_checkout_cancellation($1,$2,$3,$4) result',[f.r.id,actor,session,action]))[0].result;};
 // Création refusée, intention préalable, revue (session nulle), échéance dépassée : candidat à la clôture.
 const review=async(action='withdraw',message=null)=>{const f=await fixture(false,message),c=await cancel(f,action);
  await server("select finish_sitting_checkout_cancellation($1,$2,'reconciliation_required')",[f.a.saved.id,c.claim]);
  await db.query('update sitting_payment_attempts set prepared_at=prepared_at-7200,expires_at=expires_at-7200 where id=$1',[f.a.saved.id]);
  return f;};
 const closed=async(action='withdraw',message=null)=>{const f=await review(action,message);
  assert.equal((await db.query('select close_rejected_sitting_checkout($1,$2,$3,$4) result',[f.a.saved.id,operator,sid,JSON.stringify(evidence(f))])).rows[0].result,'closed');
  return f;};
 const blockers=async user=>Object.fromEntries((await as('authenticated',user,'select * from account_deletion_blockers()')).map(b=>[b.section,b.total]));
 const request=user=>server('select request_account_deletion($1)',[user]);
 // Contrôle réel du déclencheur, indépendamment des autres activités (garde ouverte, etc.).
 const insertRejected=async(user,pattern)=>{await db.exec('begin');try{await assert.rejects(db.query('insert into account_deletions(user_id) values($1)',[user]),pattern);}finally{await db.exec('rollback');}};
 const insertAccepted=async user=>{await db.exec('begin');try{await db.query('insert into account_deletions(user_id) values($1)',[user]);}finally{await db.exec('rollback');}};
 const pending=async user=>(await db.query('select count(*)::int n from account_deletions where user_id=$1',[user])).rows[0].n;
 try{
  await db.query('insert into auth.users(id) values($1)',[operator]);
  await db.query('insert into auth.sessions(id,user_id) values($1,$2)',[sid,operator]);
  await db.query('insert into sitting_payment_operators(user_id,active) values($1,true)',[operator]);

  await t.test('propriétaire avec une seule tentative close et prouvée : diagnostic et demande acceptés',async()=>{
   for(const action of ['withdraw','decline']){
    const f=await closed(action);
    assert.deepEqual(await blockers(f.o),{});
    await request(f.o);assert.equal(await pending(f.o),1);
    // Le gardien garde son compte Stripe lié : blocage inchangé.
    assert.equal((await blockers(f.s)).paiement,1);
    await assert.rejects(request(f.s),e=>e.code==='23503');
    await insertRejected(f.s,/Compte de paiement à clôturer/);
   }
  });
  await t.test('paiement encaissé, création incertaine, annulation en cours, review, expiration : toujours bloquants',async()=>{
   const paid=await fixture(true);
   assert.equal((await server('select record_sitting_payment($1) result',[JSON.stringify(paid.receipt)]))[0].result,'paid');
   const uncertain=await fixture(false);
   await db.query('update sitting_payment_attempts set prepared_at=prepared_at-7200,expires_at=expires_at-7200 where id=$1',[uncertain.a.saved.id]);
   const ongoing=await fixture(false);await cancel(ongoing,'withdraw');
   const reviewed=await review('withdraw');
   const expired=await fixture(true),c=await cancel(expired,'withdraw');
   assert.equal((await server("select finish_sitting_checkout_cancellation($1,$2,'expired') result",[expired.a.saved.id,c.claim]))[0].result,'done');
   assert.equal((await db.query('select status from sitting_requests where id=$1',[expired.r.id])).rows[0].status,'withdrawn');
   for(const f of [paid,uncertain,ongoing,reviewed,expired]){
    assert.equal((await blockers(f.o)).paiement,1);
    await insertRejected(f.o,/Paiement à rapprocher/);
    await assert.rejects(request(f.o),e=>e.code==='23503');assert.equal(await pending(f.o),0);
   }
   // Une expiration coordonnée sans autre activité reste bloquante : seule la clôture prouvée lève le blocage.
   assert.deepEqual(await blockers(expired.o),{paiement:1});
  });
  await t.test('preuve contradictoire ou traitement actif : le blocage revient',async()=>{
   const tamper=[
    ["insert into sitting_payment_events(event_id,attempt_id,stripe_account,event_type,result) select 'evt_'||replace(gen_random_uuid()::text,'-',''),id,stripe_account,'checkout.session.expired','expired' from sitting_payment_attempts where id=$1","delete from sitting_payment_events where attempt_id=$1"],
    ["insert into sitting_payment_resolutions(id,attempt_id,operator_id) select gen_random_uuid(),$1,'"+operator+"'","delete from sitting_payment_resolutions where attempt_id=$1 and state='pending'"],
    ["insert into sitting_payment_resolutions(id,attempt_id,operator_id,state,outcome,finished_at) select gen_random_uuid(),$1,'"+operator+"','held','payment_detected',now()","delete from sitting_payment_resolutions where attempt_id=$1 and outcome='payment_detected'"],
    ["update sitting_payment_attempts set claim=gen_random_uuid(),lease_until=now()+interval '2 minutes' where id=$1","update sitting_payment_attempts set claim=null,lease_until=null where id=$1"],
    ["update sitting_checkout_cancellations set claim=gen_random_uuid(),lease_until=now()+interval '2 minutes' where attempt_id=$1","update sitting_checkout_cancellations set claim=null,lease_until=null where attempt_id=$1"],
    ["update sitting_checkout_refusal_closures set action='decline' where attempt_id=$1","update sitting_checkout_refusal_closures set action='withdraw' where attempt_id=$1"],
    ["update sitting_checkout_cancellations set result='review' where attempt_id=$1","update sitting_checkout_cancellations set result='creation_rejected' where attempt_id=$1"],
   ];
   const f=await closed('withdraw');
   for(const [apply,revert] of tamper){
    // Simulation directe d'un état incohérent : déclencheurs neutralisés le temps de l'écriture.
    await db.exec('set session_replication_role=replica');
    try{await db.query(apply,[f.a.saved.id]);}finally{await db.exec('set session_replication_role=origin');}
    try{assert.equal((await blockers(f.o)).paiement,1,apply);await insertRejected(f.o,/Paiement à rapprocher/);}
    finally{await db.query(revert,[f.a.saved.id]);}
    assert.deepEqual(await blockers(f.o),{});
   }
   // Sans clôture auditée, le même état terminal ne suffit pas.
   const audit=(await db.query('delete from sitting_checkout_refusal_closures where attempt_id=$1 returning *',[f.a.saved.id])).rows[0];
   try{assert.equal((await blockers(f.o)).paiement,1);await insertRejected(f.o,/Paiement à rapprocher/);}
   finally{await db.query('insert into sitting_checkout_refusal_closures(attempt_id,operator_id,operator_session_id,stripe_request_id,evidence_sha256,reason,action,reviewed_at) values($1,$2,$3,$4,$5,$6,$7,$8)',
    [audit.attempt_id,audit.operator_id,audit.operator_session_id,audit.stripe_request_id,audit.evidence_sha256,audit.reason,audit.action,audit.reviewed_at]);}
   await insertAccepted(f.o);
   // Un ancien événement Stripe tardif ne peut rien enregistrer sur une tentative sans session.
   await assert.rejects(server('select record_sitting_payment($1)',[JSON.stringify(f.receipt)]),e=>e.code==='55P03');
   await assert.rejects(server('select attach_sitting_checkout($1,$2)',[f.a.saved.id,f.session]),e=>e.code==='55000');
   assert.deepEqual(await blockers(f.o),{});
  });
  await t.test('worker : un signal financier apparu après acceptation arrête anonymisation, fichiers et identité',async()=>{
   const f=await closed('withdraw');await request(f.o);
   const claim=uuid();await db.query("update account_deletions set claim=$2,lease_until=now()+interval '5 minutes' where user_id=$1",[f.o,claim]);
   await db.query("insert into storage.objects(bucket_id,name,owner_id) values('pet-photos',$1,$2)",[f.o+'/photo.jpg',f.o]);
   const signal="insert into sitting_payment_events(event_id,attempt_id,stripe_account,event_type,result) values('evt_signal'||replace($2::text,'-',''),$1,$3,'checkout.session.completed','review')";
   await db.query(signal,[f.a.saved.id,uuid(),f.account]);
   await assert.rejects(server('select clean_account_data($1,$2)',[f.o,claim]),e=>e.code==='23503');
   const profile=(await db.query('select name from profiles where id=$1',[f.o])).rows[0].name;assert.notEqual(profile,'Compte supprimé');
   assert.equal((await db.query('select cleaned_at from account_deletions where user_id=$1',[f.o])).rows[0].cleaned_at,null);
   await assert.rejects(server('select * from account_deletion_files($1,$2)',[f.o,claim]),e=>e.code==='23503');
   // Signal retiré (simulation) : l'anonymisation prévue s'exécute, puis un nouveau signal bloque encore fichiers et identité.
   await db.query("delete from sitting_payment_events where attempt_id=$1",[f.a.saved.id]);
   await server('select clean_account_data($1,$2)',[f.o,claim]);
   assert.equal((await db.query('select name from profiles where id=$1',[f.o])).rows[0].name,'Compte supprimé');
   assert.equal((await server('select * from account_deletion_files($1,$2)',[f.o,claim])).length,1);
   await db.query(signal,[f.a.saved.id,uuid(),f.account]);
   await assert.rejects(server('select * from account_deletion_files($1,$2)',[f.o,claim]),e=>e.code==='23503');
   await db.query("delete from sitting_payment_events where attempt_id=$1",[f.a.saved.id]);
   // Historique financier et partagé conservé, sans cascade.
   for(const [sql,n] of [['select count(*)::int n from sitting_payment_attempts where id=$1',1],['select count(*)::int n from sitting_checkout_cancellations where attempt_id=$1',1],
    ['select count(*)::int n from sitting_checkout_refusal_closures where attempt_id=$1',1],['select count(*)::int n from sitting_requests r join sitting_payment_attempts a on a.sitting_id=r.id where a.id=$1',1]])
    assert.equal((await db.query(sql,[f.a.saved.id])).rows[0].n,n,sql);
   const after=(await db.query('select payment_state,amount_cents,stripe_account from sitting_payment_attempts where id=$1',[f.a.saved.id])).rows[0];
   assert.deepEqual(after,{payment_state:'failed',amount_cents:f.a.saved.request.units*2000,stripe_account:f.account});
  });
  await t.test('worker : garde close avec un message, anonymisation, fichiers et identité menés à terme',async()=>{
   await db.exec("alter table auth.users add column if not exists deleted_at timestamptz");
   const snapshot=async f=>({
    attempt:(await db.query('select * from sitting_payment_attempts where id=$1',[f.a.saved.id])).rows[0],
    cancellation:(await db.query('select * from sitting_checkout_cancellations where attempt_id=$1',[f.a.saved.id])).rows[0],
    closure:(await db.query('select * from sitting_checkout_refusal_closures where attempt_id=$1',[f.a.saved.id])).rows[0],
    request:(await db.query('select id,owner_id,sitter_id,pet_id,service,starts_at,ends_at,units,unit_price_cents,status,cancelled_by,responded_at,paid_at,created_at,updated_at from sitting_requests where id=$1',[f.r.id])).rows[0]});
   for(const action of ['withdraw','decline']){
    const f=await closed(action,'Message de garde à anonymiser');
    assert.equal((await db.query('select message from sitting_requests where id=$1',[f.r.id])).rows[0].message,'Message de garde à anonymiser');
    const before=await snapshot(f);
    await request(f.o);
    const claim=uuid();await db.query("update account_deletions set claim=$2,lease_until=now()+interval '5 minutes' where user_id=$1",[f.o,claim]);
    await db.query("insert into storage.objects(bucket_id,name,owner_id) values('pet-photos',$1,$2)",[f.o+'/photo.jpg',f.o]);
    await server('select clean_account_data($1,$2)',[f.o,claim]);
    const r=(await db.query('select message,cancel_note from sitting_requests where id=$1',[f.r.id])).rows[0];
    assert.deepEqual(r,{message:null,cancel_note:null});
    assert.notEqual((await db.query('select cleaned_at from account_deletions where user_id=$1',[f.o])).rows[0].cleaned_at,null);
    assert.equal((await db.query('select name from profiles where id=$1',[f.o])).rows[0].name,'Compte supprimé');
    // Montants, statuts, preuves et participants : identiques, seul le texte personnel a disparu.
    assert.deepEqual(await snapshot(f),before);
    // Rejeu du nettoyage : sans effet ni erreur.
    await server('select clean_account_data($1,$2)',[f.o,claim]);
    // Fichiers via l'API Storage (simulée), puis effacement Auth simulé et fin.
    const files=await server('select * from account_deletion_files($1,$2)',[f.o,claim]);
    assert.deepEqual(files,[{bucket:'pet-photos',path:f.o+'/photo.jpg'}]);
    await db.query('delete from storage.objects where owner_id=$1',[f.o]);
    assert.equal((await server('select * from account_deletion_files($1,$2)',[f.o,claim])).length,0);
    await db.query('update auth.users set deleted_at=now() where id=$1',[f.o]);
    await server('select finish_account_deletion($1,$2,true)',[f.o,claim]);
    assert.notEqual((await db.query('select completed_at from account_deletions where user_id=$1',[f.o])).rows[0].completed_at,null);
    assert.deepEqual(await snapshot(f),before);
   }
  });
  await t.test('exception de nettoyage strictement limitée',async()=>{
   const f=await closed('withdraw','Message conservé hors suppression');
   const p7101=e=>e.code==='P7101';
   // Sans suppression acceptée ni bail actif du worker : refus.
   await assert.rejects(server('update sitting_requests set message=null where id=$1',[f.r.id]),p7101);
   await request(f.o);
   await assert.rejects(db.query('update sitting_requests set message=null where id=$1',[f.r.id]),p7101);
   await db.query("update account_deletions set claim=gen_random_uuid(),lease_until=now()-interval '1 second' where user_id=$1",[f.o]);
   await assert.rejects(db.query('update sitting_requests set message=null where id=$1',[f.r.id]),p7101);
   await db.query("update account_deletions set lease_until=now()+interval '5 minutes' where user_id=$1",[f.o]);
   // Bail actif : toute autre modification reste refusée, même accompagnée de l'effacement.
   for(const change of ["status='accepted'","units=units+1","unit_price_cents=unit_price_cents+1","paid_at=now()","message='Autre texte'","message=null,updated_at=now()","message=null,cancelled_by=owner_id"])
    await assert.rejects(db.query('update sitting_requests set '+change+' where id=$1',[f.r.id]),p7101,change);
   await assert.rejects(db.query('delete from sitting_requests where id=$1',[f.r.id]),p7101);
   // Preuve devenue contradictoire : l'exception disparaît.
   await db.query("insert into sitting_payment_events(event_id,attempt_id,stripe_account,event_type,result) values('evt_x'||replace(gen_random_uuid()::text,'-',''),$1,$2,'checkout.session.expired','expired')",[f.a.saved.id,f.account]);
   await assert.rejects(db.query('update sitting_requests set message=null where id=$1',[f.r.id]),p7101);
   await db.query('delete from sitting_payment_events where attempt_id=$1',[f.a.saved.id]);
   await db.query('update sitting_requests set message=null where id=$1',[f.r.id]);
   // Tentative non close (expiration coordonnée) d'un compte en suppression forcée : jamais d'exception.
   const expired=await fixture(true,'Texte expiration'),c=await cancel(expired,'withdraw');
   await server("select finish_sitting_checkout_cancellation($1,$2,'expired')",[expired.a.saved.id,c.claim]);
   await db.exec('set session_replication_role=replica');
   try{await db.query("insert into account_deletions(user_id,claim,lease_until) values($1,gen_random_uuid(),now()+interval '5 minutes')",[expired.o]);}
   finally{await db.exec('set session_replication_role=origin');}
   await assert.rejects(db.query('update sitting_requests set message=null where id=$1',[expired.r.id]),p7101);
   await db.query('delete from account_deletions where user_id=$1',[expired.o]);
  });
  await t.test('accès : aucune nouvelle fonction exposée, diagnostic seul accordé au titulaire',async()=>{
   const f=await closed('withdraw');
   for(const role of ['anon','authenticated','service_role']){
    await assert.rejects(as(role,f.o,'select sitting_attempt_closed_unpaid($1)',[f.a.saved.id]),/permission denied/);
    for(const sql of ['select account_open_payment_attempts($1)','select require_account_deletion_financially_clear($1)'])
     await assert.rejects(as(role,f.o,sql,[f.o]),/permission denied/);
   }
   await assert.rejects(as('anon',null,'select * from account_deletion_blockers()'),/permission denied/);
   for(const name of ['sitting_attempt_closed_unpaid','account_open_payment_attempts','require_account_deletion_financially_clear','guard_account_deletion_cleaning','guard_checkout_account_deletion','account_deletion_blockers','account_deletion_files']){
    const p=(await db.query('select prosecdef,proconfig from pg_proc where proname=$1',[name])).rows;
    assert.equal(p.length,1,name);assert.equal(p[0].prosecdef,true,name);assert.ok(p[0].proconfig.includes('search_path=""'),name);
   }
  });
  await t.test('autres blocages inchangés',async()=>{
   const source=async name=>(await db.query('select prosrc from pg_proc where proname=$1',[name])).rows[0].prosrc;
   const availability=await readFile(new URL('../migrations/20261125090833_sitter_availability.sql',import.meta.url),'utf8');
   assert.ok(availability.includes((await source('account_deletion_blockers_for')).trim()));
   const deletion=await readFile(new URL('../migrations/20261125085916_account_deletion.sql',import.meta.url),'utf8');
   for(const name of ['request_account_deletion','clean_account_data','finish_account_deletion','claim_account_deletion'])assert.ok(deletion.includes((await source(name)).trim()),name);
   const stripe=await readFile(new URL('../migrations/20261125135930_sitter_stripe_onboarding.sql',import.meta.url),'utf8');
   assert.ok(stripe.includes((await source('guard_stripe_account_deletion')).trim()));
   // Une clôture n'efface pas une garde encore ouverte ailleurs.
   const f=await closed('withdraw'),other=uuid(),pet=uuid();
   await db.query("insert into pets(id,owner_id,name,species) values($1,$2,'Autre animal','chien')",[pet,f.o]);
   await as('authenticated',f.o,"select * from create_sitting_request($1,$2,'visite',now()+interval '5 days',now()+interval '6 days',null,$3)",[f.s,pet,other]);
   assert.deepEqual(await blockers(f.o),{garde:1});
   await assert.rejects(request(f.o),e=>e.code==='23503');assert.equal(await pending(f.o),0);
  });
 }finally{await db.close();}
});

// Contrôles d'installation de 20261218142649 (fichier initial 20261202164042) : base dans l'ordre DEV jusqu'à 20261209123859, avec données réelles de test.
test('contrôles d’installation : avant, après, empreintes, retour arrière et réapplication',async t=>{
 const { PGlite }=await import('@electric-sql/pglite');
 const { readdir }=await import('node:fs/promises');
 const file=name=>readFile(new URL(name,import.meta.url),'utf8');
 const target='20261218142649_account_deletion_closed_payments.sql';
 const db=new PGlite();
 await db.exec((await file('./meetings-fixture.mjs')).match(/await db\.exec\(`([\s\S]*?)`\);/)[1]);
 for(const name of (await readdir(new URL('../migrations/',import.meta.url))).filter(n=>n.endsWith('.sql')).sort()){
  if(name>='20261218142649'||name.endsWith('_android_push_scheduler.sql'))continue;
  let sql=await file('../migrations/'+name);
  if(name.includes('0002_rate'))sql=sql.replace(/create extension if not exists pg_cron;[\s\S]*?(?=-- ═══ IDEMPOTENCE)/,'');
  await db.exec(sql);
  if(name.includes('0002_rate'))await db.exec('grant all on all tables in schema public to anon,authenticated,service_role; grant usage,select on all sequences in schema public to anon,authenticated,service_role;');
 }
 const migration=await file('../migrations/'+target),rollback=await file('../operations/rollback_account_deletion_closed_payments.sql');
 const pre=await file('../checks/account-deletion-closed-payments-preflight.sql'),post=await file('../checks/account-deletion-closed-payments-postflight.sql');
 const print=await file('../checks/account-deletion-closed-payments-fingerprint.sql');
 const as=async(role,user,sql,args=[])=>{await db.exec('set role '+role);try{await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user??'']);return(await db.query(sql,args)).rows;}finally{await db.exec('reset role;reset request.jwt.claim.sub');}};
 const server=(sql,args=[])=>as('service_role',null,sql,args);
 // Exécution « production » : la session est forcée en lecture seule, le contrôle ne peut rien écrire.
 const run=async sql=>{await db.exec('set default_transaction_read_only=on');try{return (await db.exec(sql)).filter(r=>r.fields.length).map(r=>r.rows);}finally{await db.exec('rollback');await db.exec('set default_transaction_read_only=off');}};
 // Altération temporaire dans une transaction annulée ; le contrôle doit la refuser.
 const refuses=async(change,sql,pattern)=>{await db.exec('begin');try{await db.exec(change);await assert.rejects(db.exec(sql),pattern,change);}finally{await db.exec('rollback');}};
 const fixture=async(attach=true,message=null)=>{
  const o=uuid(),s=uuid(),p=uuid(),os=uuid(),ss=uuid();
  await db.query('insert into auth.users(id) values($1),($2)',[o,s]);
  await db.query("insert into private_beta_members(user_id,expires_at,accepted_at,notice_version,declared_adult) values($1,null,now(),'2026-11-17',true),($2,null,now(),'2026-11-17',true)",[o,s]);
  await db.query('insert into auth.sessions(id,user_id) values($1,$2),($3,$4)',[os,o,ss,s]);
  await db.query("insert into pets(id,owner_id,name,species) values($1,$2,'Animal fictif','chien')",[p,o]);
  await as('authenticated',s,"select save_sitter_profile('particulier','Présentation fictive suffisamment longue.','Lille',50,3,array['chien'],20,'jardin_clos',$1,true)",[JSON.stringify([{service:'visite',price_cents:2000}])]);
  const account='acct_'+s.replaceAll('-','');
  await db.query("insert into sitter_stripe_accounts(user_id,platform_id,stripe_account_id) values($1,'acct_1UfdgzLRlPFxqD3K',$2)",[s,account]);
  const r=(await as('authenticated',o,"select * from create_sitting_request($1,$2,'visite',now()+interval '2 days',now()+interval '3 days',$4,$3)",[s,p,uuid(),message]))[0];
  await as('authenticated',s,"select update_sitting_request($1,'accept')",[r.id]);
  const a=(await server('select prepare_sitting_checkout($1,$2,$3,1250,3600) result',[r.id,o,os]))[0].result;
  const session='cs_test_'+a.saved.id.replaceAll('-',''),amount=a.saved.request.units*2000;
  if(attach)await server('select attach_sitting_checkout($1,$2)',[a.saved.id,session]);
  await server('select release_sitting_checkout($1,$2)',[a.saved.id,a.claim]);
  const receipt={event:'evt_'+uuid().replaceAll('-',''),type:'checkout.session.completed',account,created:a.saved.prepared_at,attempt:a.saved.id,reference:a.saved.id,
   session,livemode:false,mode:'payment',currency:'eur',amount,expires:a.saved.expires_at,session_status:'complete',payment_status:'paid',paid_event:true,charge_ok:true,
   intent:'pi_'+a.saved.id.replaceAll('-',''),intent_status:'succeeded',intent_livemode:false,intent_currency:'eur',intent_amount:amount,received:amount,fee:amount/8,intent_attempt:a.saved.id};
  return {o,s,os,ss,r,a,receipt,account};
 };
 try{
  // Jeu de données : paiement historique, clôture prouvée avec message, tentative en review, compte Stripe gardien.
  const operator=uuid(),sid=uuid();
  await db.query('insert into auth.users(id) values($1)',[operator]);
  await db.query('insert into auth.sessions(id,user_id) values($1,$2)',[sid,operator]);
  await db.query('insert into sitting_payment_operators(user_id,active) values($1,true)',[operator]);
  const paid=await fixture(true);
  assert.equal((await server('select record_sitting_payment($1) result',[JSON.stringify(paid.receipt)]))[0].result,'paid');
  const reviewed=await fixture(false);
  const cancel=async(f,action)=>(await server('select prepare_sitting_checkout_cancellation($1,$2,$3,$4) result',[f.r.id,action==='withdraw'?f.o:f.s,action==='withdraw'?f.os:f.ss,action]))[0].result;
  const c1=await cancel(reviewed,'withdraw');
  await server("select finish_sitting_checkout_cancellation($1,$2,'reconciliation_required')",[reviewed.a.saved.id,c1.claim]);
  const closed=await fixture(false,'Message de garde');
  const c2=await cancel(closed,'decline');
  await server("select finish_sitting_checkout_cancellation($1,$2,'reconciliation_required')",[closed.a.saved.id,c2.claim]);
  await db.query('update sitting_payment_attempts set prepared_at=prepared_at-7200,expires_at=expires_at-7200 where id=$1',[closed.a.saved.id]);
  const proof={request_id:'req_'+uuid().replaceAll('-',''),sha256:'a'.repeat(64),http_status:400,error_type:'invalid_request_error',error_param:'payment_method_types',
   reason:'unsupported_payment_method_types',all_creation_requests_reviewed:true,no_session_created:true,account:closed.account,idempotency_key:'furrix-sitting-checkout-v1-'+closed.a.saved.id};
  assert.equal((await db.query('select close_rejected_sitting_checkout($1,$2,$3,$4) result',[closed.a.saved.id,operator,sid,JSON.stringify(proof)])).rows[0].result,'closed');

  await t.test('avant installation : état attendu reconnu, divergences refusées',async()=>{
   const [rows]=await run(pre);
   assert.equal(rows[0].etat,'a_installer');assert.equal(rows[0].tentatives,3);assert.equal(rows[0].tentatives_payees,1);assert.equal(rows[0].clotures_attestees,1);
   await assert.rejects(run(post),/Fonction absente/);
   const cases=[
    ["create or replace function public.guard_checkout_account_deletion() returns trigger language plpgsql security definer set search_path='' as $$begin return new;end $$",/Définition inattendue de public.guard_checkout_account_deletion/],
    ["create or replace function public.clean_account_data(p_user uuid,p_claim uuid) returns void language plpgsql security definer set search_path='' as $$begin end $$",/Définition inattendue de public.clean_account_data/],
    ['alter table account_deletions disable trigger checkout_account_deletion',/Déclencheur/],
    ['drop trigger sitting_checkout_request on sitting_requests',/Déclencheur/],
    ['grant execute on function public.account_deletion_files(uuid,uuid) to authenticated',/Droits inattendus/],
    ['grant execute on function public.guard_sitting_checkout_request() to public',/PUBLIC ouverte/],
    ['grant select on sitting_checkout_refusal_closures to authenticated',/Accès applicatif excessif/],
    ["create function public.sitting_attempt_closed_unpaid(uuid) returns boolean language sql as 'select false'",/Installation partielle/],
    ["update account_deletions set lease_until=now() where false; insert into auth.users(id) values('00000000-0000-4000-8000-000000000001'); insert into profiles(id) values('00000000-0000-4000-8000-000000000001') on conflict do nothing; set session_replication_role=replica; insert into account_deletions(user_id,claim,lease_until) values('00000000-0000-4000-8000-000000000001',gen_random_uuid(),now()+interval '5 minutes'); set session_replication_role=origin",/Traitement en cours/],
    ['create schema supabase_migrations; create table supabase_migrations.schema_migrations(version text primary key,name text)',/version 20261202142831 absente/],
    ["create schema supabase_migrations; create table supabase_migrations.schema_migrations(version text primary key,name text); insert into supabase_migrations.schema_migrations values('20261202142831','sitting_checkout_refusal_closure'),('20261207120000','account_deletion_closed_payments')",/enregistrée alors que ses définitions sont absentes/],
   ];
   for(const [change,pattern] of cases)await refuses(change,pre,pattern);
   // Bail de paiement actif : signalé, jamais réparé.
   await refuses("set session_replication_role=replica; update sitting_payment_attempts set claim=gen_random_uuid(),lease_until=clock_timestamp()+interval '2 minutes' where id='"+paid.a.saved.id+"'",pre,/Traitement en cours/);
  });
  let before;
  await t.test('installation puis contrôle après : données historiques conservées et cohérentes',async()=>{
   before=(await run(print))[0];
   await db.exec(migration);
   assert.deepEqual((await run(print))[0],before);
   const [rows]=await run(post);
   assert.deepEqual(rows[0],{tentatives:3,tentatives_payees:1,tentatives_closes_prouvees:1,tentatives_bloquantes:2,clotures_attestees:1,suppressions_en_attente:0,diagnostics_compares:6});
   assert.equal((await run(pre))[0][0].etat,'deja_installee');
   // Historique enregistré sous une version attribuée différente : reconnu.
   await db.exec('begin');
   try{
    await db.exec("create schema supabase_migrations; create table supabase_migrations.schema_migrations(version text primary key,name text); insert into supabase_migrations.schema_migrations values('20261202142831','sitting_checkout_refusal_closure'),('20261207120000','account_deletion_closed_payments')");
    await db.exec(post.replace(/^begin read only;$/m,'').replace(/^rollback;$/m,''));
    await assert.rejects(db.exec("insert into supabase_migrations.schema_migrations values('20261202164042','account_deletion_closed_payments');"+post.replace(/^begin read only;$/m,'').replace(/^rollback;$/m,'')),/2 enregistrement/);
   }finally{await db.exec('rollback');}
  });
  await t.test('après installation : altérations refusées',async()=>{
   const cases=[
    ['grant execute on function public.sitting_attempt_closed_unpaid(uuid) to service_role',/Fonction interne .* exécutable par service_role/],
    ['grant execute on function public.account_open_payment_attempts(uuid) to authenticated',/exécutable par authenticated/],
    ['grant execute on function public.require_account_deletion_financially_clear(uuid) to public',/PUBLIC ouverte/],
    ['revoke execute on function public.account_deletion_blockers() from authenticated',/inaccessible au titulaire/],
    ['revoke execute on function public.clean_account_data(uuid,uuid) from service_role',/Accès serveur retiré/],
    ['grant insert on sitting_payment_attempts to service_role',/Accès inattendu/],
    ['grant update on account_deletions to authenticated',/Écriture applicative/],
    ["alter function public.sitting_attempt_closed_unpaid(uuid) set search_path=public",/Configuration inattendue/],
    ["alter function public.account_open_payment_attempts(uuid) security invoker",/Configuration inattendue/],
    ["alter function public.sitting_attempt_closed_unpaid(uuid) volatile",/volatilité/],
    ["create or replace function public.sitting_attempt_closed_unpaid(p_attempt uuid) returns boolean language sql stable security definer set search_path='' as $$ select true $$",/Définition inattendue de public.sitting_attempt_closed_unpaid/],
    ["create or replace function public.guard_sitting_checkout_request() returns trigger language plpgsql security definer set search_path='' as $$begin return new;end $$",/Définition inattendue de public.guard_sitting_checkout_request/],
    ['alter table account_deletions disable trigger account_deletion_financial_cleaning',/Déclencheur/],
    ['drop trigger account_deletion_financial_cleaning on account_deletions',/Déclencheur/],
    ["drop trigger account_deletion_financial_cleaning on account_deletions; create trigger account_deletion_financial_cleaning before update on account_deletions for each row execute function public.guard_account_deletion_cleaning()",/Déclencheur/],
    ['alter table account_deletions disable trigger stripe_account_deletion',/Déclencheur/],
    // État incohérent : preuve contredite, suppression acceptée malgré une tentative ouverte, paiement dégradé.
    ["set session_replication_role=replica; insert into sitting_payment_events(event_id,attempt_id,stripe_account,event_type,result) values('evt_contradiction','"+closed.a.saved.id+"','"+closed.account+"','checkout.session.expired','expired')",/Clôture attestée/],
    ["set session_replication_role=replica; insert into account_deletions(user_id) values('"+reviewed.o+"')",/Suppression acceptée malgré un blocage financier/],
    ["set session_replication_role=replica; update sitting_payment_attempts set paid_at=paid_at+interval '1 second' where id='"+paid.a.saved.id+"'",/Paiement encaissé incohérent/],
   ];
   for(const [change,pattern] of cases)await refuses(change,post,pattern);
   // Retour arrière vers une ancienne définition : l'état n'est plus reconnu comme installé.
   await refuses("create or replace function public.account_deletion_files(p_user uuid,p_claim uuid) returns table(bucket text,path text) language plpgsql security definer set search_path='' as $$begin return;end $$",pre,/Définition inattendue de public.account_deletion_files/);
  });
  await t.test('suppression acceptée pour la clôture prouvée : contrôle après toujours conforme',async()=>{
   await server('select request_account_deletion($1)',[closed.o]);
   assert.equal((await run(post))[0][0].suppressions_en_attente,1);
   await db.exec('begin');try{await db.exec('delete from account_deletions');}finally{await db.exec('rollback');}
  });
  await t.test('retour arrière puis réapplication',async()=>{
   await db.exec('delete from account_deletions');
   await db.exec(rollback);
   assert.equal((await run(pre))[0][0].etat,'a_installer');
   await assert.rejects(run(post),/Fonction absente/);
   assert.deepEqual((await run(print))[0],before);
   await db.exec(migration);
   assert.equal((await run(post))[0][0].tentatives_closes_prouvees,1);
   assert.equal((await run(pre))[0][0].etat,'deja_installee');
  });
 }finally{await db.close();}
});
