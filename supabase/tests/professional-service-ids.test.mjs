// Prestations des professionnels : identifiant unique et stable, doublons refusés, rendez-vous existants préservés.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { meetingsFixture } from './meetings-fixture.mjs';

const A = '10000000-0000-0000-0000-000000000001', P = '10000000-0000-0000-0000-000000000002';
const PET = '20000000-0000-0000-0000-000000000001';
const S1 = '30000000-0000-0000-0000-000000000001', S2 = '30000000-0000-0000-0000-000000000002', S3 = '30000000-0000-0000-0000-000000000003', S4 = '30000000-0000-0000-0000-000000000004';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const at = (h) => new Date(Date.now() + 3 * 86400000 + h * 3600000).toISOString();
const file = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const save = "select (save_professional_profile('Cabinet test','veterinaire','Lille',50.63,3.06,'Présentation professionnelle de test.',array['chien'],'','','','',$1,true)).services";
const request = 'select request_professional_appointment($1,$2,$3,null,false,gen_random_uuid(),$4) id';

test('prestations : identifiants uniques et rendez-vous', async (t) => {
  const db = await meetingsFixture();
  const as = async (uid, sql, args = []) => {
    await db.exec('set role authenticated');
    try {
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [uid]);
      return (await db.query(sql, args)).rows;
    } finally {
      await db.exec('reset role;reset request.jwt.claim.sub');
    }
  };
  const services = async (list) => (await as(P, save, [JSON.stringify(list)]))[0].services;
  try {
    await db.exec(`insert into auth.users(id) values('${A}'),('${P}');insert into private_beta_members(user_id,expires_at,accepted_at,notice_version,declared_adult) select id,null,now(),'2026-11-17',true from auth.users;insert into pets(id,owner_id,name,species,breed,age) values('${PET}','${A}','Luna','chien','Croisée','4 ans');`);
    let first;

    await t.test('création : chaque prestation reçoit un identifiant ; la modification le conserve', async () => {
      first = await services([{ name: 'Consultation', unit: 'consultation', price_cents: 4500 }, { name: 'Vaccin', unit: 'acte', price_cents: null }]);
      assert.equal(first.length, 2);
      assert.match(first[0].id, UUID);
      assert.notEqual(first[0].id, first[1].id);
      const edited = await services([{ ...first[0], name: 'Consultation générale', price_cents: 5000 }, first[1]]);
      assert.equal(edited[0].id, first[0].id);
      assert.equal(edited[0].name, 'Consultation générale');
      assert.equal(edited[1].id, first[1].id);
    });

    await t.test('doublons refusés : même nom (casse et espaces ignorés) ou même identifiant', async () => {
      await assert.rejects(services([{ name: 'Bilan', unit: 'acte' }, { name: '  bilan ', unit: 'acte' }]), /même nom/);
      await assert.rejects(services([{ id: first[0].id, name: 'Bilan', unit: 'acte' }, { id: first[0].id, name: 'Autre', unit: 'acte' }]), /en double/);
      await assert.rejects(services([{ id: 'pas-un-uuid', name: 'Bilan', unit: 'acte' }]), /Prestation invalide/);
      // Un refus ne modifie rien.
      const kept = (await as(P, 'select services from professional_profiles'))[0].services;
      assert.deepEqual(kept.map((s) => s.name), ['Consultation générale', 'Vaccin']);
    });

    await t.test('duplication : la copie a son propre identifiant et un nom différent', async () => {
      const current = (await as(P, 'select services from professional_profiles'))[0].services;
      const copied = await services([...current, { name: 'Consultation générale (copie)', unit: 'consultation', price_cents: 5000 }]);
      assert.equal(copied.length, 3);
      assert.equal(new Set(copied.map((s) => s.id)).size, 3);
      await services(current);
    });

    await t.test('demande par identifiant : la prestation renommée reste réservable, la copie du rendez-vous fait foi', async () => {
      const [consult] = (await as(P, 'select services from professional_profiles'))[0].services;
      for (const [id, h] of [[S1, 0], [S2, 2], [S3, 4], [S4, 6]]) await as(P, 'select publish_professional_slot($1,$2,$3)', [id, at(h), at(h + 1)]);
      const [{ id }] = await as(A, request, [S1, PET, 'nom affiché', consult.id]);
      const [row] = (await db.query('select service_id,service_name,unit,price_cents from professional_appointments where id=$1', [id])).rows;
      assert.deepEqual(row, { service_id: consult.id, service_name: 'Consultation générale', unit: 'consultation', price_cents: 5000 });
      // Renommage et nouveau tarif : le rendez-vous existant ne change pas, l'identifiant reste valable.
      const now = (await as(P, 'select services from professional_profiles'))[0].services;
      await services([{ ...now[0], name: 'Consultation', price_cents: 6000 }, now[1]]);
      assert.equal((await db.query('select service_name,price_cents from professional_appointments where id=$1', [id])).rows[0].price_cents, 5000);
      const [{ id: second }] = await as(A, request, [S2, PET, 'ancien nom ignoré', consult.id]);
      assert.equal((await db.query('select service_name from professional_appointments where id=$1', [second])).rows[0].service_name, 'Consultation');
      assert.equal((await as(A, 'select * from list_professional_appointments()')).length, 2);
    });

    await t.test('anciennes versions de l’app : demande par nom toujours acceptée ; prestation retirée refusée', async () => {
      const [{ id }] = await as(A, request, [S3, PET, 'Vaccin', null]);
      const [row] = (await db.query('select service_id,service_name from professional_appointments where id=$1', [id])).rows;
      assert.equal(row.service_name, 'Vaccin');
      assert.match(row.service_id, UUID);
      const now = (await as(P, 'select services from professional_profiles'))[0].services;
      await services([now[0]]);
      await assert.rejects(as(A, request, [S4, PET, 'Vaccin', now[1].id]), /Prestation indisponible/);
      await assert.rejects(as(A, request, [S4, PET, 'Vaccin', null]), /Prestation indisponible/);
    });

    await t.test('retour arrière puis réapplication : identifiants rendus aux prestations et aux rendez-vous existants', async () => {
      await db.exec(await file('../operations/rollback_professional_service_ids.sql'));
      const stripped = (await db.query('select services from professional_profiles')).rows[0].services;
      assert.ok(stripped.every((s) => !('id' in s)));
      assert.equal((await db.query('select count(*)::int n from professional_appointments')).rows[0].n, 3);
      await db.exec(await file('../migrations/20261217100000_professional_service_ids.sql'));
      const restored = (await db.query('select services from professional_profiles')).rows[0].services;
      assert.match(restored[0].id, UUID);
      const linked = (await db.query("select service_id from professional_appointments where service_name='Consultation'")).rows;
      assert.ok(linked.every((r) => r.service_id === restored[0].id));
      // Les prestations retirées n'ont plus de correspondance : le rendez-vous garde sa copie, sans référence.
      assert.equal((await db.query("select service_id from professional_appointments where service_name='Vaccin'")).rows[0].service_id, null);
    });
  } finally {
    await db.close();
  }
});
