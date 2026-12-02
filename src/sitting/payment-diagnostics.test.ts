import { expect, it, vi } from 'vitest';
import { paymentStripeCall, logPaymentStripeDiagnostic } from '../../supabase/functions/_shared/sitting-stripe-diagnostics';
import { sittingCheckout, type SavedSittingCheckout } from '../../supabase/functions/_shared/sitting-checkout';
import { sittingCheckoutExpiry, sittingCheckoutReview } from '../../supabase/functions/_shared/sitting-checkout-expiry';
import { paymentReceiptReader } from '../../supabase/functions/sitting-payment-events/provider';
import { FURRIX_STRIPE_SANDBOX } from '../../supabase/functions/sitter-stripe-onboarding/stripe';
const endpoint='https://api.stripe.com/v1/checkout/sessions';
const request={headers:{Authorization:'Bearer sk_test_private'}};
const refusal=(body:unknown, id='req_safe123')=>Response.json(body,{status:400,headers:{'Request-Id':id}});
it.each([
 [{error:{code:'parameter_unknown',message:'sk_test_private email@example.test',param:'private',request_log_url:'https://checkout.stripe.com/private'}},'parameter_unknown'],
 [{error:{code:'sk_test_private',type:'invalid_request_error'}},'invalid_request_error'],
 [{error:{code:'unknown_private',type:'unknown_private'}},'stripe_error'],
 [null,'stripe_error'], [[], 'stripe_error'],
] as const)('projection fermée des erreurs Stripe : %j',async(body,code)=>{
 const report=vi.fn(),send=vi.fn<typeof fetch>().mockResolvedValue(refusal(body));
 await expect(paymentStripeCall(send,report)('create_session',endpoint,request)).rejects.toThrow('stripe_unavailable');
 expect(report.mock.calls).toEqual([[{event:'sitting_stripe_error',operation:'create_session',http_status:400,code,request_id:'req_safe123'}]]);
 expect(send).toHaveBeenCalledTimes(1);
});
it.each(['https://checkout.stripe.com/private','req_'+'a'.repeat(81),'sk_test_private',''])('référence de requête invalide supprimée : %s',async id=>{
 const report=vi.fn();await expect(paymentStripeCall(vi.fn<typeof fetch>().mockResolvedValue(refusal({},id)),report)('platform',endpoint,request)).rejects.toThrow();
 expect(report.mock.calls[0]?.[0].request_id).toBeNull();
});
it.each([200,503])('HTML HTTP %s : aucun texte brut journalisé',async status=>{
 const report=vi.fn(),send=vi.fn<typeof fetch>().mockResolvedValue(new Response('sk_test_private secret html',{status}));
 await expect(paymentStripeCall(send,report)('read_session',endpoint,request)).rejects.toThrow('stripe_unavailable');
 expect(report.mock.calls).toEqual([[{event:'sitting_stripe_error',operation:'read_session',http_status:status,code:'invalid_response',request_id:null}]]);
});
it('coupure réseau : pas de nouvelle requête ni contenu de l’exception',async()=>{
 const report=vi.fn(),send=vi.fn<typeof fetch>().mockRejectedValue(Error('sk_test_private https://checkout.stripe.com/private'));
 await expect(paymentStripeCall(send,report)('expire_session',endpoint,request)).rejects.toThrow('stripe_unavailable');
 expect(report.mock.calls).toEqual([[{event:'sitting_stripe_error',operation:'expire_session',http_status:null,code:'network_error',request_id:null}]]);
 expect(send).toHaveBeenCalledTimes(1);
});
it('aucun journal de réussite, même si la réponse contient un lien privé',async()=>{
 const report=vi.fn(),body={url:'https://checkout.stripe.com/private'};
 expect(await paymentStripeCall(vi.fn<typeof fetch>().mockResolvedValue(Response.json(body)),report)('create_session',endpoint,request)).toEqual(body);
 expect(report).not.toHaveBeenCalled();
});
it.each([null,[],'private'])('réponse réussie mais non objet : diagnostic sans contenu %j',async body=>{
 const report=vi.fn();await expect(paymentStripeCall(vi.fn<typeof fetch>().mockResolvedValue(Response.json(body)),report)('read_session',endpoint,request)).rejects.toThrow('stripe_unavailable');
 expect(report.mock.calls[0]?.[0].code).toBe('invalid_response');
});
it('panne du journal : le résultat reste indisponible',async()=>{
 const report=vi.fn(()=>{throw Error('journal en panne');});
 await expect(paymentStripeCall(vi.fn<typeof fetch>().mockResolvedValue(refusal({})),report)('create_session',endpoint,request)).rejects.toThrow('stripe_unavailable');
 expect(report).toHaveBeenCalledTimes(1);
});
it('point de sortie : seul l’événement structuré est imprimé',()=>{
 const warn=vi.spyOn(console,'warn').mockImplementation(()=>{});
 try{const event={event:'sitting_stripe_error',operation:'read_session',http_status:429,code:'rate_limit',request_id:'req_safe123'} as const;
 logPaymentStripeDiagnostic(event);expect(warn).toHaveBeenCalledTimes(1);expect(warn).toHaveBeenCalledWith(JSON.stringify(event));}finally{warn.mockRestore();}
});
const saved:SavedSittingCheckout={id:'10000000-0000-4000-8000-000000000001',stripe_account:'acct_guard',commission_basis_points:'1250',
 request:{owner_id:'owner',sitter_id:'guard',status:'accepted',starts_at:'2026-12-10T12:00:00Z',units:3,unit_price_cents:2000},
 prepared_at:Date.parse('2026-12-01T12:00:00Z')/1000,expires_at:Date.parse('2026-12-01T13:00:00Z')/1000};
