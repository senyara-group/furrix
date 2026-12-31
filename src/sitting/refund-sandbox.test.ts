import { expect, it, vi } from 'vitest';
import { sandboxRefundExecutor, type SandboxRefundCommand } from '../../supabase/functions/_shared/sitting-refund-sandbox';
import { sandboxRefundWorkflow } from '../../supabase/functions/_shared/sitting-refund-workflow';
import { FURRIX_STRIPE_SANDBOX } from '../../supabase/functions/sitter-stripe-onboarding/stripe';

const now=Date.parse('2027-01-01T10:00:00Z');
const command:SandboxRefundCommand={state:'sandbox_command',request_id:'10000000-0000-4000-8000-000000000001',attempt_id:'10000000-0000-4000-8000-000000000002',claim:'10000000-0000-4000-8000-000000000003',stripe_account:'acct_guard',payment_intent:'pi_fixture',original_amount_cents:4000,refund_amount_cents:2000,application_fee_cents:600,refund_application_fee:false,first_claimed_at:new Date(now-60_000).toISOString(),lease_until:new Date(now+60_000).toISOString()};
const charge={id:'ch_fixture',object:'charge',payment_intent:'pi_fixture',livemode:false,currency:'eur',status:'succeeded',paid:true,captured:true,amount:4000,amount_captured:4000,amount_refunded:0,refunded:false,disputed:false};
const pi={id:'pi_fixture',object:'payment_intent',livemode:false,status:'succeeded',currency:'eur',amount:4000,amount_received:4000,application_fee_amount:600,metadata:{furrix_attempt:command.attempt_id},latest_charge:charge};
const empty={object:'list',has_more:false,data:[]};
const refund={id:'re_fixture',object:'refund',payment_intent:'pi_fixture',charge:'ch_fixture',currency:'eur',amount:2000,status:'pending',metadata:{furrix_refund_request:command.request_id},description:'secret customer text'};
type Fixtures={platform:unknown;pi:unknown;refunds:unknown;disputes:unknown;created:unknown;current:unknown};
function setup(f:Partial<Fixtures>={},cfg:Partial<Parameters<typeof sandboxRefundExecutor>[0]>={}){
 const x={platform:{id:FURRIX_STRIPE_SANDBOX},pi,refunds:empty,disputes:empty,created:refund,current:{...refund,status:'succeeded'},...f};
 const send=vi.fn<typeof fetch>().mockImplementation(async (url,init)=>{
  const path=String(url).replace('https://api.stripe.com/v1/','');
  const data=path==='account'?x.platform:path.startsWith('payment_intents/')?x.pi:path.startsWith('refunds?')?x.refunds:path.startsWith('disputes?')?x.disputes:path==='refunds'&&init?.method==='POST'?x.created:path==='refunds/re_fixture'?x.current:undefined;
  if(data instanceof Error)throw data;if(data===undefined)throw Error('unexpected path '+path);
  return Response.json(data);
 });
 return {send,run:sandboxRefundExecutor({project:'https://jemikzqgbpaivlujnfgl.supabase.co',secret:'sk_test_fixture',enabled:true,send,authorize:async()=>true,now:()=>now,...cfg})};
}
const countPosts=(send:ReturnType<typeof vi.fn<typeof fetch>>)=>send.mock.calls.filter(c=>c[1]?.method==='POST').length;
it('commande durable partielle : bon compte Connect, montant/commission explicites, même référence puis relecture',async()=>{
 const {send,run}=setup();expect(await run(command)).toEqual({outcome:'observed',receipt:{request_id:command.request_id,account:'acct_guard',intent:'pi_fixture',refund_id:'re_fixture',currency:'eur',amount:2000,status:'succeeded',livemode:false}});
 expect(send.mock.calls.map(c=>[String(c[0]),c[1]?.method])).toEqual([
  ['https://api.stripe.com/v1/account','GET'],['https://api.stripe.com/v1/payment_intents/pi_fixture?expand%5B0%5D=latest_charge','GET'],
  ['https://api.stripe.com/v1/refunds?payment_intent=pi_fixture&limit=1','GET'],['https://api.stripe.com/v1/disputes?payment_intent=pi_fixture&limit=1','GET'],
  ['https://api.stripe.com/v1/refunds','POST'],['https://api.stripe.com/v1/refunds/re_fixture','GET']]);
 expect(send.mock.calls[0]?.[1]?.headers).not.toHaveProperty('Stripe-Account');
 for(const c of send.mock.calls.slice(1))expect(c[1]?.headers).toMatchObject({'Stripe-Account':'acct_guard','Stripe-Version':'2026-11-18.endive'});
 const post=send.mock.calls[4]?.[1];expect(post?.headers).toMatchObject({'Idempotency-Key':'furrix-refund-'+command.request_id});
 expect(Object.fromEntries(post?.body as URLSearchParams)).toEqual({payment_intent:'pi_fixture',amount:'2000',refund_application_fee:'false','metadata[furrix_refund_request]':command.request_id});
});
it('remboursement intégral et flag de remboursement de commission explicite',async()=>{
 const full={...refund,amount:4000};const {run,send}=setup({created:full,current:full});const r=await run({...command,refund_amount_cents:4000,refund_application_fee:true});
 expect(r).toMatchObject({outcome:'observed',receipt:{amount:4000,status:'pending'}});
 expect((send.mock.calls[4]?.[1]?.body as URLSearchParams).get('refund_application_fee')).toBe('true');
});
it.each([{enabled:false},{secret:'sk_live_fixture'},{project:'https://production.supabase.co'}])('verrous sandbox : aucun appel %j',async cfg=>{
 const {run,send}=setup({},cfg);expect(await run(command)).toEqual({outcome:'review_required'});expect(send).not.toHaveBeenCalled();
});
it.each([{refund_amount_cents:0},{refund_amount_cents:4001},{refund_amount_cents:1.5},{stripe_account:FURRIX_STRIPE_SANDBOX},{first_claimed_at:new Date(now-23*3600_000).toISOString()},{lease_until:new Date(now).toISOString()},{lease_until:new Date(now+3600_000).toISOString()},{request_id:'bad'},{payment_intent:'ch_no'}])('commande invalide ou trop ancienne : aucun appel %j',async patch=>{
 const {run,send}=setup();expect(await run({...command,...patch})).toEqual({outcome:'review_required'});expect(send).not.toHaveBeenCalled();
});
it('autre plateforme : arrêt après GET account',async()=>{
 const {run,send}=setup({platform:{id:'acct_wrong'}});expect(await run(command)).toEqual({outcome:'review_required'});expect(send).toHaveBeenCalledTimes(1);
});
it.each([{livemode:true},{amount_received:3999},{application_fee_amount:0},{metadata:{furrix_attempt:'other'}},{latest_charge:{...charge,amount_refunded:1}},{latest_charge:{...charge,refunded:true}},{latest_charge:{...charge,disputed:true}},{latest_charge:{...charge,captured:false}},{latest_charge:{...charge,payment_intent:'pi_other'}},{latest_charge:{...charge,livemode:true}}])('boîte de preuve incohérente : aucun POST %j',async patch=>{
 const {run,send}=setup({pi:{...pi,...patch}});expect(await run(command)).toEqual({outcome:'review_required'});expect(countPosts(send)).toBe(0);
});
it.each([{refunds:{...empty,data:[{id:'re_external',status:'pending'}]}},{refunds:{...empty,has_more:true}},{disputes:{...empty,data:[{id:'du_external',status:'won'}]}},{disputes:{object:'not-list',data:[]}}])('antécédents ou liste incomplète : revue humaine, aucun POST %j',async f=>{
 const {run,send}=setup(f);expect(await run(command)).toEqual({outcome:'review_required'});expect(countPosts(send)).toBe(0);
});
it('bail expiré pendant les GET : aucun POST',async()=>{
 const clock=vi.fn().mockReturnValueOnce(now).mockReturnValue(now+61_000);const {run,send}=setup({}, {now:clock});
 expect(await run(command)).toEqual({outcome:'review_required'});expect(countPosts(send)).toBe(0);
});
it('coupure lors du POST : même référence lors de la reprise avec un nouveau bail',async()=>{
 const first=setup({created:Error('réseau')});expect(await first.run(command)).toEqual({outcome:'retry_required'});
 const second=setup();expect((await second.run({...command,claim:'10000000-0000-4000-8000-000000000004'})).outcome).toBe('observed');
 const key=(x:typeof first)=>(x.send.mock.calls.find(c=>c[1]?.method==='POST')?.[1]?.headers as Record<string,string>)['Idempotency-Key'];
 expect(key(first)).toBe(key(second));
});
it('si le POST précédent a créé un remboursement, la reprise ne tente rien de nouveau',async()=>{
 const {run,send}=setup({refunds:{...empty,data:[refund]}});expect(await run(command)).toEqual({outcome:'review_required'});expect(countPosts(send)).toBe(0);
});
it.each([{created:{...refund,amount:1}},{current:{...refund,id:'re_other'}},{current:{...refund,metadata:{}}},{current:Error('réseau')},{current:{...refund,livemode:true}}])('après POST, preuve incomplète ou relecture impossible : revue humaine %j',async f=>{
 const {run,send}=setup(f);expect(await run(command)).toEqual({outcome:'review_required'});expect(countPosts(send)).toBe(1);
});
it('une réponse Stripe nulle reste un statut inconnu, pas une confirmation',async()=>{
 const {run}=setup({current:{...refund,status:null}});expect(await run(command)).toMatchObject({outcome:'observed',receipt:{status:'unknown'}});
});

