import { expect,it,vi } from 'vitest';
import { cancellationSandboxHandler,SandboxError,type SandboxStore } from '../../supabase/functions/sitting-paid-cancellation-sandbox/core';
import { cancellationSandboxReadiness,parseCancellationPolicy } from '../../supabase/functions/sitting-paid-cancellation-sandbox/readiness';

const actor='10000000-0000-4000-8000-000000000001',session='10000000-0000-4000-8000-000000000002',sitting='10000000-0000-4000-8000-000000000003',request='10000000-0000-4000-8000-000000000004',attempt='10000000-0000-4000-8000-000000000005';
const jwt=(over:object={})=>'x.'+btoa(JSON.stringify({sub:actor,session_id:session,role:'authenticated',...over})).replace(/=/g,'')+'.x';
const req=(body:unknown,token:string|null=jwt(),method='POST')=>new Request('https://sandbox.test',{method,headers:token?{authorization:'Bearer '+token}:{},...(method==='POST'?{body:JSON.stringify(body)}:{})});
const review={request_id:request,state:'submitted',actor_role:'owner',original_amount_cents:4000,proposed_refund_cents:2000,submitted_at:'2027-01-01T10:00:00Z',stripe_status:null};
const quote={request_id:request,state:'simulation_only',policy_version:'fixture',actor_role:'owner',phase:'before',timing_band:'7_days_to_48h',currency:'eur',original_amount_cents:4000,proposed_refund_cents:2000,refund_application_fee:false,created_at:'2027-01-01T10:00:00Z'};
const row={...review,attempt_id:attempt,timing_band:'7_days_to_48h',policy_version:'fixture',refund_application_fee:false,can_approve:true,can_reject:true,can_execute:false,secret:'never'};
function setup(enabled=true,execution=false){
 const store={
  verify:vi.fn<SandboxStore['verify']>().mockResolvedValue(actor),
  read:vi.fn<SandboxStore['read']>().mockResolvedValue({can_quote:false,review:{...review,actor_id:'private'}}),
  quote:vi.fn<SandboxStore['quote']>().mockResolvedValue({...quote,claim:'private'}),
  submit:vi.fn<SandboxStore['submit']>().mockResolvedValue('submitted'),
  list:vi.fn<SandboxStore['list']>().mockResolvedValue([row]),
  decide:vi.fn<SandboxStore['decide']>().mockResolvedValue('approved_for_sandbox'),
  execute:vi.fn<SandboxStore['execute']>().mockResolvedValue('stripe_observed'),
 };
 return {store,handler:cancellationSandboxHandler(store,enabled,execution)};
}
it('fermé par défaut : accès désactivé avant session ou base',async()=>{
 const {store,handler}=setup(false);expect((await handler(req({action:'read',sitting_id:sitting}))).status).toBe(503);expect(store.verify).not.toHaveBeenCalled();
});
it('JWT vérifié avant toute action, session_id et rôle indispensables',async()=>{
 const {store,handler}=setup();
 for(const token of [null,jwt({sub:sitting}),jwt({session_id:'bad'}),jwt({role:'service_role'})])expect((await handler(req({action:'read',sitting_id:sitting},token))).status).toBe(401);
 expect(store.read).not.toHaveBeenCalled();
});
it.each([{action:'quote',sitting_id:sitting,request_id:request,amount:1},{action:'submit',request_id:request,actor_id:actor},{action:'execute',request_id:request,refund_application_fee:true},{action:'decide',request_id:request,decision:'approve',policy:{}},{action:'operator_list',after_request:request},{action:'quote',sitting_id:'bad',request_id:request},{action:'read',sitting_id:sitting,extra:'x'.repeat(1024)}])('corps non autorisé : %j',async body=>{
 const {handler,store}=setup(true,true);expect((await handler(req(body))).status).toBe(400);
 for(const fn of [store.read,store.quote,store.submit,store.decide,store.execute,store.list])expect(fn).not.toHaveBeenCalled();
});
it('devis projeté, sans bail et sans identité privée',async()=>{
 const {handler,store}=setup();const r=await handler(req({action:'quote',sitting_id:sitting,request_id:request}));
 expect(r.status).toBe(200);const {phase,...publicQuote}=quote;expect(await r.json()).toEqual({status:'ok',data:publicQuote});
 expect(store.quote).toHaveBeenCalledWith(sitting,request,{id:actor,session});
});
it('lecture commune et soumission par identité vérifiée',async()=>{
 const {handler,store}=setup();expect(await (await handler(req({action:'read',sitting_id:sitting}))).json()).toEqual({status:'ok',data:{can_quote:false,review}});
 expect(await (await handler(req({action:'submit',request_id:request}))).json()).toEqual({status:'ok',state:'submitted'});
 expect(store.submit).toHaveBeenCalledWith(request,{id:actor,session});
});
it('liste opérateur sans champ inattendu, curseur explicite, exécution fermée indépendamment',async()=>{
 const {handler,store}=setup();const r=await handler(req({action:'operator_list',after_at:review.submitted_at,after_request:request}));
 const {secret,...publicRow}=row;expect(await r.json()).toEqual({status:'ok',data:[publicRow],execution_enabled:false});
 expect(store.list).toHaveBeenCalledWith({id:actor,session},{at:review.submitted_at,request});
 expect((await handler(req({action:'execute',request_id:request}))).status).toBe(503);expect(store.execute).not.toHaveBeenCalled();
});
it('décision et exécution sont distinctes : aucune exécution implicite',async()=>{
 const {handler,store}=setup(true,true);
 expect(await (await handler(req({action:'decide',request_id:request,decision:'approve'}))).json()).toEqual({status:'ok',state:'approved_for_sandbox'});
 expect(store.execute).not.toHaveBeenCalled();
 expect(await (await handler(req({action:'execute',request_id:request}))).json()).toEqual({status:'stripe_observed'});
 expect(store.execute).toHaveBeenCalledWith(request,{id:actor,session});
});
it.each(['forbidden','busy','request_unavailable','unavailable'] as const)('erreur serveur fermée %s',async code=>{
 const {handler,store}=setup();store.list.mockRejectedValue(new SandboxError(code));
 const r=await handler(req({action:'operator_list'}));expect(await r.json()).toEqual({status:code});expect(r.status).toBe(code==='forbidden'?403:code==='unavailable'?503:409);
});
it('erreur et réponse incohérente ne dévoilent aucun détail',async()=>{
 const {handler,store}=setup();store.quote.mockResolvedValue({...quote,request_id:attempt,secret:'private'});
 expect(await (await handler(req({action:'quote',sitting_id:sitting,request_id:request}))).json()).toEqual({status:'unavailable'});
 store.read.mockRejectedValue(Error('secret'));
 expect(await (await handler(req({action:'read',sitting_id:sitting}))).json()).toEqual({status:'unavailable'});
});
const fixture=JSON.stringify({version:'test',owner:{'7_days_to_48h':{refund_basis_points:5000,refund_application_fee:false}},sitter:{}});
const ready={requested:'true',project:'https://jemikzqgbpaivlujnfgl.supabase.co',key:'sk_test_fixture',recipe:'true',policy:fixture,execution:'true',postEvents:'true',postSecret:'whsec_fixture',checkoutEvents:'true',checkoutSecret:'whsec_checkoutfixture'};
it('politique explicite, recette DEV et réception post-paiement nécessaires à l’exécution',()=>{
 expect(cancellationSandboxReadiness(ready)).toMatchObject({enabled:true,executionEnabled:true});
 for(const over of [{requested:undefined},{recipe:undefined},{policy:undefined},{project:'https://prod.supabase.co'},{key:'sk_live_fixture'}])expect(cancellationSandboxReadiness({...ready,...over})).toMatchObject({enabled:false,executionEnabled:false});
 for(const over of [{execution:undefined},{postEvents:undefined},{postSecret:''}])expect(cancellationSandboxReadiness({...ready,...over})).toMatchObject({enabled:true,executionEnabled:false});
});
it.each([{checkoutEvents:undefined},{checkoutSecret:''},{checkoutSecret:'invalid'},{checkoutSecret:'whsec_fixture'}])('bloque le remboursement si la destination Checkout est indisponible ou partage le secret : %j',over=>{
 expect(cancellationSandboxReadiness({...ready,...over})).toMatchObject({enabled:true,executionEnabled:false});
});
it.each([{}, {version:'test',owner:{'7_days_to_48h':{refund_basis_points:5000}},sitter:{}},{version:'test',owner:{during:{refund_basis_points:5000,refund_application_fee:false}},sitter:{}},{version:'test',owner:{'7_days_to_48h':{refund_basis_points:0,refund_application_fee:true}},sitter:{}},{version:'test',owner:{},sitter:{}}])('politique incomplète ou hors périmètre : %j',p=>expect(parseCancellationPolicy(JSON.stringify(p))).toBeNull());
