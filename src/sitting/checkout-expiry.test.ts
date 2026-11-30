import { expect, it, vi } from 'vitest';
import { sittingCheckoutExpiry } from '../../supabase/functions/_shared/sitting-checkout-expiry';
import type { SavedSittingCheckout } from '../../supabase/functions/_shared/sitting-checkout';
import { FURRIX_STRIPE_SANDBOX } from '../../supabase/functions/sitter-stripe-onboarding/stripe';

const saved:SavedSittingCheckout={id:'10000000-0000-4000-8000-000000000001',stripe_account:'acct_guard',commission_basis_points:'1250',
 request:{owner_id:'owner',sitter_id:'guard',status:'accepted',starts_at:'2026-12-01T12:00:00Z',units:3,unit_price_cents:2000},
 prepared_at:Date.parse('2026-11-27T12:00:00Z')/1000,expires_at:Date.parse('2026-11-27T13:00:00Z')/1000};
const session='cs_test_example';
const pi=(patch:object={})=>({id:'pi_example',livemode:false,currency:'eur',amount:6000,application_fee_amount:750,
 metadata:{furrix_attempt:saved.id},status:'requires_payment_method',amount_received:0,amount_capturable:0,latest_charge:null,...patch});
const snapshot=(patch:object={})=>({id:session,livemode:false,mode:'payment',currency:'eur',amount_total:6000,
 client_reference_id:saved.id,metadata:{furrix_attempt:saved.id},expires_at:saved.expires_at,status:'open',payment_status:'unpaid',payment_intent:null,
 recovered_from:null,after_expiration:null,payment_method_types:['card'],...patch});
