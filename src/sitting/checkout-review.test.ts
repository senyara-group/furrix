import { expect, it, vi } from 'vitest';
import { sittingCheckoutReview } from '../../supabase/functions/_shared/sitting-checkout-expiry';
import type { SavedSittingCheckout } from '../../supabase/functions/_shared/sitting-checkout';
import { FURRIX_STRIPE_SANDBOX } from '../../supabase/functions/sitter-stripe-onboarding/stripe';
const saved:SavedSittingCheckout={id:'10000000-0000-4000-8000-000000000001',stripe_account:'acct_guard',commission_basis_points:'1250',
 request:{owner_id:'owner',sitter_id:'guard',status:'accepted',starts_at:'2030-12-01T12:00:00Z',units:3,unit_price_cents:2000},
 prepared_at:Date.parse('2026-11-27T12:00:00Z')/1000,expires_at:Date.parse('2026-11-27T13:00:00Z')/1000};
const session='cs_test_review';
const pi=(patch:object={})=>({id:'pi_review',livemode:false,currency:'eur',amount:6000,application_fee_amount:750,
 metadata:{furrix_attempt:saved.id},status:'requires_payment_method',amount_received:0,amount_capturable:0,latest_charge:null,...patch});
const snapshot=(patch:object={})=>({id:session,livemode:false,mode:'payment',currency:'eur',amount_total:6000,
 client_reference_id:saved.id,metadata:{furrix_attempt:saved.id},expires_at:saved.expires_at,status:'open',payment_status:'unpaid',payment_intent:null,
 recovered_from:null,after_expiration:null,payment_method_types:['card'],...patch});
function setup(patch:object={}){
 const send=vi.fn<typeof fetch>().mockImplementation(async(url,init)=>{
  if((init?.method??'GET')!=='GET')throw Error('Toute mutation est interdite pendant le diagnostic');
  return Response.json(String(url).endsWith('/v1/account')?{id:FURRIX_STRIPE_SANDBOX}:snapshot(patch));
 });
 return {send,review:sittingCheckoutReview({enabled:true,secret:'sk_test_fictif',transport:send})};
}
it.each([
 [{},'open'],
 [{payment_intent:pi()},'open'],
 [{status:'expired'},'expired'],
 [{status:'expired',payment_intent:pi({status:'canceled'})},'expired'],
 [{status:'complete',payment_status:'paid'},'payment_detected'],
 [{payment_intent:pi({status:'requires_capture',amount_capturable:6000})},'payment_detected'],
 [{payment_intent:pi({amount_received:1})},'payment_detected'],
 [{payment_intent:pi({latest_charge:{disputed:true}})},'payment_detected'],
 [{payment_intent:pi({latest_charge:{amount_refunded:1}})},'payment_detected'],
 [{payment_intent:pi({status:'processing'})},'in_progress'],
 [{payment_intent:pi({status:'requires_action'})},'in_progress'],
 [{status:'complete'},'in_progress'],
 [{payment_intent:pi({latest_charge:'ch_not_expanded'})},'reconciliation_required'],
 [{recovered_from:'cs_test_previous'},'reconciliation_required'],
 [{after_expiration:{recovery:{enabled:true}}},'reconciliation_required'],
] as const)('diagnostic %j : %s, sans mutation ni données personnelles',async(patch,outcome)=>{
 const {send,review}=setup({...patch,url:'https://checkout.stripe.com/private',customer_email:'private@example.test'});
 expect(await review(saved,session)).toBe(outcome);
 expect(send).toHaveBeenCalledTimes(2);
 expect(send.mock.calls.every(([,init])=>(init?.method??'GET')==='GET'&&init?.body===undefined)).toBe(true);
 expect(String(send.mock.calls[1]?.[0])).toBe('https://api.stripe.com/v1/checkout/sessions/'+session+'?expand%5B0%5D=payment_intent.latest_charge');
 expect(send.mock.calls[0]?.[1]?.headers).not.toHaveProperty('Stripe-Account');
 expect(send.mock.calls[1]?.[1]?.headers).toMatchObject({'Stripe-Account':'acct_guard'});
});
it('une tentative ancienne sans session reste à rapprocher : aucune recherche ou création de remplacement',async()=>{
 const {review,send}=setup();expect(await review(saved,null)).toBe('reconciliation_required');expect(send).not.toHaveBeenCalled();
});
it('plusieurs relectures ne ferment pas une session encore ouverte',async()=>{
 const {review,send}=setup();expect(await review(saved,session)).toBe('open');expect(await review(saved,session)).toBe('open');
 expect(send).toHaveBeenCalledTimes(4);expect(send.mock.calls.some(([url])=>String(url).includes('/expire'))).toBe(false);
});
it.each([{livemode:true},{amount_total:1},{metadata:{furrix_attempt:'other'}},{client_reference_id:'other'},{id:'cs_test_other'},
 {currency:'usd'},{payment_intent:'pi_unexpanded'},{payment_intent:pi({application_fee_amount:1})}])('incohérence %j : diagnostic refusé, pas de correction automatique',async patch=>{
 const {review,send}=setup(patch);await expect(review(saved,session)).rejects.toThrow('invalid_checkout');expect(send).toHaveBeenCalledTimes(2);
});
it.each([{enabled:false,secret:'sk_test_fictif',error:'payments_unavailable'},{enabled:true,secret:'sk_live_fictif',error:'test_key_required'}])('interrupteur et mode test obligatoires : $error',async({enabled,secret,error})=>{
 const {send}=setup();await expect(sittingCheckoutReview({enabled,secret,transport:send})(saved,session)).rejects.toThrow(error);expect(send).not.toHaveBeenCalled();
});
it('mauvaise plateforme : arrêt avant la lecture du compte gardien',async()=>{
 const {send,review}=setup();send.mockResolvedValueOnce(Response.json({id:'acct_other'}));await expect(review(saved,session)).rejects.toThrow('wrong_sandbox');expect(send).toHaveBeenCalledTimes(1);
});
it('identifiants non test et tentative invalide refusés avant tout appel',async()=>{
 const {send,review}=setup();await expect(review(saved,'cs_live_other')).rejects.toThrow('invalid_session');
 await expect(review({...saved,stripe_account:FURRIX_STRIPE_SANDBOX},session)).rejects.toThrow('invalid_attempt');expect(send).not.toHaveBeenCalled();
});
it.each(['network','http','json'])('erreur %s : détail privé masqué et aucune seconde lecture supposée réussie',async kind=>{
 const {send,review}=setup();send.mockResolvedValueOnce(Response.json({id:FURRIX_STRIPE_SANDBOX}));
 if(kind==='network')send.mockRejectedValueOnce(Error('secret privé et URL'));
 else send.mockResolvedValueOnce(new Response('secret privé et URL',{status:kind==='http'?500:200}));
 await expect(review(saved,session)).rejects.toThrow(/^stripe_unavailable$/);expect(send).toHaveBeenCalledTimes(2);
});
