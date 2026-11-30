import { expect, it, vi } from 'vitest';
import { paymentEventsHandler, type PaymentEventsProvider, type PaymentEvent, type PaymentReceipt } from '../../supabase/functions/sitting-payment-events/core';
import { paymentReceiptReader } from '../../supabase/functions/sitting-payment-events/provider';
import { FURRIX_STRIPE_SANDBOX } from '../../supabase/functions/sitter-stripe-onboarding/stripe';
const attempt='10000000-0000-4000-8000-000000000001';
const event:PaymentEvent={id:'evt_test',type:'checkout.session.completed',account:'acct_guard',session:'cs_test_test',livemode:false,created:1000,paid:true};
const signedEvent={...event,data:{object:{id:event.session,status:'complete',payment_status:'paid'}}};
const receipt:PaymentReceipt={event:event.id,type:event.type,account:event.account,created:1000,attempt,reference:attempt,session:event.session,livemode:false,mode:'payment',currency:'eur',amount:4000,expires:4600,session_status:'complete',payment_status:'paid',paid_event:true,charge_ok:true,intent:'pi_test',intent_status:'succeeded',intent_livemode:false,intent_currency:'eur',intent_amount:4000,received:4000,fee:500,intent_attempt:attempt};
const req=(raw='{"data":"fictif"}',signature:string|null='signature',method='POST')=>new Request('https://events.test',{method,headers:signature?{'stripe-signature':signature}:{},...(method==='POST'?{body:raw}:{})});
function setup(){
 const provider={verify:vi.fn<PaymentEventsProvider['verify']>().mockResolvedValue(signedEvent),retrieve:vi.fn<PaymentEventsProvider['retrieve']>().mockResolvedValue(receipt)};
 const record=vi.fn<(r:PaymentReceipt)=>Promise<void>>().mockResolvedValue(undefined);
 return {provider,record,handler:paymentEventsHandler(provider,record,true)};
}
it('fermé : aucune vérification, relecture Stripe ou écriture',async()=>{
 const {provider,record}=setup();expect((await paymentEventsHandler(provider,record,false)(req())).status).toBe(503);
 expect(provider.verify).not.toHaveBeenCalled();expect(record).not.toHaveBeenCalled();
});
it('méthodes et absence de signature refusées avant tout accès externe',async()=>{
 const {handler,provider}=setup();expect((await handler(req('',null,'GET'))).status).toBe(405);
 expect((await handler(req('',null))).status).toBe(400);expect(provider.verify).not.toHaveBeenCalled();
});
it('signature vérifiée sur le corps intact avant de relire puis enregistrer',async()=>{
 const {handler,provider,record}=setup();const raw='{\n "fictif":"é"\n}';const response=await handler(req(raw));
 expect(response.status).toBe(200);expect(await response.json()).toEqual({received:true});expect(response.headers.get('cache-control')).toBe('no-store');
 expect(provider.verify).toHaveBeenCalledWith(raw,'signature');expect(provider.retrieve).toHaveBeenCalledWith(event);expect(record).toHaveBeenCalledWith(receipt);
 expect(provider.verify.mock.invocationCallOrder[0]).toBeLessThan(provider.retrieve.mock.invocationCallOrder[0]!);
});
it('signature fausse : aucune lecture Stripe ni écriture',async()=>{
 const {handler,provider,record}=setup();provider.verify.mockRejectedValue(Error('raw secret'));expect((await handler(req())).status).toBe(400);
 expect(provider.retrieve).not.toHaveBeenCalled();expect(record).not.toHaveBeenCalled();
});
it('corps excessif : arrêté avant signature et JSON',async()=>{
 const {handler,provider}=setup();expect((await handler(req('x'.repeat(262145)))).status).toBe(413);expect(provider.verify).not.toHaveBeenCalled();
});
it.each([{...signedEvent,livemode:true},{...signedEvent,type:'customer.created'}])('mode réel ou événement étranger : acquitté sans traitement',async e=>{
 const {handler,provider,record}=setup();provider.verify.mockResolvedValue(e);expect((await handler(req())).status).toBe(200);
 expect(provider.retrieve).not.toHaveBeenCalled();expect(record).not.toHaveBeenCalled();
});
it.each([{...signedEvent,account:undefined},{...signedEvent,created:'bad'},{...signedEvent,data:{object:{id:'cs_live_fake'}}}])('événement Connect incomplet refusé',async e=>{
 const {handler,provider}=setup();provider.verify.mockResolvedValue(e);expect((await handler(req())).status).toBe(400);expect(provider.retrieve).not.toHaveBeenCalled();
});
it('un ancien événement non payé ne devient pas une preuve datée de paiement',async()=>{
 const {handler,provider}=setup();provider.verify.mockResolvedValue({...signedEvent,data:{object:{id:event.session,status:'complete',payment_status:'unpaid'}}});
 await handler(req());expect(provider.retrieve).toHaveBeenCalledWith({...event,paid:false});
});
it('un paiement hors Furrix est ignoré sans remplir le registre',async()=>{
 const {handler,provider,record}=setup();provider.retrieve.mockResolvedValue(null);expect((await handler(req())).status).toBe(200);expect(record).not.toHaveBeenCalled();
});
it.each(['retrieve','record'])('échec %s : réponse réessayable sans détail interne',async fail=>{
 const {handler,provider,record}=setup();if(fail==='retrieve')provider.retrieve.mockRejectedValue(Error('URL secret'));else record.mockRejectedValue(Error('database raw'));
 const response=await handler(req());expect(response.status).toBe(503);expect(await response.json()).toEqual({received:false});
});
const charge={object:'charge',payment_intent:'pi_test',status:'succeeded',paid:true,captured:true,livemode:false,refunded:false,amount_refunded:0,disputed:false,currency:'eur',amount:4000,amount_captured:4000};
const apiSession=(patch:object={})=>({id:event.session,livemode:false,mode:'payment',metadata:{furrix_attempt:attempt},client_reference_id:attempt,
 amount_total:4000,expires_at:4600,currency:'eur',status:'complete',payment_status:'paid',url:'https://checkout.stripe.com/private',customer_details:{email:'fictif@example.test'},
 payment_intent:{id:'pi_test',livemode:false,status:'succeeded',currency:'eur',amount:4000,amount_received:4000,application_fee_amount:500,metadata:{furrix_attempt:attempt},latest_charge:charge},...patch});
