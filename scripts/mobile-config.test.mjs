import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateMobileConfig } from './mobile-config.mjs';
const base={VITE_FURRIX_APP:'app',VITE_PRIVATE_BETA:'true',VITE_REGISTRATION_ENABLED:'false',VITE_SUPABASE_URL:'https://jemikzqgbpaivlujnfgl.supabase.co',VITE_SUPABASE_ANON_KEY:'sb_publishable_exemple_public_sans_valeur'};
test('la beta mobile cible le produit et DEV, sans exposer la cle dans le rapport',()=>{const out=validateMobileConfig(base);assert.equal(out.privateBeta,true);assert.ok(!JSON.stringify(out).includes(base.VITE_SUPABASE_ANON_KEY));});
test('refuse le banc technique, une beta ouverte et les configurations incompletes',()=>{for(const patch of [{VITE_FURRIX_APP:'platform-check'},{VITE_PRIVATE_BETA:'false'},{VITE_REGISTRATION_ENABLED:'true'},{VITE_SUPABASE_ANON_KEY:''},{VITE_SUPABASE_URL:'https://other.supabase.co'}]) assert.throws(()=>validateMobileConfig({...base,...patch}));});
test('refuse une cle serveur et un JWT anon pour un autre projet',()=>{for(const role of ['service_role','anon']){const payload=Buffer.from(JSON.stringify({role,ref:role==='anon'?'other':'jemikzqgbpaivlujnfgl'})).toString('base64url');assert.throws(()=>validateMobileConfig({...base,VITE_SUPABASE_ANON_KEY:'header.'+payload+'.signature'}));}assert.throws(()=>validateMobileConfig({...base,VITE_SUPABASE_ANON_KEY:'sb_secret_exemple'}));});

import { androidPreflight } from './android-preflight.mjs';
const androidFixture = {
  tools: { javaMajor: 21, sdk36: true, buildTools36: true },
  firebase: { project_info: { project_id: 'furrix-8dd6e' }, client: [
    { client_info: { android_client_info: { package_name: 'fr.furrix.app' } } },
  ] },
  mobileEnv: base,
};
test('Android : tous les prérequis permettent uniquement de lancer la compilation', () => {
  const report = androidPreflight(androidFixture);
  assert.equal(report.status, 'ready');
  assert.deepEqual(report.blockers, []);
  assert.equal(report.compilationExecutee, false);
});
test('Android : liste tous les blocages ensemble, sans valeur sensible', () => {
  const secret = 'sb_secret_FIXTURE_NE_PAS_AFFICHER';
  const report = androidPreflight({ tools: { javaMajor: 25, sdk36: false }, firebase: null,
    mobileEnv: { ...base, VITE_SUPABASE_ANON_KEY: secret } });
  assert.equal(report.status, 'blocked');
  assert.deepEqual(report.blockers, ['java21', 'sdk36', 'buildTools36', 'firebase', 'mobileConfig']);
  assert.ok(!JSON.stringify(report).includes(secret));
  assert.equal(report.compilationExecutee, false);
});
test('Android : refuse un Firebase mal formé ou associé à un autre projet ou package', () => {
  for (const firebase of [null, { project_info: { project_id: 'furrix-8dd6e' }, client: {} },
    { ...androidFixture.firebase, project_info: { project_id: 'autre' } },
    { ...androidFixture.firebase, client: [null, { client_info: { android_client_info: { package_name: 'autre' } } }] }]) {
    assert.deepEqual(androidPreflight({ ...androidFixture, firebase }).blockers, ['firebase']);
  }
});
test('Android : interdit la compilation si seuls les Build Tools 36.0.0 manquent', () => {
  assert.deepEqual(androidPreflight({ ...androidFixture, tools: { ...androidFixture.tools, buildTools36: false } }).blockers, ['buildTools36']);
});
