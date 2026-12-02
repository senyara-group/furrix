// Concurrence réelle : plusieurs sessions PostgreSQL simultanées, impossible à reproduire avec PGlite.
// Lancement : FURRIX_TEST_PG_URL=postgres://postgres@hôte:port/postgres npm run test:pg
// L'URL doit viser un serveur jetable : une base temporaire y est créée puis supprimée. Jamais Supabase DEV.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID as uuid } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import pg from 'pg';

const url = process.env.FURRIX_TEST_PG_URL;
const N = Number(process.env.FURRIX_TEST_PAIRS ?? 100);
if (!Number.isInteger(N) || N < 10 || N > 100) throw Error('FURRIX_TEST_PAIRS doit être compris entre 10 et 100.');

async function prepare() {
  const name = `furrix_concurrency_${process.pid}`;
  const root = new pg.Client({ connectionString: url }); await root.connect();
  await root.query(`drop database if exists ${name} with (force)`); await root.query(`create database ${name}`);
  for (const role of ['anon', 'authenticated']) await root.query(`do $$begin if not exists(select 1 from pg_roles where rolname='${role}') then create role ${role} nologin; end if; end$$`);
  await root.query(`do $$begin if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if; end$$`);
  const target = new URL(url); target.pathname = `/${name}`;
  const admin = new pg.Client({ connectionString: target.toString() }); await admin.connect();
  await admin.query(`
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key, raw_user_meta_data jsonb default '{}');
    create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id),not_after timestamptz);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner_id text);
    alter table storage.objects enable row level security;
    create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1] $$;
    create function storage.extension(name text) returns text language sql immutable as $$ select reverse(split_part(reverse(name),'.',1)) $$;
    grant usage on schema public,auth,storage to anon,authenticated,service_role;
    grant select,insert,update,delete on storage.objects to anon,authenticated,service_role;`);
  const dir = new URL('../migrations/', import.meta.url);
  for (const file of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
 // pg_net, Vault et pg_cron : intégration contrôlée sur DEV, absente du PostgreSQL local.
 if(file.endsWith('_android_push_scheduler.sql'))continue;
    // Contrôle négatif explicite : prouver les régressions sans la seule migration corrective.
    if(process.env.FURRIX_TEST_OMIT_SITTING_RECOVERY==='1'&&file.endsWith('_sitting_concurrency_recovery.sql'))continue;
    let sql = await readFile(new URL(file, dir), 'utf8');
    if (file.includes('0002_rate')) sql = sql.replace(/create extension if not exists pg_cron;[\s\S]*?(?=-- ═══ IDEMPOTENCE)/, '');
    await admin.query(sql);
    if (file.includes('0002_rate')) await admin.query('grant all on all tables in schema public to anon,authenticated,service_role; grant usage,select on all sequences in schema public to anon,authenticated,service_role;');
  }
  const drop = async () => { await admin.end(); await root.query(`drop database if exists ${name} with (force)`); await root.end(); };
  return { admin, target: target.toString(), drop };
}

/** Une connexion par appel, une transaction par appel, comme une requête PostgREST authentifiée. */
function caller(target, uid) {
  return async (sql, params = []) => {
    const c = new pg.Client({ connectionString: target }); await c.connect();
    try {
      await c.query('begin'); await c.query('set local role authenticated');
      await c.query("select set_config('request.jwt.claim.sub',$1,true)", [uid]);
      const { rows } = await c.query(sql, params); await c.query('commit'); return rows;
    } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { await c.end(); }
  };
}

