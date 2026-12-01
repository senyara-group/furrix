import { expect, it, vi } from 'vitest';
import { resolutionHandler,ResolutionError,type ResolutionStore,type ResolutionState } from '../../supabase/functions/sitting-payment-resolution/core';
const operator='10000000-0000-4000-8000-000000000001',session='20000000-0000-4000-8000-000000000001';
const attempt='30000000-0000-4000-8000-000000000001',request='40000000-0000-4000-8000-000000000001',claim='50000000-0000-4000-8000-000000000001';
const jwt=(patch:object={})=>'header.'+btoa(JSON.stringify({sub:operator,role:'authenticated',session_id:session,...patch})).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_')+'.signature';
const stored=():ResolutionState=>({status:'prepared',id:request,claim,operator_id:operator,can_expire:true,session:'cs_test_fictif',saved:{id:attempt,stripe_account:'acct_guard',commission_basis_points:'1250',prepared_at:1795771200,expires_at:1795774800,request:{owner_id:'owner',sitter_id:'guard',status:'accepted',starts_at:'2030-12-01T10:00:00Z',units:1,unit_price_cents:2000}}});
function setup(){
 const store={verify:vi.fn<ResolutionStore['verify']>().mockResolvedValue(operator),prepare:vi.fn<ResolutionStore['prepare']>().mockResolvedValue(stored()),finish:vi.fn<ResolutionStore['finish']>().mockResolvedValue('done'),release:vi.fn<ResolutionStore['release']>().mockResolvedValue(undefined)};
 const provider={inspect:vi.fn(async()=> 'expired' as const),expire:vi.fn(async()=> 'expired' as const)};
 return {store,provider,handler:resolutionHandler(store,provider,true)};
}
const req=(body:unknown={attempt_id:attempt,request_id:request},token:string|null=jwt(),method='POST')=>new Request('https://functions.test/sitting-payment-resolution',{method,headers:token?{authorization:'Bearer '+token}:{},...(method==='POST'?{body:JSON.stringify(body)}:{})});
it('service fermé : aucun accès à Auth, à la base ou à Stripe',async()=>{
 const {store,provider}=setup(),response=await resolutionHandler(store,provider,false)(req());expect(response.status).toBe(503);expect(response.headers.get('Cache-Control')).toBe('no-store');expect(store.verify).not.toHaveBeenCalled();expect(store.prepare).not.toHaveBeenCalled();expect(provider.expire).not.toHaveBeenCalled();
});
it('méthodes bornées avant toute intervention',async()=>{const {handler,store}=setup();expect((await handler(req(null,null,'OPTIONS'))).status).toBe(204);expect((await handler(req(null,null,'GET'))).status).toBe(405);expect(store.prepare).not.toHaveBeenCalled();});
it.each([null,'bad',jwt({sub:'other'}),jwt({role:'service_role'}),jwt({session_id:null}),jwt({session_id:'bad'})])('refuse une identité incohérente : %s',async token=>{const {handler,store}=setup();expect((await handler(req(undefined,token))).status).toBe(401);expect(store.prepare).not.toHaveBeenCalled();});
it('Auth doit vérifier le jeton avant ses déclarations',async()=>{const {handler,store}=setup();store.verify.mockResolvedValue(null);expect((await handler(req())).status).toBe(401);expect(store.prepare).not.toHaveBeenCalled();});
it.each([{attempt_id:attempt,request_id:request,outcome:'expired'},{attempt_id:attempt,request_id:request,operator_id:operator},{attempt_id:attempt,request_id:request,stripe_account:'acct_guard'},{attempt_id:attempt,request_id:request,claim},[],null,{attempt_id:'bad',request_id:request}])('corps strict sans preuve ou identité cliente : %j',async body=>{
 const {handler,store}=setup();expect((await handler(req(body))).status).toBe(400);expect(store.prepare).not.toHaveBeenCalled();
});
it('corps trop grand refusé sans se fier à Content-Length',async()=>{const {handler,store}=setup();expect((await handler(new Request('https://functions.test',{method:'POST',headers:{authorization:'Bearer '+jwt()},body:' '.repeat(1025)}))).status).toBe(400);expect(store.prepare).not.toHaveBeenCalled();});
it('contrôle d’autorisation en base avant toute expiration',async()=>{
 const {handler,store,provider}=setup();store.prepare.mockRejectedValue(new ResolutionError('forbidden'));const response=await handler(req());expect(response.status).toBe(403);expect(provider.expire).not.toHaveBeenCalled();expect(store.finish).not.toHaveBeenCalled();
});
it('succès seulement après preuve serveur puis transaction métier, sans lien ni identifiant exposé',async()=>{
 const {handler,store,provider}=setup(),response=await handler(req());expect(response.status).toBe(200);expect(await response.json()).toEqual({status:'done'});
 expect(store.prepare).toHaveBeenCalledWith(attempt,request,{id:operator,session});expect(provider.expire).toHaveBeenCalledWith((stored() as Extract<ResolutionState,{status:'prepared'}>).saved,'cs_test_fictif');expect(provider.inspect).not.toHaveBeenCalled();
 expect(store.finish).toHaveBeenCalledWith(request,claim,{id:operator,session},'expired');expect(store.release).toHaveBeenCalledWith(request,claim,{id:operator,session});
});
it('sans intention d’annulation : simple diagnostic, aucune expiration',async()=>{
 const {handler,store,provider}=setup();store.prepare.mockResolvedValue({...stored(),can_expire:false} as ResolutionState);store.finish.mockResolvedValue('held');
 expect(await (await handler(req())).json()).toEqual({status:'held'});expect(provider.inspect).toHaveBeenCalledTimes(1);expect(provider.expire).not.toHaveBeenCalled();
});
it.each(['payment_detected','in_progress','reconciliation_required','open'] as const)('résultat %s consigné sans résolution',async outcome=>{
 const {handler,store,provider}=setup();provider.expire.mockResolvedValue(outcome as 'expired');store.finish.mockResolvedValue('held');expect(await (await handler(req())).json()).toEqual({status:'held'});expect(store.finish).toHaveBeenCalledWith(request,claim,{id:operator,session},outcome);
});
it.each(['done','held'] as const)('rejeu terminal %s : aucun appel Stripe',async status=>{const {handler,store,provider}=setup();store.prepare.mockResolvedValue({status});expect(await (await handler(req())).json()).toEqual({status});expect(provider.expire).not.toHaveBeenCalled();expect(provider.inspect).not.toHaveBeenCalled();expect(store.finish).not.toHaveBeenCalled();});
it('ancien bail : statut retry_required, aucun succès présumé',async()=>{const {handler,store}=setup();store.finish.mockResolvedValue('stale');const response=await handler(req());expect(response.status).toBe(409);expect(await response.json()).toEqual({status:'retry_required'});});
it('révocation à la fin : erreur autorisation et absence de succès',async()=>{const {handler,store}=setup();store.finish.mockRejectedValue(new ResolutionError('forbidden'));expect((await handler(req())).status).toBe(403);expect(store.release).toHaveBeenCalled();});
it('panne Stripe : bail libéré, historique conservé, erreur privée masquée',async()=>{const {handler,store,provider}=setup();provider.expire.mockRejectedValue(Error('clé privée lien'));const response=await handler(req());expect(response.status).toBe(503);expect(await response.json()).toEqual({status:'unavailable'});expect(store.finish).not.toHaveBeenCalled();expect(store.release).toHaveBeenCalledTimes(1);});
it('erreur de libération après succès : ne pas annuler un résultat déjà enregistré',async()=>{const {handler,store}=setup();store.release.mockRejectedValue(Error('panne'));expect(await (await handler(req())).json()).toEqual({status:'done'});});
it('une preuve expired seule ne remplace jamais une transaction refusée',async()=>{const {handler,store}=setup();store.finish.mockResolvedValue('held');expect(await (await handler(req())).json()).toEqual({status:'held'});});
it('résultat métier done incohérent avec un simple diagnostic : ne pas annoncer un succès',async()=>{const {handler,store}=setup();store.prepare.mockResolvedValue({...stored(),can_expire:false} as ResolutionState);expect((await handler(req())).status).toBe(503);});
it.each([{id:'wrong'},{operator_id:'other'},{session:'cs_live_other'},{claim:'bad'},{can_expire:null}])('réservation incohérente %j refusée avant Stripe',async patch=>{const {handler,store,provider}=setup();store.prepare.mockResolvedValue({...stored(),...patch} as ResolutionState);expect((await handler(req())).status).toBe(503);expect(provider.expire).not.toHaveBeenCalled();expect(provider.inspect).not.toHaveBeenCalled();});
