import { expect, it, vi } from 'vitest';
import { postPaymentEventsHandler, refundEventTypes, disputeEventTypes, type PostPaymentEvent, type PostPaymentReceipt } from '../../supabase/functions/sitting-post-payment-events/core';
import { postPaymentReceiptReader } from '../../supabase/functions/sitting-post-payment-events/provider';
import { FURRIX_STRIPE_SANDBOX } from '../../supabase/functions/sitter-stripe-onboarding/stripe';

const attempt='10000000-0000-4000-8000-000000000001';
const event:PostPaymentEvent={id:'evt_fixture',type:'refund.created',account:'acct_guard',created:1000,object:'re_fixture',kind:'refund'};
const signed={id:event.id,type:event.type,account:event.account,created:event.created,livemode:false,data:{object:{id:event.object,status:'failed',amount:1}}};
const receipt:PostPaymentReceipt={event:event.id,type:event.type,account:event.account,created:event.created,object:event.object,kind:'refund',status:'succeeded',currency:'eur',amount:1500,intent:'pi_fixture',charge:'ch_fixture',original_amount:4000,attempt_hint:attempt,due_by:null,livemode:false};
const req=(raw='{"data":"fictif"}',signature:string|null='signature',method='POST')=>new Request('https://events.test',{method,headers:signature?{'stripe-signature':signature}:{},...(method==='POST'?{body:raw}:{})});
function setup(){
 const provider={verify:vi.fn<()=>Promise<unknown>>().mockResolvedValue(signed),retrieve:vi.fn<(e:PostPaymentEvent)=>Promise<PostPaymentReceipt|null>>().mockResolvedValue(receipt)};
 const record=vi.fn<(r:PostPaymentReceipt)=>Promise<void>>().mockResolvedValue(undefined);
 return {provider,record,handler:postPaymentEventsHandler(provider,record,true)};
}
it('verrou fermé : aucune vérification, lecture, écriture',async()=>{
 const {provider,record}=setup();expect((await postPaymentEventsHandler(provider,record,false)(req())).status).toBe(503);
 expect(provider.verify).not.toHaveBeenCalled();expect(provider.retrieve).not.toHaveBeenCalled();expect(record).not.toHaveBeenCalled();
});
it('signature requise avant relecture ; statut et montant du corps signé ignorés',async()=>{
 const {handler,provider,record}=setup();expect((await handler(req('',null))).status).toBe(400);
 const raw='{ "data": "é" }';expect((await handler(req(raw))).status).toBe(200);
 expect(provider.verify).toHaveBeenCalledWith(raw,'signature');expect(provider.retrieve).toHaveBeenCalledWith(event);expect(record).toHaveBeenCalledWith(receipt);
 expect(provider.verify.mock.invocationCallOrder[0]).toBeLessThan(provider.retrieve.mock.invocationCallOrder[0]!);
});
it('signature fausse et corps trop gros refusés',async()=>{
 const {handler,provider,record}=setup();provider.verify.mockRejectedValue(Error('secret'));
 expect((await handler(req())).status).toBe(400);expect((await handler(req('x'.repeat(262145)))).status).toBe(413);
 expect(provider.retrieve).not.toHaveBeenCalled();expect(record).not.toHaveBeenCalled();
});
it.each([{...signed,livemode:true},{...signed,type:'checkout.session.completed'}])('mode réel ou événement étranger ignoré sans lecture',async s=>{
 const {handler,provider,record}=setup();provider.verify.mockResolvedValue(s);
 expect((await handler(req())).status).toBe(200);expect(provider.retrieve).not.toHaveBeenCalled();expect(record).not.toHaveBeenCalled();
});
it.each([{...signed,livemode:undefined},{...signed,account:undefined},{...signed,data:{object:{id:'du_other'}}},{...signed,created:NaN}])('événement mal formé refusé',async s=>{
 const {handler,provider}=setup();provider.verify.mockResolvedValue(s);
 expect((await handler(req())).status).toBe(400);expect(provider.retrieve).not.toHaveBeenCalled();
});
it.each([...refundEventTypes,...disputeEventTypes])('événement %s pris en charge',async type=>{
 const {handler,provider}=setup();const kind=type.startsWith('refund.')?'refund':'dispute';const object=kind==='refund'?'re_fixture':'du_fixture';
 provider.verify.mockResolvedValue({...signed,type,data:{object:{id:object}}});
 expect((await handler(req())).status).toBe(200);
 expect(provider.retrieve).toHaveBeenCalledWith({...event,type,kind,object});
});
it.each(['retrieve','record'])('échec %s : réponse réessayable sans détail interne',async part=>{
 const {handler,provider,record}=setup();if(part==='retrieve')provider.retrieve.mockRejectedValue(Error('secret'));else record.mockRejectedValue(Error('secret'));
 const res=await handler(req());expect(res.status).toBe(503);expect(await res.json()).toEqual({received:false});
});
const pi={id:'pi_fixture',object:'payment_intent',livemode:false,currency:'eur',status:'succeeded',amount:4000,amount_received:4000,latest_charge:'ch_fixture',metadata:{furrix_attempt:attempt,email:'private@example.test'}};
const charge={id:'ch_fixture',object:'charge',livemode:false,currency:'eur',status:'succeeded',paid:true,captured:true,amount:4000,amount_captured:4000,payment_intent:pi,billing_details:{email:'private@example.test'}};
const refund={id:'re_fixture',object:'refund',status:'succeeded',currency:'eur',amount:1500,payment_intent:'pi_fixture',charge,description:'secret customer text'};
const dispute={id:'du_fixture',object:'dispute',livemode:false,status:'needs_response',currency:'eur',amount:4000,payment_intent:null,charge,evidence_details:{due_by:2000},evidence:{customer_name:'secret customer'}};
function reader(response:object=refund,platform=FURRIX_STRIPE_SANDBOX){
 const send=vi.fn<typeof fetch>().mockImplementation(async url=>Response.json(String(url).endsWith('/account')?{id:platform}:response));
 return {send,read:postPaymentReceiptReader('sk_test_fixture',send)};
}
it('relecture GET sandbox sur compte connecté : projection sans données personnelles',async()=>{
 const {send,read}=reader();expect(await read(event)).toEqual(receipt);
 expect(send.mock.calls[0]?.[1]).toMatchObject({method:'GET',headers:{Authorization:'Bearer sk_test_fixture'}});
 expect(send.mock.calls[0]?.[1]?.headers).not.toHaveProperty('Stripe-Account');
 expect(send.mock.calls[1]?.[0]).toBe('https://api.stripe.com/v1/refunds/re_fixture?expand%5B0%5D=charge.payment_intent');
 expect(send.mock.calls[1]?.[1]).toMatchObject({method:'GET',headers:{'Stripe-Account':'acct_guard','Stripe-Version':'2026-11-18.endive'}});
});
it('litige : statut et échéance relus, aucune transmission de preuve personnelle',async()=>{
 const {read}=reader(dispute);
 const d=await read({...event,type:'charge.dispute.created',object:'du_fixture',kind:'dispute'});
 expect(d).toEqual({...receipt,type:'charge.dispute.created',object:'du_fixture',kind:'dispute',status:'needs_response',amount:4000,due_by:2000});
});
it('refus avant lecture du paiement : clé live, compte plateforme ou autre sandbox',async()=>{
 const {read,send}=reader(refund,'acct_wrong');await expect(read(event)).rejects.toThrow('wrong_platform');expect(send).toHaveBeenCalledTimes(1);send.mockClear();
 await expect(postPaymentReceiptReader('sk_live_fixture',send)(event)).rejects.toThrow('test_key_required');
 await expect(read({...event,account:FURRIX_STRIPE_SANDBOX})).rejects.toThrow('invalid_event');
 expect(send).not.toHaveBeenCalled();
});
it.each([{id:'re_other'},{livemode:true},{payment_intent:'pi_other'},{amount:4001},{currency:'usd'},{status:'invented'},{charge:{...charge,livemode:true}},{charge:{...charge,amount_captured:1}},{charge:{...charge,payment_intent:{...pi,latest_charge:'ch_other'}}}])('refuse la preuve incohérente : %j',async patch=>{
 await expect(reader({...refund,...patch}).read(event)).rejects.toThrow('invalid_post_payment_object');
});
it('statut nul jamais assimilé à un remboursement réussi ; métadonnée absente non inventée',async()=>{
 const got=await reader({...refund,status:null,charge:{...charge,payment_intent:{...pi,metadata:{}}}}).read(event);
 expect(got).toMatchObject({status:'unknown',attempt_hint:null});
});

it('un remboursement étranger sans PaymentIntent ou hors EUR qui ne porte aucune référence Furrix est ignoré',async()=>{
 expect(await reader({...refund,charge:null,payment_intent:null}).read(event)).toBeNull();
 expect(await reader({...refund,currency:'usd',charge:{...charge,currency:'usd',payment_intent:{...pi,currency:'usd',metadata:{}}}}).read(event)).toBeNull();
 const {handler,provider,record}=setup();provider.retrieve.mockResolvedValue(null);
 expect((await handler(req())).status).toBe(200);expect(record).not.toHaveBeenCalled();
});