function reader(patch:object={},platform=FURRIX_STRIPE_SANDBOX){
 const send=vi.fn<typeof fetch>().mockImplementation(async url=>Response.json(String(url).endsWith('/v1/account')?{id:platform}:apiSession(patch)));
 return {send,read:paymentReceiptReader('sk_test_fictif',send)};
}
it('relit avec le bon compte et la bonne version, puis ne garde que les champs utiles',async()=>{
 const {send,read}=reader();expect(await read(event)).toEqual(receipt);
 expect(send.mock.calls[0]?.[1]?.headers).not.toHaveProperty('Stripe-Account');
 expect(send.mock.calls[1]?.[1]?.headers).toMatchObject({'Stripe-Account':event.account,'Stripe-Version':'2026-11-18.endive'});
 expect(send.mock.calls[1]?.[0]).toBe('https://api.stripe.com/v1/checkout/sessions/cs_test_test?expand%5B0%5D=payment_intent.latest_charge');
});
it('refuse une autre plateforme et une clé live sans lire une session',async()=>{
 const {send,read}=reader({},'acct_wrong');await expect(read(event)).rejects.toThrow('wrong_platform');expect(send).toHaveBeenCalledTimes(1);
 send.mockClear();await expect(paymentReceiptReader('sk_live_fictif',send)(event)).rejects.toThrow('test_key_required');expect(send).not.toHaveBeenCalled();
});
it.each([{livemode:true},{id:'cs_test_other'},{payment_intent:'pi_non_expanded'},{metadata:{furrix_attempt:'bad'}},{amount_total:null}])('refuse une relecture Stripe incohérente : %j',async patch=>{
 await expect(reader(patch).read(event)).rejects.toThrow('invalid_session');
});
it('une session sans métadonnée Furrix est ignorée',async()=>{
 expect(await reader({metadata:{}}).read(event)).toBeNull();
});
it.each([{refunded:true},{amount_refunded:1},{disputed:true},{captured:false},{payment_intent:'pi_other'},null])('une charge remboursée, contestée, non capturée ou absente interdit la confirmation : %j',async bad=>{
 const original=apiSession();const result=await reader({payment_intent:{...original.payment_intent,latest_charge:bad===null?null:{...charge,...bad}}}).read(event);
 expect(result?.charge_ok).toBe(false);
});
it('une session expirée sans PaymentIntent peut être transmise sans inventer de paiement',async()=>{
 const result=await reader({payment_intent:null,status:'expired',payment_status:'unpaid'}).read({...event,paid:false});
 expect(result).toMatchObject({session_status:'expired',intent:null,intent_amount:null,paid_event:false});
});