it('création : refus identifié sans changer la clé d’origine ni renvoyer le lien',async()=>{
 const report=vi.fn(),send=vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({id:FURRIX_STRIPE_SANDBOX}))
  .mockResolvedValueOnce(refusal({error:{type:'invalid_request_error',message:'secret'}}));
 await expect(sittingCheckout({enabled:true,secret:'sk_test_private',transport:send,report}).create(saved,saved.prepared_at)).rejects.toThrow('stripe_unavailable');
 expect(report.mock.calls[0]?.[0]).toMatchObject({operation:'create_session',code:'invalid_request_error'});
 expect(send.mock.calls[1]?.[1]?.headers).toHaveProperty('Idempotency-Key','furrix-sitting-checkout-v1-'+saved.id);
 expect(send).toHaveBeenCalledTimes(2);
});
it('inspection seule : le diagnostic ne provoque aucune expiration',async()=>{
 const report=vi.fn(),send=vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({id:FURRIX_STRIPE_SANDBOX})).mockResolvedValueOnce(refusal({error:{code:'resource_missing'}}));
 await expect(sittingCheckoutReview({enabled:true,secret:'sk_test_private',transport:send,report})(saved,'cs_test_safe')).rejects.toThrow('stripe_unavailable');
 expect(report.mock.calls[0]?.[0]).toMatchObject({operation:'read_session',code:'resource_missing'});
 expect(send.mock.calls.every(([,init])=>init?.method!=='POST')).toBe(true);
});
it('réception signée : erreur de relecture diagnostiquée sans inventer de reçu',async()=>{
 const report=vi.fn(),send=vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({id:FURRIX_STRIPE_SANDBOX})).mockResolvedValueOnce(refusal({error:{code:'resource_missing'}}));
 await expect(paymentReceiptReader('sk_test_private',send,report)({id:'evt_safe',account:'acct_guard',session:'cs_test_safe',created:saved.prepared_at,type:'checkout.session.completed',paid:true,livemode:false})).rejects.toThrow('stripe_unavailable');
 expect(report.mock.calls[0]?.[0].operation).toBe('read_session');
});
it('expiration : une réponse POST perdue reste relue même si le journal échoue',async()=>{
 const body={id:'cs_test_safe',livemode:false,mode:'payment',currency:'eur',amount_total:6000,client_reference_id:saved.id,
  metadata:{furrix_attempt:saved.id},expires_at:saved.expires_at,status:'open',payment_status:'unpaid',payment_intent:null,
  recovered_from:null,after_expiration:null,payment_method_types:['card']};
 let reads=0;
 const send=vi.fn<typeof fetch>().mockImplementation(async(url,init)=>{
  if(String(url).endsWith('/v1/account'))return Response.json({id:FURRIX_STRIPE_SANDBOX});
  if(init?.method==='POST')throw Error('private network error');
  return Response.json({...body,status:reads++?'expired':'open'});
 });
 const report=vi.fn<(event: unknown)=>void>(()=>{throw Error('logger failure');});
 expect(await sittingCheckoutExpiry({enabled:true,secret:'sk_test_private',transport:send,report})(saved,'cs_test_safe')).toBe('expired');
 expect(report.mock.calls[0]?.[0]).toMatchObject({operation:'expire_session',code:'network_error'});
 expect(send.mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(1);
 expect(send).toHaveBeenCalledTimes(4);
});