test('rencontres : concurrence sur plusieurs sessions PostgreSQL', { skip: url ? false : 'FURRIX_TEST_PG_URL absent' }, async (t) => {
  const { admin, target, drop } = await prepare();
  try {
    const users = Array.from({ length: 2 * N + 1 }, () => uuid()), pets = users.map(() => uuid());
    await admin.query('insert into auth.users(id) select unnest($1::uuid[])', [users]);
    await admin.query(`insert into pets(id,owner_id,name,species) select p,o,'Test','chien' from unnest($1::uuid[],$2::uuid[]) t(p,o)`, [pets, users]);
    await admin.query(`insert into private_beta_members(user_id,expires_at,accepted_at,notice_version,declared_adult) select unnest($1::uuid[]),now()+interval '1 day',now(),'2026-11-17',true`, [users]);
    const as = users.map((u) => caller(target, u));
    const like = (i, j) => as[i]("select swipe_and_match($1,$2,'right') id", [pets[i], pets[j]]).then((r) => r[0].id);
    const count = async (sql) => (await admin.query(sql)).rows[0].n;


    await t.test('push : deux serveurs réclament des lots distincts sans attendre le verrou du premier',async()=>{
      const sid=uuid(),d1=uuid(),d2=uuid(),alert=uuid();
      await admin.query('insert into auth.sessions(id,user_id) values($1,$2)',[sid,users[1]]);
      await admin.query('insert into android_push_devices(id,user_id,session_id,token) values($1,$3,$4,$5),($2,$3,$4,$6)',[d1,d2,users[1],sid,'test-token-one-concurrent','test-token-two-concurrent']);
      await as[1]('select set_lost_alert_sector(true,50.63,3.06,25)');
      await as[0]("select publish_lost_alert($1,$2,'Lille',50.63,3.06,now(),'Collier','Calme',25)",[alert,pets[0]]);
      const first=new pg.Client({connectionString:target}),second=new pg.Client({connectionString:target});await first.connect();await second.connect();
      try{await first.query('begin');await first.query('set local role service_role');const a=await first.query('select * from claim_android_push(1)');
        await second.query('set statement_timeout=2000');await second.query('set role service_role');const b=await second.query('select * from claim_android_push(1)');
        assert.equal(a.rows.length,1);assert.equal(b.rows.length,1);assert.notEqual(a.rows[0].job_id,b.rows[0].job_id);await first.query('commit');
      }finally{await first.query('rollback');await first.end();await second.end();}
    });

    await t.test('j’aime réciproques simultanés : exactement un match par paire, jamais perdu', async () => {
      const results = await Promise.all(Array.from({ length: N }, (_, k) => Promise.all([like(2 * k, 2 * k + 1), like(2 * k + 1, 2 * k)])));
      assert.equal(await count('select count(*)::int n from matches'), N);
      for (const [x, y] of results) assert.ok(!!x !== !!y, 'seul le second j’aime constate le match');
    });

    await t.test('rejeux simultanés après match : même identifiant, aucun doublon', async () => {
      const results = await Promise.all(Array.from({ length: N }, (_, k) => Promise.all([like(2 * k, 2 * k + 1), like(2 * k, 2 * k + 1), like(2 * k + 1, 2 * k)])));
      for (const ids of results) { assert.equal(new Set(ids).size, 1); assert.ok(ids[0]); }
      assert.equal(await count('select count(*)::int n from matches'), N);
    });

    await t.test('décisions contradictoires simultanées : une seule retenue, l’autre refusée', async () => {
      const lone = 2 * N;
      for (let k = 0; k < 10; k++) {
        await admin.query('delete from swipes where pet_id=$1', [pets[lone]]);
        const out = await Promise.allSettled([
          as[lone]("select swipe_and_match($1,$2,'left')", [pets[lone], pets[k]]),
          as[lone]("select swipe_and_match($1,$2,'right')", [pets[lone], pets[k]]),
        ]);
        assert.equal(out.filter((o) => o.status === 'fulfilled').length, 1);
        assert.equal(out.find((o) => o.status === 'rejected').reason.code, '23505');
        assert.equal(await count(`select count(*)::int n from swipes where pet_id='${pets[lone]}'`), 1);
      }
    });

    await t.test('même message envoyé en parallèle : une seule ligne, même réponse', async () => {
      const { rows } = await admin.query('select m.id, a.owner_id from matches m join pets a on a.id=m.pet_a limit 20');
      for (const match of rows) {
        const request = uuid(), send = caller(target, match.owner_id);
        const out = await Promise.all(Array.from({ length: 5 }, () => send('select id from send_match_message($1,$2,$3)', [match.id, 'Bonjour', request])));
        assert.equal(new Set(out.map((r) => r[0].id)).size, 1);
      }
      assert.equal(await count('select count(*)::int n from messages'), rows.length);
    });

    await t.test('fermeture et blocage : les écritures concurrentes attendent puis sont refusées', async () => {
      const { rows } = await admin.query('select m.id,a.owner_id,b.owner_id other,a.id pet_a,b.id pet_b from matches m join pets a on a.id=m.pet_a join pets b on b.id=m.pet_b order by m.id limit 2');
      for (const [i, match] of rows.entries()) {
        const waiting=[];
        const slot=new Date(Date.now()+86400000*4).toISOString();
        const [proposal]=await caller(target,match.owner_id)("select id from create_meeting_proposal($1,'balade','Parc',$2::timestamptz[],null,$3)",[match.id,[slot],uuid()]);
        try {
          await admin.query('begin');
          await admin.query("select set_config('request.jwt.claim.sub',$1,true)",[match.owner_id]);
          if(i===0) await admin.query('select end_pet_match($1)',[match.id]);
          else await admin.query("select report_or_block_match($1,'','',false)",[match.id]);
          const queries=[
            ['select send_match_message($1,$2,$3)',[match.id,'Arrive trop tard',uuid()]],
            ["select create_meeting_proposal($1,'balade','Parc',$2::timestamptz[],null,$3)",[match.id,[new Date(Date.now()+86400000*4).toISOString()],uuid()]],
            ["select swipe_and_match($1,$2,'right')",[match.pet_b,match.pet_a]],
            ["select update_meeting_proposal($1,'accept',$2,null)",[proposal.id,slot]],
          ];
          for (const [sql,params] of queries) {
            const client=new pg.Client({connectionString:target});await client.connect();
            await client.query('set statement_timeout=10000');await client.query('set role authenticated');
            await client.query("select set_config('request.jwt.claim.sub',$1,false)",[match.other]);
            const outcome=client.query(sql,params).then(()=>({ok:true}),error=>({ok:false,code:error.code}));
            waiting.push({client,outcome});
          }
          // Observe les verrous du serveur : pas de simple temporisation supposée prouver une course.
          const deadline=Date.now()+5000;
          while(true) {
            await admin.query('select pg_stat_clear_snapshot()');
            const states=await admin.query("select count(*)::int n from pg_stat_activity where pid=any($1::int[]) and wait_event='advisory'",[waiting.map(w=>w.client.processID)]);
            if(states.rows[0].n===waiting.length)break;
            assert.ok(Date.now()<deadline,'les quatre écritures doivent attendre le verrou');
            await new Promise(resolve=>setTimeout(resolve,20));
          }
          await admin.query('commit');
          for(const item of waiting)assert.deepEqual(await item.outcome,{ok:false,code:'42501'});
          assert.equal((await admin.query("select count(*)::int n from messages where text='Arrive trop tard'")).rows[0].n,0);
          assert.equal((await caller(target,match.other)('select * from list_my_matches($1)',[match.id])).length,0);
        } finally {
          await admin.query('rollback');
          for(const item of waiting){await item.outcome;await item.client.end();}
        }
      }
    });

    // Demandes de garde : transactions maintenues ouvertes pour provoquer les courses, sans simple pari sur le timing.
    const guard=users[2*N],a=users[2*N-1],b=users[2*N-2],start=new Date(Date.now()+86400000*10).toISOString(),end=new Date(Date.now()+86400000*12).toISOString();
    await caller(target,guard)("select save_sitter_profile('particulier','Accueil de test suffisamment long.','Lille',50.63,3.06,array['chien'],null,'sans_jardin',$1::jsonb,true)",[JSON.stringify([{service:'chez_gardien',price_cents:2000}])]);
    const request=(who,pet,nonce)=>caller(target,who)('select * from create_sitting_request($1,$2,$3,$4,$5,$6,$7)',[guard,pet,'chez_gardien',start,end,'Bonjour',nonce]);
    const race=async(uid,firstSQL,firstArgs,secondSQL,secondArgs,secondUid=uid,waitEvent='advisory',firstRole='authenticated',secondRole='authenticated')=>{
      const x=new pg.Client({connectionString:target}),y=new pg.Client({connectionString:target});await x.connect();await y.connect();let done=false;
      try{await x.query('begin');await x.query('set local role '+firstRole);await x.query("select set_config('request.jwt.claim.sub',$1,true)",[uid]);const first=await x.query(firstSQL,firstArgs);
        await y.query('set statement_timeout=10000');await y.query('set role '+secondRole);await y.query("select set_config('request.jwt.claim.sub',$1,false)",[secondUid]);
        const pending=y.query(secondSQL,secondArgs).then(r=>{done=true;return{ok:true,rows:r.rows};},e=>{done=true;return{ok:false,code:e.code};});
        let observed=false;const deadline=Date.now()+5000;while(!done){await admin.query('select pg_stat_clear_snapshot()');const q=await admin.query("select wait_event from pg_stat_activity where pid=$1",[y.processID]);if(q.rows[0]?.wait_event===waitEvent){observed=true;break;}assert.ok(Date.now()<deadline,'seconde transaction bloquée observable');await new Promise(r=>setTimeout(r,10));}assert.ok(observed,'attente de verrou effectivement observée');
        await x.query('commit');return{first:first.rows,next:await pending};
      }finally{await x.query('rollback').catch(()=>{});await x.end();await y.end();}
    };
    await t.test('garde : deux acceptations qui se chevauchent ne peuvent pas toutes deux réussir',async()=>{
      const [ra]=await request(a,pets[2*N-1],uuid()),[rb]=await request(b,pets[2*N-2],uuid());
      const sql="select * from update_sitting_request($1,'accept')";const out=await race(guard,sql,[ra.id],sql,[rb.id]);assert.equal(out.first[0].status,'accepted');assert.deepEqual(out.next,{ok:false,code:'23505'});
      assert.equal((await admin.query("select count(*)::int n from sitting_requests where sitter_id=$1 and status='accepted'",[guard])).rows[0].n,1);
    });
    await t.test('garde : un rejeu simultané de demande retrouve la demande initiale',async()=>{
      // Créneau distinct : le scénario précédent a rempli la capacité sur start/end.
      const start=new Date(Date.now()+86400000*13).toISOString(),end=new Date(Date.now()+86400000*14).toISOString();
      const pet=uuid(),nonce=uuid();await admin.query("insert into pets(id,owner_id,name,species) values($1,$2,'Nouveau','chien')",[pet,a]);const sql='select * from create_sitting_request($1,$2,$3,$4,$5,$6,$7)',args=[guard,pet,'chez_gardien',start,end,'Bonjour',nonce];
      const out=await race(a,sql,args,sql,args);assert.equal(out.next.ok,true);assert.equal(out.first[0].id,out.next.rows[0].id);
    });
    await t.test('garde : le rejeu du trentième message ne se fait pas refuser par la limite',async()=>{
      await admin.query('delete from sitting_messages where sender_id=$1',[a]);for(let i=0;i<29;i++)await admin.query("insert into sitting_messages(owner_id,sitter_id,sender_id,text,request_id) values($1,$2,$1,'Test',$3)",[a,guard,uuid()]);
      const nonce=uuid(),sql='select * from send_sitting_message($1,$2,$3,$4)',args=[a,guard,'Trentième',nonce];const out=await race(a,sql,args,sql,args);assert.equal(out.next.ok,true);assert.equal(out.first[0].id,out.next.rows[0].id);
    });
    await t.test('garde : un blocage validé avant la reprise interdit le message concurrent',async()=>{
      await admin.query('delete from sitting_messages where sender_id=$1',[a]);
      const x=new pg.Client({connectionString:target}),y=new pg.Client({connectionString:target});await x.connect();await y.connect();try{
        await x.query('begin');await x.query('set local role authenticated');await x.query("select set_config('request.jwt.claim.sub',$1,true)",[guard]);await x.query('select block_sitting_contact($1)',[a]);
        await y.query('set statement_timeout=10000');await y.query('set role authenticated');await y.query("select set_config('request.jwt.claim.sub',$1,false)",[a]);let done=false;const pending=y.query('select send_sitting_message($1,$2,$3,$4)',[a,guard,'Après blocage',uuid()]).then(()=>{done=true;return{ok:true};},e=>{done=true;return{ok:false,code:e.code};});
        const deadline=Date.now()+5000;while(!done){await admin.query('select pg_stat_clear_snapshot()');const q=await admin.query('select wait_event from pg_stat_activity where pid=$1',[y.processID]);if(q.rows[0]?.wait_event==='advisory')break;assert.ok(Date.now()<deadline);await new Promise(r=>setTimeout(r,10));}await x.query('commit');assert.deepEqual(await pending,{ok:false,code:'42501'});
      }finally{await x.query('rollback').catch(()=>{});await x.end();await y.end();}
    });

    const pro1=users[0],pro2=users[1],customer=users[2],otherCustomer=users[3];
    for(const uid of [pro1,pro2])await caller(target,uid)("select save_professional_profile('Cabinet test','veterinaire','Lille',50.63,3.06,'Présentation professionnelle de test.',array['chien'],'','','','',$1,true)",[JSON.stringify([{name:'Consultation',unit:'consultation',price_cents:4500}])]);
    const publish=async(uid,h)=>{const id=uuid();await caller(target,uid)('select publish_professional_slot($1,$2,$3)',[id,new Date(Date.now()+86400000*20+h*3600000).toISOString(),new Date(Date.now()+86400000*20+(h+1)*3600000).toISOString()]);return id;};
    const book=async(uid,pet,slot)=> (await caller(target,uid)("select request_professional_appointment($1,$2,'Consultation','Bonjour',false,$3) id",[slot,pet,uuid()]))[0].id;
    await t.test('services : deux confirmations du même créneau ne réussissent pas ensemble',async()=>{
      const slot=await publish(pro1,0),x=await book(customer,pets[2],slot),y=await book(otherCustomer,pets[3],slot),sql="select update_professional_appointment($1,'confirm',$2)";
      const out=await race(pro1,sql,[x,slot],sql,[y,slot]);assert.equal(out.next.ok,false);assert.equal(out.next.code,'23505');
      assert.equal((await admin.query("select count(*)::int n from professional_appointments where slot_id=$1 and status='confirmed'",[slot])).rows[0].n,1);
    });
    await t.test('services : deux établissements ne confirment pas simultanément le même animal',async()=>{
      const s1=await publish(pro1,3),s2=await publish(pro2,3.5),x=await book(customer,pets[2],s1),y=await book(customer,pets[2],s2),sql="select update_professional_appointment($1,'confirm',$2)";
      const out=await race(pro1,sql,[x,s1],sql,[y,s2],pro2);assert.deepEqual(out.next,{ok:false,code:'23505'});
    });
    await t.test('services : demande rejouée simultanément, même identifiant',async()=>{
      const slot=await publish(pro1,6),nonce=uuid(),sql="select request_professional_appointment($1,$2,'Consultation','Bonjour',false,$3) id",args=[slot,pets[2],nonce];
      const out=await race(customer,sql,args,sql,args);assert.equal(out.next.ok,true);assert.equal(out.first[0].id,out.next.rows[0].id);
    });
    await t.test('notifications : message concurrent rejoué, un seul événement et une seule livraison par appareil',async()=>{
      const m=(await admin.query('select m.id,a.owner_id sender,b.owner_id recipient from matches m join pets a on a.id=m.pet_a join pets b on b.id=m.pet_b where m.ended_at is null and not public.meeting_blocked(a.owner_id,b.owner_id) and public.meeting_member_active(a.owner_id) and public.meeting_member_active(b.owner_id) limit 1')).rows[0];
      const device=uuid(),session=uuid(),nonce=uuid();await admin.query('insert into auth.sessions(id,user_id) values($1,$2)',[session,m.recipient]);await admin.query('insert into android_push_devices(id,user_id,session_id,token) values($1,$2,$3,$4)',[device,m.recipient,session,'not-a-real-notification-device-token']);await caller(target,m.recipient)("select set_notification_preference('messages',true)");
      const sql='select id from send_match_message($1,$2,$3)',args=[m.id,'Test concurrent',nonce],out=await race(m.sender,sql,args,sql,args);assert.equal(out.next.ok,true);assert.equal(out.first[0].id,out.next.rows[0].id);
      const rows=(await admin.query("select n.id,(select count(*)::int from android_push_jobs q where q.app_notification_id=n.id and q.device_id=$2) deliveries from app_notifications n where n.user_id=$1 and n.event_key=$3",[m.recipient,device,'message:'+out.first[0].id])).rows;assert.equal(rows.length,1);assert.equal(rows[0].deliveries,1);
    });
    const freshPet=async()=>{const id=uuid();await admin.query("insert into pets(id,owner_id,name,species) values($1,$2,'Retrait','chien')",[id,customer]);return id;};
    await t.test('retrait : une garde commencée après le retrait attend puis est refusée',async()=>{
      const start=new Date(Date.now()+86400000*15).toISOString(),end=new Date(Date.now()+86400000*16).toISOString();
      const p=await freshPet(),sql='select * from create_sitting_request($1,$2,$3,$4,$5,$6,$7)',args=[guard,p,'chez_gardien',start,end,'Bonjour',uuid()];
      const out=await race(customer,'select retire_pet_profile($1)',[p],sql,args,customer,'transactionid');assert.deepEqual(out.next,{ok:false,code:'42501'});
    });
    await t.test('retrait : une garde validée avant le retrait le bloque sans perdre la demande',async()=>{
      const start=new Date(Date.now()+86400000*17).toISOString(),end=new Date(Date.now()+86400000*18).toISOString();
      const p=await freshPet(),sql='select * from create_sitting_request($1,$2,$3,$4,$5,$6,$7)',args=[guard,p,'chez_gardien',start,end,'Bonjour',uuid()];
      const out=await race(customer,sql,args,'select retire_pet_profile($1)',[p],customer,'transactionid');assert.deepEqual(out.next,{ok:false,code:'23503'});assert.equal((await admin.query('select archived_at from pets where id=$1',[p])).rows[0].archived_at,null);
    });
    await t.test('retrait : un nouveau rendez-vous ne traverse pas le contrôle d’activité',async()=>{
      const p=await freshPet(),slot=await publish(pro1,20);const out=await race(customer,'select retire_pet_profile($1)',[p],"select request_professional_appointment($1,$2,'Consultation','Bonjour',false,$3)",[slot,p,uuid()],customer,'transactionid');assert.deepEqual(out.next,{ok:false,code:'42501'});
    });
    const petMatch=async()=>{const p=await freshPet(),m=uuid();await admin.query('insert into matches(id,pet_a,pet_b) values($1,least($2::uuid,$3::uuid),greatest($2::uuid,$3::uuid))',[m,p,pets[4]]);return{p,m};};
    await t.test('retrait : une proposition ayant commencé son contrôle avant le retrait est refusée ensuite',async()=>{
      const {p,m}=await petMatch(),sql="select * from create_meeting_proposal($1,'balade','Parc',$2::timestamptz[],null,$3)";
      const out=await race(customer,'select retire_pet_profile($1)',[p],sql,[m,[start],uuid()],users[4],'transactionid');assert.deepEqual(out.next,{ok:false,code:'42501'});
    });
    await t.test('retrait : une proposition enregistrée avant lui empêche le retrait',async()=>{
      const {p,m}=await petMatch(),sql="select * from create_meeting_proposal($1,'balade','Parc',$2::timestamptz[],null,$3)";
      const out=await race(users[4],sql,[m,[start],uuid()],'select retire_pet_profile($1)',[p],customer,'transactionid');assert.deepEqual(out.next,{ok:false,code:'23503'});
    });
    const deletionAccount=async()=>{const u=uuid(),p=uuid();await admin.query('insert into auth.users(id) values($1)',[u]);await admin.query("insert into private_beta_members(user_id,expires_at,accepted_at,notice_version,declared_adult) values($1,null,now(),'2026-11-17',true)",[u]);await admin.query("insert into pets(id,owner_id,name,species) values($1,$2,'Test suppression','chien')",[p,u]);return{u,p};};
    const newGuard=async()=>{const account=await deletionAccount();await caller(target,account.u)("select save_sitter_profile('particulier','Présentation de test suffisamment longue.','Lille',50.63,3.06,array['chien'],null,'sans_jardin',$1::jsonb,true)",[JSON.stringify([{service:'chez_gardien',price_cents:2000}])]);return account;};
    const checkoutFixture=async(message=null)=>{
      const g=await newGuard(),d=await deletionAccount(),sid=uuid();
      await admin.query('insert into auth.sessions(id,user_id) values($1,$2)',[sid,d.u]);
      await admin.query("insert into sitter_stripe_accounts(user_id,platform_id,stripe_account_id) values($1,'acct_1UfdgzLRlPFxqD3K',$2)",[g.u,'acct_'+uuid().replaceAll('-','')]);
      const [r]=await caller(target,d.u)("select * from create_sitting_request($1,$2,'chez_gardien',$3,$4,$6,$5)",[g.u,d.p,start,end,uuid(),message]);
      await caller(target,g.u)("select update_sitting_request($1,'accept')",[r.id]);
      return {g,d,sid,r,args:[r.id,d.u,sid,1000,3600]};
    };
    const checkoutSQL='select prepare_sitting_checkout($1,$2,$3,$4,$5) result';
    const paymentFixture=async()=>{
      const f=await checkoutFixture();
      const a=(await admin.query(checkoutSQL,f.args)).rows[0].result.saved,amount=a.request.units*a.request.unit_price_cents;
      await admin.query('select attach_sitting_checkout($1,$2)',[a.id,'cs_test_'+a.id.replaceAll('-','')]);
      return {...f,a,receipt:{event:'evt_'+uuid().replaceAll('-',''),type:'checkout.session.completed',account:a.stripe_account,created:a.prepared_at,
       attempt:a.id,reference:a.id,session:'cs_test_'+a.id.replaceAll('-',''),livemode:false,mode:'payment',currency:'eur',amount,expires:a.expires_at,
       session_status:'complete',payment_status:'paid',paid_event:true,charge_ok:true,intent:'pi_'+a.id.replaceAll('-',''),intent_status:'succeeded',intent_livemode:false,
       intent_currency:'eur',intent_amount:amount,received:amount,fee:Math.floor((amount*1000+5000)/10000),intent_attempt:a.id}};
    };
    const recordPayment='select record_sitting_payment($1) result';
    const cancellationFixture=async()=>{
      const f=await paymentFixture();
      await admin.query('update sitting_payment_attempts set claim=null,lease_until=null where id=$1',[f.a.id]);
      return {...f,cancelArgs:[f.r.id,f.d.u,f.sid,'withdraw']};
    };
    const cancelSQL='select prepare_sitting_checkout_cancellation($1,$2,$3,$4) result';
    await t.test('retrait coordonné : deux réservations concurrentes ne prennent qu’un bail',async()=>{
      const f=await cancellationFixture();
      const out=await race(f.d.u,cancelSQL,f.cancelArgs,cancelSQL,f.cancelArgs,f.d.u,'advisory','service_role','service_role');
      assert.equal(out.first[0].result.status,'prepared');assert.deepEqual(out.next,{ok:false,code:'55P03'});
      assert.equal((await admin.query('select count(*)::int n from sitting_checkout_cancellations where attempt_id=$1',[f.a.id])).rows[0].n,1);
    });
    await t.test('retrait coordonné : une nouvelle ouverture Checkout attend puis est refusée',async()=>{
      const f=await cancellationFixture();
      const out=await race(f.d.u,cancelSQL,f.cancelArgs,checkoutSQL,f.args,f.d.u,'advisory','service_role','service_role');
      assert.equal(out.first[0].result.status,'prepared');assert.deepEqual(out.next,{ok:false,code:'55000'});
    });
    await t.test('retrait coordonné : un ancien appel Checkout ne remet pas de lien après réservation du retrait',async()=>{
      const f=await cancellationFixture();
      const out=await race(f.d.u,cancelSQL,f.cancelArgs,'select attach_sitting_checkout($1,$2)',[f.a.id,f.receipt.session],f.d.u,'transactionid','service_role','service_role');
      assert.deepEqual(out.next,{ok:false,code:'55000'});
    });
    await t.test('retrait coordonné : un paiement arrivé pendant le retrait est mis en vérification',async()=>{
      const f=await cancellationFixture();
      const out=await race(f.d.u,cancelSQL,f.cancelArgs,recordPayment,[JSON.stringify(f.receipt)],f.d.u,'advisory','service_role','service_role');
      assert.equal(out.next.ok,true);assert.equal(out.next.rows[0].result,'review');
      assert.equal((await admin.query('select status from sitting_requests where id=$1',[f.r.id])).rows[0].status,'accepted');
    });
    await t.test('retrait coordonné : un paiement confirmé pendant l’attente empêche le retrait non payé',async()=>{
      const f=await cancellationFixture();
      const out=await race(f.d.u,recordPayment,[JSON.stringify(f.receipt)],cancelSQL,f.cancelArgs,f.d.u,'advisory','service_role','service_role');
      assert.equal(out.first[0].result,'paid');assert.deepEqual(out.next,{ok:false,code:'55000'});
      assert.equal((await admin.query('select status from sitting_requests where id=$1',[f.r.id])).rows[0].status,'confirmed');
    });
    await t.test('retrait coordonné : deux fins de traitement ne modifient la garde qu’une fois',async()=>{
      const f=await cancellationFixture(),c=(await admin.query(cancelSQL,f.cancelArgs)).rows[0].result;
      const sql='select finish_sitting_checkout_cancellation($1,$2,$3) result',args=[f.a.id,c.claim,'expired'];
      const out=await race(f.d.u,sql,args,sql,args,f.d.u,'advisory','service_role','service_role');
      assert.equal(out.first[0].result,'done');assert.equal(out.next.ok,true);assert.equal(out.next.rows[0].result,'done');
      assert.equal((await admin.query('select status from sitting_requests where id=$1',[f.r.id])).rows[0].status,'withdrawn');
    });
    const refusalFixture=async(message=null)=>{
      const f=await checkoutFixture(message),claim=(await admin.query(checkoutSQL,f.args)).rows[0].result;
      await admin.query('select release_sitting_checkout($1,$2)',[claim.saved.id,claim.claim]);
      const c=(await admin.query(cancelSQL,[f.r.id,f.d.u,f.sid,'withdraw'])).rows[0].result;
      await admin.query("select finish_sitting_checkout_cancellation($1,$2,'reconciliation_required')",[claim.saved.id,c.claim]);
      await admin.query('update sitting_payment_attempts set prepared_at=prepared_at-7200,expires_at=expires_at-7200 where id=$1',[claim.saved.id]);
      const operator=await deletionAccount(),operatorSession=uuid();
      await admin.query('insert into auth.sessions(id,user_id) values($1,$2)',[operatorSession,operator.u]);
      await admin.query('insert into sitting_payment_operators(user_id,active) values($1,true)',[operator.u]);
      const proof={request_id:'req_'+uuid().replaceAll('-',''),sha256:'a'.repeat(64),http_status:400,error_type:'invalid_request_error',
       error_param:'payment_method_types',reason:'unsupported_payment_method_types',all_creation_requests_reviewed:true,no_session_created:true,
       account:claim.saved.stripe_account,idempotency_key:'furrix-sitting-checkout-v1-'+claim.saved.id};
      return {...f,a:claim.saved,operator:operator.u,args:[claim.saved.id,operator.u,operatorSession,JSON.stringify(proof)]};
    };
    const refusalSQL='select close_rejected_sitting_checkout($1,$2,$3,$4) result';
    await t.test('refus certain : deux interventions concurrentes, une seule clôture auditée',async()=>{
      const f=await refusalFixture();
      const out=await race(f.operator,refusalSQL,f.args,refusalSQL,f.args,f.operator,'advisory','postgres','postgres');
      assert.equal(out.first[0].result,'closed');assert.equal(out.next.ok,true);assert.equal(out.next.rows[0].result,'closed');
      assert.equal((await admin.query('select count(*)::int n from sitting_checkout_refusal_closures where attempt_id=$1',[f.a.id])).rows[0].n,1);
      assert.equal((await admin.query("select count(*)::int n from app_notifications where target_id=$1 and kind='sitting_withdrawn'",[f.r.id])).rows[0].n,1);
    });
    await t.test('refus certain : révocation concurrente de l’opérateur interdit la clôture',async()=>{
      const f=await refusalFixture();
      const out=await race(f.operator,'update sitting_payment_operators set active=false where user_id=$1',[f.operator],refusalSQL,f.args,f.operator,'transactionid','postgres','postgres');
      assert.deepEqual(out.next,{ok:false,code:'42501'});
      assert.equal((await admin.query('select status from sitting_requests where id=$1',[f.r.id])).rows[0].status,'accepted');
      assert.equal((await admin.query('select count(*)::int n from sitting_checkout_refusal_closures where attempt_id=$1',[f.a.id])).rows[0].n,0);
    });
    await t.test('suppression : une clôture prouvée en cours fait attendre la demande, qui voit l’état validé',async()=>{
      const f=await refusalFixture();
      const out=await race(f.operator,refusalSQL,f.args,'select request_account_deletion($1)',[f.d.u],f.operator,'transactionid','postgres','service_role');
      assert.equal(out.first[0].result,'closed');assert.equal(out.next.ok,true);
      assert.equal((await admin.query('select count(*)::int n from account_deletions where user_id=$1',[f.d.u])).rows[0].n,1);
      assert.equal((await admin.query('select count(*)::int n from sitting_checkout_refusal_closures where attempt_id=$1',[f.a.id])).rows[0].n,1);
    });
    await t.test('suppression : un signal financier validé pendant l’anonymisation l’annule entièrement',async()=>{
      const f=await refusalFixture('Message à conserver');await admin.query(refusalSQL,f.args);
      await admin.query('select request_account_deletion($1)',[f.d.u]);
      const claim=uuid();await admin.query("update account_deletions set claim=$2,lease_until=now()+interval '5 minutes' where user_id=$1",[f.d.u,claim]);
      // Producteur financier simulé : même verrou de profil que record_sitting_payment, puis trace Stripe contradictoire.
      const signal="with l as (select id from profiles where id=$1 for share) insert into sitting_payment_events(event_id,attempt_id,stripe_account,event_type,result) select $2,$3,$4,'checkout.session.completed','review' from l";
      const out=await race(f.d.u,signal,[f.d.u,'evt_'+uuid().replaceAll('-',''),f.a.id,f.a.stripe_account],'select clean_account_data($1,$2)',[f.d.u,claim],f.d.u,'transactionid','postgres','service_role');
      // Refus par la garde de la demande (message à effacer, P7101) ou par le contrôle financier (23503) : jamais de nettoyage.
      assert.equal(out.next.ok,false);assert.ok(['P7101','23503'].includes(out.next.code),out.next.code);
      assert.equal((await admin.query('select cleaned_at from account_deletions where user_id=$1',[f.d.u])).rows[0].cleaned_at,null);
      assert.notEqual((await admin.query('select name from profiles where id=$1',[f.d.u])).rows[0].name,'Compte supprimé');
      assert.equal((await admin.query('select message from sitting_requests where id=$1',[f.r.id])).rows[0].message,'Message à conserver');
    });
    await t.test('suppression : deux nettoyages concurrents d’une garde close avec message, un seul effet',async()=>{
      const f=await refusalFixture('Message de garde à anonymiser');await admin.query(refusalSQL,f.args);
      await admin.query('select request_account_deletion($1)',[f.d.u]);
      const claim=uuid();await admin.query("update account_deletions set claim=$2,lease_until=now()+interval '5 minutes' where user_id=$1",[f.d.u,claim]);
      const clean='select clean_account_data($1,$2)';
      const out=await race(f.d.u,clean,[f.d.u,claim],clean,[f.d.u,claim],f.d.u,'transactionid','service_role','service_role');
      assert.equal(out.next.ok,true);
      assert.deepEqual((await admin.query('select message,status from sitting_requests where id=$1',[f.r.id])).rows[0],{message:null,status:'withdrawn'});
      assert.notEqual((await admin.query('select cleaned_at from account_deletions where user_id=$1',[f.d.u])).rows[0].cleaned_at,null);
      assert.equal((await admin.query("select payment_state from sitting_payment_attempts where id=$1",[f.a.id])).rows[0].payment_state,'failed');
    });
    const resolutionFixture=async()=>{
      const f=await cancellationFixture(),operator=await deletionAccount(),operatorSession=uuid();
      await admin.query('insert into auth.sessions(id,user_id) values($1,$2)',[operatorSession,operator.u]);
      await admin.query('insert into sitting_payment_operators(user_id,active) values($1,true)',[operator.u]);
      const c=(await admin.query(cancelSQL,f.cancelArgs)).rows[0].result;
      await admin.query("select finish_sitting_checkout_cancellation($1,$2,'in_progress')",[f.a.id,c.claim]);
      return {...f,operator:operator.u,operatorSession,opArgs:[f.a.id,uuid(),operator.u,operatorSession]};
    };
    const resolutionSQL='select prepare_sitting_payment_resolution($1,$2,$3,$4) result';
    const resolutionFinishSQL='select finish_sitting_payment_resolution($1,$2,$3,$4,$5) result';
    await t.test('résolution : deux réservations concurrentes ne prennent qu’un bail',async()=>{
      const f=await resolutionFixture(),out=await race(f.operator,resolutionSQL,f.opArgs,resolutionSQL,f.opArgs,f.operator,'advisory','service_role','service_role');
      assert.equal(out.first[0].result.status,'prepared');assert.deepEqual(out.next,{ok:false,code:'55P03'});
      assert.equal((await admin.query('select count(*)::int n from sitting_payment_resolutions where attempt_id=$1',[f.a.id])).rows[0].n,1);
    });
    await t.test('résolution : deux fins concurrentes ne ferment la demande qu’une fois',async()=>{
      const f=await resolutionFixture(),op=(await admin.query(resolutionSQL,f.opArgs)).rows[0].result,args=[op.id,op.claim,f.operator,f.operatorSession,'expired'];
      const out=await race(f.operator,resolutionFinishSQL,args,resolutionFinishSQL,args,f.operator,'advisory','service_role','service_role');
      assert.equal(out.first[0].result,'done');assert.equal(out.next.ok,true);assert.equal(out.next.rows[0].result,'done');
      assert.equal((await admin.query("select count(*)::int n from app_notifications where target_id=$1 and kind='sitting_withdrawn'",[f.r.id])).rows[0].n,1);
    });
    await t.test('résolution : un signal payé validé pendant l’attente interdit la clôture',async()=>{
      const f=await resolutionFixture(),op=(await admin.query(resolutionSQL,f.opArgs)).rows[0].result;
      const out=await race(f.operator,recordPayment,[JSON.stringify(f.receipt)],resolutionFinishSQL,[op.id,op.claim,f.operator,f.operatorSession,'expired'],f.operator,'advisory','service_role','service_role');
      assert.equal(out.first[0].result,'review');assert.equal(out.next.ok,true);assert.equal(out.next.rows[0].result,'held');
      assert.equal((await admin.query('select status from sitting_requests where id=$1',[f.r.id])).rows[0].status,'accepted');
    });
    await t.test('résolution : une clôture concurrente ne masque pas un signal payé tardif',async()=>{
      const f=await resolutionFixture(),op=(await admin.query(resolutionSQL,f.opArgs)).rows[0].result;
      const out=await race(f.operator,resolutionFinishSQL,[op.id,op.claim,f.operator,f.operatorSession,'expired'],recordPayment,[JSON.stringify(f.receipt)],f.operator,'advisory','service_role','service_role');
      assert.equal(out.first[0].result,'done');assert.equal(out.next.ok,true);assert.equal(out.next.rows[0].result,'review');
      assert.equal((await admin.query('select status from sitting_requests where id=$1',[f.r.id])).rows[0].status,'withdrawn');
      assert.equal((await admin.query('select payment_state from sitting_payment_attempts where id=$1',[f.a.id])).rows[0].payment_state,'review');
    });
    await t.test('paiement : deux livraisons du même événement confirment une seule fois',async()=>{
      const f=await paymentFixture(),args=[JSON.stringify(f.receipt)];
      const out=await race(f.d.u,recordPayment,args,recordPayment,args,f.d.u,'advisory','service_role','service_role');
      assert.equal(out.first[0].result,'paid');assert.equal(out.next.ok,true);assert.equal(out.next.rows[0].result,'duplicate');
      assert.equal((await admin.query('select count(*)::int n from sitting_payment_events where attempt_id=$1',[f.a.id])).rows[0].n,1);
      assert.equal((await admin.query('select status from sitting_requests where id=$1',[f.r.id])).rows[0].status,'confirmed');
    });
    await t.test('paiement : deux événements du même paiement ne refont pas la confirmation',async()=>{
      const f=await paymentFixture(),next={...f.receipt,event:'evt_'+uuid().replaceAll('-','')};
      const out=await race(f.d.u,recordPayment,[JSON.stringify(f.receipt)],recordPayment,[JSON.stringify(next)],f.d.u,'advisory','service_role','service_role');
      assert.equal(out.first[0].result,'paid');assert.equal(out.next.ok,true);assert.equal(out.next.rows[0].result,'duplicate');
      assert.equal((await admin.query('select count(*)::int n from sitting_payment_events where attempt_id=$1',[f.a.id])).rows[0].n,2);
    });
    await t.test('paiement : un événement ancien ou incohérent ne dégrade pas une confirmation concurrente',async()=>{
      const f=await paymentFixture(),next={...f.receipt,event:'evt_'+uuid().replaceAll('-',''),amount:1};
      const out=await race(f.d.u,recordPayment,[JSON.stringify(f.receipt)],recordPayment,[JSON.stringify(next)],f.d.u,'advisory','service_role','service_role');
      assert.equal(out.first[0].result,'paid');assert.equal(out.next.ok,true);assert.equal(out.next.rows[0].result,'review');
      assert.equal((await admin.query('select payment_state from sitting_payment_attempts where id=$1',[f.a.id])).rows[0].payment_state,'paid');
    });
    await t.test('paiement : deux préparations concurrentes ne créent qu’une tentative et un bail',async()=>{
      const f=await checkoutFixture();
      const out=await race(f.d.u,checkoutSQL,f.args,checkoutSQL,f.args,f.d.u,'advisory','service_role','service_role');
      assert.equal(out.first[0].result.saved.request.owner_id,f.d.u);
      assert.deepEqual(out.next,{ok:false,code:'55P03'});
      assert.equal((await admin.query('select count(*)::int n from sitting_payment_attempts where sitting_id=$1',[f.r.id])).rows[0].n,1);
    });
    await t.test('paiement : un retrait validé pendant l’attente interdit la préparation',async()=>{
      const f=await checkoutFixture();
      const out=await race(f.d.u,"select update_sitting_request($1,'withdraw')",[f.r.id],checkoutSQL,f.args,f.d.u,'advisory','authenticated','service_role');
      assert.deepEqual(out.next,{ok:false,code:'55000'});
      assert.equal((await admin.query('select count(*)::int n from sitting_payment_attempts where sitting_id=$1',[f.r.id])).rows[0].n,0);
    });
    await t.test('paiement : une préparation validée pendant l’attente interdit le retrait non coordonné',async()=>{
      const f=await checkoutFixture();
      const out=await race(f.d.u,checkoutSQL,f.args,"select update_sitting_request($1,'withdraw')",[f.r.id],f.d.u,'advisory','service_role','authenticated');
      assert.deepEqual(out.next,{ok:false,code:'P7101'});
      assert.equal((await admin.query('select status from sitting_requests where id=$1',[f.r.id])).rows[0].status,'accepted');
    });
    await t.test('compte : une demande reçue après acceptation attend puis échoue',async()=>{
      const g=await newGuard(),d=await deletionAccount();
      const out=await race(g.u,'select request_account_deletion($1)',[g.u],'select * from create_sitting_request($1,$2,$3,$4,$5,$6,$7)',[g.u,d.p,'chez_gardien',start,end,'Bonjour',uuid()],d.u,'transactionid','service_role');
      assert.deepEqual(out.next,{ok:false,code:'42501'});
    });
    await t.test('compte : une garde enregistrée avant acceptation bloque la suppression du gardien',async()=>{
      const g=await newGuard(),d=await deletionAccount();
      const out=await race(d.u,'select * from create_sitting_request($1,$2,$3,$4,$5,$6,$7)',[g.u,d.p,'chez_gardien',start,end,'Bonjour',uuid()],'select request_account_deletion($1)',[g.u],g.u,'transactionid','authenticated','service_role');
      assert.deepEqual(out.next,{ok:false,code:'23503'});
      assert.equal((await admin.query('select count(*)::int n from account_deletions where user_id=$1',[g.u])).rows[0].n,0);
    });
    await t.test('compte : un rendez-vous arrivé pendant la suppression du professionnel est refusé',async()=>{
      const g=await deletionAccount(),d=await deletionAccount();
      await caller(target,g.u)("select save_professional_profile('Cabinet test','veterinaire','Lille',50.63,3.06,'Présentation professionnelle de test.',array['chien'],'','','','',$1,true)",[JSON.stringify([{name:'Consultation',unit:'consultation',price_cents:4500}])]);
      const slot=await publish(g.u,24);
      const out=await race(g.u,'select request_account_deletion($1)',[g.u],"select request_professional_appointment($1,$2,'Consultation','Bonjour',false,$3)",[slot,d.p,uuid()],d.u,'transactionid','service_role');assert.deepEqual(out.next,{ok:false,code:'42501'});
    });
    await t.test('compte : un retrait animal simultané finit sans inversion de verrous',async()=>{
      const d=await deletionAccount();const out=await race(d.u,'select retire_pet_profile($1)',[d.p],'select request_account_deletion($1)',[d.u],d.u,'transactionid','authenticated','service_role');assert.equal(out.next.ok,true);
    });
    await t.test('compte : deux acceptations concurrentes produisent une seule demande',async()=>{
      const d=await deletionAccount();const out=await race(d.u,'select request_account_deletion($1)',[d.u],'select request_account_deletion($1)',[d.u],d.u,'transactionid','service_role','service_role');assert.equal(out.next.ok,true);assert.equal((await admin.query('select count(*)::int n from account_deletions where user_id=$1',[d.u])).rows[0].n,1);
    });
    await t.test('compte : deux workers prennent des comptes distincts sans attendre',async()=>{
      const x=new pg.Client({connectionString:target}),y=new pg.Client({connectionString:target});await x.connect();await y.connect();try{await x.query('begin');await x.query('set local role service_role');const a=await x.query('select * from claim_account_deletion()');await y.query('set statement_timeout=2000');await y.query('set role service_role');const b=await y.query('select * from claim_account_deletion()');assert.equal(a.rows.length,1);assert.equal(b.rows.length,1);assert.notEqual(a.rows[0].user_id,b.rows[0].user_id);await x.query('commit');}finally{await x.query('rollback').catch(()=>{});await x.end();await y.end();}
    });
  } finally { await drop(); }
});