it('revalidation du même bail après les quatre GET, refusée : aucun POST',async()=>{
 const authorize=vi.fn(async()=>false),{run,send}=setup({}, {authorize});
 expect(await run(command)).toEqual({outcome:'review_required'});
 expect(authorize).toHaveBeenCalledWith(command);expect(send).toHaveBeenCalledTimes(4);
 expect(countPosts(send)).toBe(0);
});
it('indisponibilité de la revalidation : rien n’est envoyé',async()=>{
 const {run,send}=setup({}, {authorize:async()=>{throw Error('session');}});
 expect(await run(command)).toEqual({outcome:'retry_required'});expect(countPosts(send)).toBe(0);
});
it('bail expiré pendant la revalidation : rien n’est envoyé',async()=>{
 const clock=vi.fn().mockReturnValueOnce(now).mockReturnValueOnce(now).mockReturnValue(now+61_000);
 const {run,send}=setup({}, {now:clock});
 expect(await run(command)).toEqual({outcome:'review_required'});expect(countPosts(send)).toBe(0);
});

function workflow(f:Partial<Fixtures>={},cfg:Partial<Parameters<typeof sandboxRefundWorkflow>[0]>={}){
 const {send}=setup(f);
 const repository={
  claim:vi.fn<()=>Promise<unknown>>().mockResolvedValue(command),
  revalidate:vi.fn<(request:string,lease:string)=>Promise<boolean>>().mockResolvedValue(true),
  finish:vi.fn<(request:string,lease:string,outcome:unknown)=>Promise<unknown>>().mockResolvedValue('stripe_observed'),
 };
 return {send,repository,run:sandboxRefundWorkflow({project:'https://jemikzqgbpaivlujnfgl.supabase.co',secret:'sk_test_fixture',enabled:true,send,now:()=>now,...cfg},repository)};
}
it('orchestration fermée : même la base n’est pas sollicitée',async()=>{
 const {run,repository,send}=workflow({}, {enabled:false});expect(await run(command.request_id)).toBe('unavailable');
 expect(repository.claim).not.toHaveBeenCalled();expect(send).not.toHaveBeenCalled();
});
it.each(['review_required','stripe_observed','zero_refund_no_command'])('état de base terminal %s : aucun appel Stripe',async state=>{
 const {run,repository,send}=workflow();repository.claim.mockResolvedValue({state});expect(await run(command.request_id)).toBe(state);
 expect(send).not.toHaveBeenCalled();expect(repository.finish).not.toHaveBeenCalled();
});
it('orchestration : bail exact, réautorisation, reçu projeté, confirmation uniquement par la base',async()=>{
 const {run,repository,send}=workflow();expect(await run(command.request_id)).toBe('stripe_observed');
 expect(repository.claim).toHaveBeenCalledWith(command.request_id);
 expect(repository.revalidate).toHaveBeenCalledWith(command.request_id,command.claim);
 expect(repository.finish).toHaveBeenCalledWith(command.request_id,command.claim,{outcome:'observed',receipt:expect.objectContaining({refund_id:'re_fixture',status:'succeeded'})});
 expect(repository.revalidate.mock.invocationCallOrder[0]).toBeLessThan(send.mock.invocationCallOrder[4]!);
});
it('réponse base perdue après POST : ne confirme rien et ne crée pas de deuxième remboursement',async()=>{
 const {run,repository,send}=workflow();repository.finish.mockRejectedValue(Error('réseau'));
 expect(await run(command.request_id)).toBe('unavailable');expect(countPosts(send)).toBe(1);expect(repository.finish).toHaveBeenCalledTimes(1);
});
it('commande appartenant à un autre dossier : aucun appel Stripe ni écriture de résultat',async()=>{
 const {run,repository,send}=workflow();repository.claim.mockResolvedValue({...command,request_id:command.attempt_id});
 expect(await run(command.request_id)).toBe('unavailable');expect(send).not.toHaveBeenCalled();expect(repository.finish).not.toHaveBeenCalled();
});
