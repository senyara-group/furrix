import { expect, it, vi } from 'vitest';
import { cancellationHandler, CancellationError, type CancellationStore, type CancellationState } from '../../supabase/functions/sitting-checkout-cancellation/core';
import type { CheckoutExpiryResult } from '../../supabase/functions/_shared/sitting-checkout-expiry';
import { checkoutEnabled } from '../../supabase/functions/sitting-checkout/readiness';

const owner='10000000-0000-4000-8000-000000000001',guard='10000000-0000-4000-8000-000000000002';
const sid='20000000-0000-4000-8000-000000000001',request='30000000-0000-4000-8000-000000000001';
const attempt='40000000-0000-4000-8000-000000000001',claim='50000000-0000-4000-8000-000000000001';
const prepared=():CancellationState=>({status:'prepared',claim,session:'cs_test_Example',saved:{id:attempt,stripe_account:'acct_guard',commission_basis_points:'1250',
 prepared_at:1795780800,expires_at:1795784400,request:{owner_id:owner,sitter_id:guard,status:'accepted',starts_at:'2026-12-01T12:00:00Z',units:2,unit_price_cents:2000}}});
const jwt=(user=owner,extra:object={})=>'header.'+btoa(JSON.stringify({sub:user,role:'authenticated',session_id:sid,...extra})).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_')+'.signature';
const req=(body:unknown={request_id:request,action:'withdraw'},token:string|null=jwt(),method='POST')=>new Request('https://functions.test/cancel',{method,
 headers:token?{authorization:'Bearer '+token}:{},...(method==='POST'?{body:JSON.stringify(body)}:{})});
