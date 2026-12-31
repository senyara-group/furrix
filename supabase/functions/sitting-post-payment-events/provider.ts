import { paymentStripeCall, type PaymentStripeReporter } from "../_shared/sitting-stripe-diagnostics.ts";
import { FURRIX_STRIPE_SANDBOX } from "../sitter-stripe-onboarding/stripe.ts";
import { disputeStates, refundStates, type PostPaymentEvent, type PostPaymentReceipt } from "./core.ts";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const object=(v:unknown):Record<string,unknown>|null=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:null;
const positive=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>0&&v<=99999999;
const stripeId=(v:unknown,prefix:string):v is string=>typeof v==="string"&&new RegExp("^"+prefix+"[A-Za-z0-9]{1,120}$").test(v);

/** GET exclusivement, sur le compte Connect de l'événement. Aucun remboursement ni réponse au litige. */
export function postPaymentReceiptReader(key:string,send:typeof fetch=fetch,report?:PaymentStripeReporter){
  const read=async(path:string,account?:string)=>paymentStripeCall(send,report)(account?"read_post_payment":"platform","https://api.stripe.com/v1/"+path,{
    method:"GET",headers:{Authorization:"Bearer "+key,"Stripe-Version":"2026-11-18.endive",...(account?{"Stripe-Account":account}:{})},signal:AbortSignal.timeout(15000),
  });
  return async(e:PostPaymentEvent):Promise<PostPaymentReceipt | null>=>{
    if(!/^sk_test_[A-Za-z0-9]+$/.test(key))throw Error("test_key_required");
    if(!stripeId(e.account,"acct_")||e.account===FURRIX_STRIPE_SANDBOX||
       !stripeId(e.object,e.kind==="refund"?"re_":"du_"))throw Error("invalid_event");
    if((await read("account")).id!==FURRIX_STRIPE_SANDBOX)throw Error("wrong_platform");
    const o=await read((e.kind==="refund"?"refunds/":"disputes/")+encodeURIComponent(e.object)+"?expand%5B0%5D=charge.payment_intent",e.account);
    if(o.id!==e.object||o.object!==e.kind||(e.kind==="dispute"?o.livemode!==false:o.livemode===true))throw Error("invalid_post_payment_object");
    const c=object(o.charge),pi=object(c?.payment_intent);
    // Ces remboursements ne peuvent appartenir à notre Checkout carte/EUR.
    // Ne jamais ignorer une référence Furrix à cause d'une incohérence de devise.
    if(o.charge===null&&o.payment_intent===null)return null;
    if(c?.object==="charge"&&c.livemode===false&&c.payment_intent===null&&o.payment_intent===null)return null;
    if(c?.object==="charge"&&c.livemode===false&&pi?.object==="payment_intent"&&pi.livemode===false&&
      typeof c.currency==="string"&&c.currency!=="eur"&&pi.currency===c.currency&&o.currency===c.currency&&
      !object(pi.metadata)?.furrix_attempt)return null;
    const status=e.kind==="refund"&&o.status===null?"unknown":o.status;
    const statuses:readonly string[]=e.kind==="refund"?refundStates:disputeStates;
    if(typeof status!=="string"||!statuses.includes(status)||o.currency!=="eur"||!positive(o.amount)||
       c?.object!=="charge"||!stripeId(c.id,"ch_")||c.livemode!==false||c.currency!=="eur"||
       c.status!=="succeeded"||c.paid!==true||c.captured!==true||!positive(c.amount)||c.amount_captured!==c.amount||
       pi?.object!=="payment_intent"||!stripeId(pi.id,"pi_")||pi.livemode!==false||pi.currency!=="eur"||
       pi.status!=="succeeded"||pi.amount!==c.amount||pi.amount_received!==c.amount||pi.latest_charge!==c.id||
       (o.payment_intent!==null&&o.payment_intent!==pi.id)||
       (e.kind==="refund"&&o.amount>c.amount))throw Error("invalid_post_payment_object");
    const hint=object(pi.metadata)?.furrix_attempt;
    const due=object(o.evidence_details)?.due_by;
    if(e.kind==="dispute"&&due!==undefined&&due!==null&&
       (typeof due!=="number"||!Number.isSafeInteger(due)||due<0||due>4102444800))throw Error("invalid_dispute_deadline");
    // Pas de données personnelles, preuve déposée, métadonnées arbitraires ou code de motif brut.
    return {event:e.id,type:e.type,account:e.account,created:e.created,object:e.object,kind:e.kind,status,currency:"eur",
      amount:o.amount,intent:pi.id,charge:c.id,original_amount:c.amount,
      attempt_hint:typeof hint==="string"&&uuid.test(hint)?hint:null,
      due_by:e.kind==="dispute"&&typeof due==="number"&&due>0?due:null,livemode:false};
  };
}
