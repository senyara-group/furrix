export const refundEventTypes = ["refund.created", "refund.updated", "refund.failed"] as const;
export const disputeEventTypes = ["charge.dispute.created", "charge.dispute.updated", "charge.dispute.closed", "charge.dispute.funds_withdrawn", "charge.dispute.funds_reinstated"] as const;
export type PostEventType = typeof refundEventTypes[number] | typeof disputeEventTypes[number];
export const refundStates = ["pending", "requires_action", "succeeded", "failed", "canceled", "unknown"] as const;
export const disputeStates = ["warning_needs_response", "warning_under_review", "warning_closed", "needs_response", "under_review", "appeal_needs_response", "appeal_under_review", "won", "lost", "prevented"] as const;
export type PostPaymentEvent = { id: string; type: PostEventType; account: string; created: number; object: string; kind: "refund" | "dispute" };
export type PostPaymentReceipt = {
  event: string; type: PostEventType; account: string; created: number; object: string;
  kind: "refund" | "dispute"; status: string; currency: "eur"; amount: number;
  intent: string; charge: string; original_amount: number; attempt_hint: string | null;
  due_by: number | null; livemode: false;
};
export type PostPaymentProvider = {
  verify(raw: string, signature: string): Promise<unknown>;
  retrieve(event: PostPaymentEvent): Promise<PostPaymentReceipt | null>;
};
const reply = (status: number) => Response.json({received:status===200},{status,headers:{"Cache-Control":"no-store"}});
const id = (v: unknown,prefix: string): v is string => typeof v==="string" && new RegExp("^"+prefix+"[A-Za-z0-9]{1,120}$").test(v);

/** Destination Connect indépendante de Checkout, fermée par défaut. */
export function postPaymentEventsHandler(provider: PostPaymentProvider, record: (r: PostPaymentReceipt)=>Promise<void>, enabled: boolean) {
  return async (req:Request):Promise<Response>=>{
    if(req.method!=="POST")return reply(405);
    if(!enabled)return reply(503);
    const signature=req.headers.get("stripe-signature");
    if(!signature||signature.length>4096)return reply(400);
    const reader=req.body?.getReader();
    if(!reader)return reply(400);
    let raw="",bytes=0;
    const decoder=new TextDecoder("utf-8",{fatal:true});
    try{
      while(true){
        const {done,value}=await reader.read();
        if(done)break;
        bytes+=value.byteLength;
        if(bytes>262144){await reader.cancel();return reply(413);}
        raw+=decoder.decode(value,{stream:true});
      }
      raw+=decoder.decode();
    }catch{return reply(400);}
    finally{reader.releaseLock();}
    let event:unknown;
    try{event=await provider.verify(raw,signature);}catch{return reply(400);}
    const e=event as {id?:unknown;type?:unknown;account?:unknown;created?:unknown;livemode?:unknown;data?:{object?:{id?:unknown}}}|null;
    if(!e||typeof e.type!=="string")return reply(400);
    const kind=(refundEventTypes as readonly string[]).includes(e.type)?"refund":(disputeEventTypes as readonly string[]).includes(e.type)?"dispute":null;
    if(!kind||e.livemode===true)return reply(200);
    if(e.livemode!==false||!id(e.id,"evt_")||!id(e.account,"acct_")||
       typeof e.created!=="number"||!Number.isSafeInteger(e.created)||e.created<=0||
       !id(e.data?.object?.id,kind==="refund"?"re_":"du_"))return reply(400);
    try{
      // Le corps signé ne fournit que la référence : l'état est relu à la source.
      const receipt=await provider.retrieve({id:e.id,type:e.type as PostEventType,account:e.account,created:e.created,object:e.data.object.id,kind});
      if(receipt)await record(receipt);
      return reply(200);
    }catch{return reply(503);}
  };
}