function setup(){
 const store={verify:vi.fn<CancellationStore['verify']>().mockResolvedValue(owner),prepare:vi.fn<CancellationStore['prepare']>().mockResolvedValue(prepared()),
 finish:vi.fn<CancellationStore['finish']>().mockResolvedValue('done'),release:vi.fn<CancellationStore['release']>().mockResolvedValue(undefined)};
 const expire=vi.fn<(saved:Extract<CancellationState,{status:'prepared'}>['saved'],session:string|null)=>Promise<CheckoutExpiryResult>>().mockResolvedValue('expired');
 return {store,expire,handler:cancellationHandler(store,expire,true)};
}
it('reste fermé derrière le verrou de cycle, même avec une demande d’activation',async()=>{
 const {store,expire}=setup();const enabled=checkoutEnabled('true','https://jemikzqgbpaivlujnfgl.supabase.co','sk_test_fictif');
 const response=await cancellationHandler(store,expire,enabled)(req());expect(response.status).toBe(503);expect(store.verify).not.toHaveBeenCalled();expect(expire).not.toHaveBeenCalled();
});
it('prévol et méthodes sont traités sans lancer une annulation',async()=>{
 const {handler,store}=setup();expect((await handler(req(null,null,'OPTIONS'))).status).toBe(204);expect((await handler(req(null,null,'GET'))).status).toBe(405);expect(store.prepare).not.toHaveBeenCalled();
});
it('un jeton rejeté par Auth ne permet aucune lecture de préparation',async()=>{
 const {handler,store}=setup();store.verify.mockResolvedValue(null);expect((await handler(req())).status).toBe(401);expect(store.prepare).not.toHaveBeenCalled();
});
it.each([null,'broken',jwt(owner,{sub:guard}),jwt(owner,{role:'service_role'}),jwt(owner,{session_id:null}),jwt(owner,{session_id:'bad'})])('session invalide refusée',async token=>{
 const {handler,store}=setup();expect((await handler(req(undefined,token))).status).toBe(401);expect(store.prepare).not.toHaveBeenCalled();
});
it.each([{request_id:request,action:'withdraw',outcome:'expired'},{request_id:request,action:'withdraw',actor:owner},
 {request_id:request,action:'withdraw',session:'cs_test_forged'},{request_id:request,action:'withdraw',claim},
 {request_id:request,action:'cancel'}, {request_id:'bad',action:'withdraw'},[],null])('le client ne peut pas fournir identité, preuve ou session Stripe : %j',async body=>{
 const {handler,store,expire}=setup();expect((await handler(req(body))).status).toBe(400);expect(store.prepare).not.toHaveBeenCalled();expect(expire).not.toHaveBeenCalled();
});
it('limite le corps lu même avec un Content-Length mensonger',async()=>{
 const {handler,store}=setup();const response=await handler(new Request('https://functions.test',{method:'POST',headers:{authorization:'Bearer '+jwt(),'content-length':'1'},body:' '.repeat(1025)}));
 expect(response.status).toBe(400);expect(store.prepare).not.toHaveBeenCalled();
});
it('retire seulement après l’expiration Stripe puis la confirmation en base',async()=>{
 const {handler,store,expire}=setup();const response=await handler(req());
 expect(store.prepare).toHaveBeenCalledWith(request,{id:owner,session:sid},'withdraw');
 const state=prepared();if(state.status!=='prepared')throw Error();
 expect(expire).toHaveBeenCalledWith(state.saved,'cs_test_Example');expect(store.finish).toHaveBeenCalledWith(attempt,claim,'expired');
 expect(expire.mock.invocationCallOrder[0]).toBeLessThan(store.finish.mock.invocationCallOrder[0]!);
 expect(store.finish.mock.invocationCallOrder[0]).toBeLessThan(store.release.mock.invocationCallOrder[0]!);
 expect(response.status).toBe(200);expect(await response.json()).toEqual({status:'done'});expect(response.headers.get('cache-control')).toBe('no-store');
});
it('le gardien peut demander un refus et non un retrait au nom du propriétaire',async()=>{
 const {handler,store}=setup();store.verify.mockResolvedValue(guard);const response=await handler(req({request_id:request,action:'decline'},jwt(guard)));
 expect(response.status).toBe(200);expect(store.prepare).toHaveBeenCalledWith(request,{id:guard,session:sid},'decline');
 const other=setup();expect((await other.handler(req({request_id:request,action:'decline'}))).status).toBe(503);expect(other.expire).not.toHaveBeenCalled();
});
it.each(['done','review'] as const)('une intention déjà %s ne rappelle pas Stripe',async status=>{
 const {handler,store,expire}=setup();store.prepare.mockResolvedValue({status});const response=await handler(req());
 expect(response.status).toBe(status==='done'?200:409);expect(await response.json()).toEqual({status});expect(expire).not.toHaveBeenCalled();expect(store.finish).not.toHaveBeenCalled();expect(store.release).not.toHaveBeenCalled();
});
it.each(['payment_detected','in_progress','reconciliation_required'] as const)('résultat %s conservé pour vérification, sans faux succès',async outcome=>{
 const {handler,store,expire}=setup();expire.mockResolvedValue(outcome);store.finish.mockResolvedValue('review');
 const response=await handler(req());expect(store.finish).toHaveBeenCalledWith(attempt,claim,outcome);expect(response.status).toBe(409);expect(await response.json()).toEqual({status:'review'});
});
it('la base reste juge si un paiement est arrivé après la relecture Stripe',async()=>{
 const {handler,store}=setup();store.finish.mockResolvedValue('review');const response=await handler(req());
 expect(response.status).toBe(409);expect(await response.json()).toEqual({status:'review'});
});
it('un ancien jeton ne produit aucun succès local',async()=>{
 const {handler,store}=setup();store.finish.mockResolvedValue('stale');const response=await handler(req());expect(response.status).toBe(409);expect(await response.json()).toEqual({status:'retry_required'});
});
it('une erreur réseau avant preuve laisse l’intention en base et libère seulement son bail',async()=>{
 const {handler,store,expire}=setup();expire.mockRejectedValue(Error('private Stripe URL secret'));
 const response=await handler(req());expect(response.status).toBe(503);expect(await response.json()).toEqual({status:'unavailable'});
 expect(store.finish).not.toHaveBeenCalled();expect(store.release).toHaveBeenCalledWith(attempt,claim);
});
it('une réponse de fin perdue est récupérée par un rejeu sans doubler l’expiration',async()=>{
 const {handler,store,expire}=setup();store.finish.mockRejectedValueOnce(Error('réponse perdue'));expect((await handler(req())).status).toBe(503);
 store.prepare.mockResolvedValueOnce({status:'done'});expect((await handler(req())).status).toBe(200);expect(expire).toHaveBeenCalledTimes(1);
});
it('un échec de libération après fin enregistrée ne transforme pas le résultat',async()=>{
 const {handler,store}=setup();store.release.mockRejectedValue(Error('network'));expect((await handler(req())).status).toBe(200);
});
it.each([['forbidden',403],['busy',409],['request_unavailable',409]] as const)('refus contrôlé %s renvoyé sans détail interne',async(code,status)=>{
 const {handler,store,expire}=setup();store.prepare.mockRejectedValue(new CancellationError(code));const response=await handler(req());expect(response.status).toBe(status);expect(await response.json()).toEqual({status:code});expect(expire).not.toHaveBeenCalled();
});
it('une session Stripe inconnue est transmise au module de rapprochement, jamais remplacée',async()=>{
 const {handler,store,expire}=setup();const state=prepared();if(state.status!=='prepared')throw Error();state.session=null;store.prepare.mockResolvedValue(state);
 expire.mockResolvedValue('reconciliation_required');store.finish.mockResolvedValue('review');expect((await handler(req())).status).toBe(409);expect(expire).toHaveBeenCalledWith(state.saved,null);
});