function setup(first:object={},after:object={status:'expired'},postFailure=false){
 let reads=0;
 const send=vi.fn<typeof fetch>().mockImplementation(async(url,init)=>{
  if(String(url).endsWith('/v1/account'))return Response.json({id:FURRIX_STRIPE_SANDBOX});
  if(init?.method==='POST'){
   if(postFailure)throw Error('raw private error');
   return Response.json(snapshot({status:'expired'}));
  }
  return Response.json(snapshot(reads++===0?first:after));
 });
 return {send,expire:sittingCheckoutExpiry({enabled:true,secret:'sk_test_fictif',transport:send})};
}
const posts=(send:ReturnType<typeof setup>['send'])=>send.mock.calls.filter(([,init])=>init?.method==='POST');
it('service fermé ou clé live : aucune requête',async()=>{
 const {send}=setup();await expect(sittingCheckoutExpiry({enabled:false,secret:'sk_test_fictif',transport:send})(saved,session)).rejects.toThrow('payments_unavailable');
 await expect(sittingCheckoutExpiry({enabled:true,secret:'sk_live_fictif',transport:send})(saved,session)).rejects.toThrow('test_key_required');expect(send).not.toHaveBeenCalled();
});
it('session encore inconnue : rapprochement, sans chercher ou créer une session',async()=>{
 const {expire,send}=setup();expect(await expire(saved,null)).toBe('reconciliation_required');expect(send).not.toHaveBeenCalled();
});
it.each(['cs_live_wrong','bad'])('refuse un identifiant de session non test : %s',async id=>{
 const {expire,send}=setup();await expect(expire(saved,id)).rejects.toThrow('invalid_session');expect(send).not.toHaveBeenCalled();
});
it('refuse une autre plateforme avant de consulter ou modifier Checkout',async()=>{
 const {send}=setup();send.mockResolvedValueOnce(Response.json({id:'acct_other'}));
 await expect(sittingCheckoutExpiry({enabled:true,secret:'sk_test_fictif',transport:send})(saved,session)).rejects.toThrow('wrong_sandbox');expect(send).toHaveBeenCalledTimes(1);
});
it('ferme seulement la session du compte gardien, puis exige une relecture',async()=>{
 const {expire,send}=setup();expect(await expire(saved,session)).toBe('expired');
 expect(send.mock.calls[0]?.[1]?.headers).not.toHaveProperty('Stripe-Account');
 expect(posts(send)).toHaveLength(1);const [url,init]=posts(send)[0]!;
 expect(url).toBe('https://api.stripe.com/v1/checkout/sessions/cs_test_example/expire');
 expect(init?.headers).toMatchObject({'Stripe-Account':'acct_guard','Stripe-Version':'2026-11-18.endive','Idempotency-Key':'furrix-sitting-expire-v1-'+saved.id+'-'+session});
 expect(init?.body).toBe('');expect(send).toHaveBeenCalledTimes(4);
 expect(String(send.mock.calls[3]?.[0])).toContain('?expand%5B0%5D=payment_intent.latest_charge');
});
it('une session déjà expirée est un rejeu en lecture seule',async()=>{
 const {expire,send}=setup({status:'expired'});expect(await expire(saved,session)).toBe('expired');expect(posts(send)).toHaveLength(0);
});
it('une réponse perdue est résolue par la relecture, sans deuxième mutation',async()=>{
 const {expire,send}=setup({}, {status:'expired'},true);expect(await expire(saved,session)).toBe('expired');expect(posts(send)).toHaveLength(1);
});
it('un paiement arrivé pendant l’expiration est signalé, sans promettre une annulation',async()=>{
 const {expire,send}=setup({}, {status:'complete',payment_status:'paid',payment_intent:pi({status:'succeeded',amount_received:6000})},true);
 expect(await expire(saved,session)).toBe('payment_detected');expect(posts(send)).toHaveLength(1);
});
it('un succès POST sans fermeture relue reste incertain et le rejeu conserve la même clé',async()=>{
 const {expire,send}=setup({},{});expect(await expire(saved,session)).toBe('reconciliation_required');
 expect(await expire(saved,session)).toBe('reconciliation_required');
 const calls=posts(send);expect(calls).toHaveLength(2);expect(calls[0]?.[1]?.headers).toEqual(calls[1]?.[1]?.headers);expect(calls[0]?.[1]?.body).toBe(calls[1]?.[1]?.body);
});
it('si la relecture échoue après la mutation, aucune fermeture n’est annoncée',async()=>{
 const {expire,send}=setup();send.mockResolvedValueOnce(Response.json({id:FURRIX_STRIPE_SANDBOX})).mockResolvedValueOnce(Response.json(snapshot()))
  .mockResolvedValueOnce(Response.json(snapshot({status:'expired'}))).mockRejectedValueOnce(Error('private error'));
 expect(await expire(saved,session)).toBe('reconciliation_required');
});
it.each([{payment_status:'paid',status:'complete'},{payment_intent:pi({status:'succeeded'})},{payment_intent:pi({amount_received:1})},
 {payment_intent:pi({status:'requires_capture'})},{payment_intent:pi({amount_capturable:6000})},
 {payment_intent:pi({latest_charge:{paid:true}})},{payment_intent:pi({latest_charge:{amount_refunded:1}})}])('un encaissement ou une autorisation interdit la mutation : %j',async first=>{
 const {expire,send}=setup(first);expect(await expire(saved,session)).toBe('payment_detected');expect(posts(send)).toHaveLength(0);
});
it.each(['processing','requires_action','requires_confirmation'])('un paiement %s attend un rapprochement, sans expiration forcée',async status=>{
 const {expire,send}=setup({payment_intent:pi({status})});expect(await expire(saved,session)).toBe('in_progress');expect(posts(send)).toHaveLength(0);
});
it('un PaymentIntent sans paiement peut être expiré, mais doit être annulé à la relecture',async()=>{
 const {expire,send}=setup({payment_intent:pi()},{status:'expired',payment_intent:pi({status:'canceled'})});
 expect(await expire(saved,session)).toBe('expired');expect(posts(send)).toHaveLength(1);
 const stillActive=setup({status:'expired',payment_intent:pi()});expect(await stillActive.expire(saved,session)).toBe('in_progress');expect(posts(stillActive.send)).toHaveLength(0);
});
it.each([{amount_total:1},{currency:'usd'},{livemode:true},{id:'cs_test_other'},{client_reference_id:'wrong'},
 {metadata:{furrix_attempt:'wrong'}},{payment_intent:'pi_not_expanded'},{payment_intent:pi({application_fee_amount:1})}])('une incohérence interdit toute mutation : %j',async first=>{
 const {expire,send}=setup(first);await expect(expire(saved,session)).rejects.toThrow('invalid_checkout');expect(posts(send)).toHaveLength(0);
});
it('une charge dont l’absence de paiement n’est pas démontrée impose un rapprochement',async()=>{
 const {expire,send}=setup({payment_intent:pi({latest_charge:'ch_not_expanded'})});
 expect(await expire(saved,session)).toBe('reconciliation_required');expect(posts(send)).toHaveLength(0);
});
it.each([{after_expiration:{recovery:{enabled:true}}},{recovered_from:'cs_test_previous'},{payment_method_types:['card','sepa_debit']}])('une session récupérable ou un moyen différé exige un traitement dédié : %j',async first=>{
 const {expire,send}=setup(first);expect(await expire(saved,session)).toBe('reconciliation_required');expect(posts(send)).toHaveLength(0);
});
it('les erreurs de transport ne divulguent pas les détails Stripe',async()=>{
 const {send}=setup();send.mockRejectedValue(Error('secret sk_test_private URL'));
 await expect(sittingCheckoutExpiry({enabled:true,secret:'sk_test_fictif',transport:send})(saved,session)).rejects.toThrow(/^stripe_unavailable$/);
});
