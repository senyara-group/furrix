import { type VerifiedIdentity, verifiedIdentity } from "../_shared/verified-session.ts";
import type { RefundWorkflowState } from "../_shared/sitting-refund-workflow.ts";

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid=(v:unknown):v is string=>typeof v==="string"&&uuid.test(v);
const object=(v:unknown):Record<string,unknown>|null=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:null;
const states=["submitted","rejected","approved_for_sandbox","executing","stripe_observed","review_required"] as const;
const stripeStates=["pending","requires_action","succeeded","failed","canceled","unknown"] as const;
const amount=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0&&v<=99999999;
const date=(v:unknown):v is string=>typeof v==="string"&&v.length<=40&&Number.isFinite(Date.parse(v))&&/^\d{4}-\d{2}-\d{2}T/.test(v);
const role=(v:unknown):v is "owner"|"sitter"=>v==="owner"||v==="sitter";
const band=(v:unknown):v is "over_7_days"|"7_days_to_48h"|"under_48h"=>v==="over_7_days"||v==="7_days_to_48h"||v==="under_48h";
const state=(v:unknown):v is typeof states[number]=>typeof v==="string"&&(states as readonly string[]).includes(v);
const stripeState=(v:unknown)=>v===null||(typeof v==="string"&&(stripeStates as readonly string[]).includes(v));
const version=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9_.-]{1,80}$/.test(v);
export type ReviewState=typeof states[number];
export type RequestInput=
 |{action:"read";sitting_id:string}
 |{action:"quote";sitting_id:string;request_id:string}
 |{action:"submit";request_id:string}
 |{action:"execute";request_id:string}
 |{action:"decide";request_id:string;decision:"approve"|"reject"}
 |{action:"operator_list";after_at?:string;after_request?:string};
export type SandboxStore={
 verify(token:string):Promise<string|null>;
 read(sitting:string,actor:VerifiedIdentity):Promise<unknown>;
 quote(sitting:string,request:string,actor:VerifiedIdentity):Promise<unknown>;
 submit(request:string,actor:VerifiedIdentity):Promise<unknown>;
 list(actor:VerifiedIdentity,after?:{at:string;request:string}):Promise<unknown>;
 decide(request:string,decision:"approve"|"reject",actor:VerifiedIdentity):Promise<unknown>;
 execute(request:string,actor:VerifiedIdentity):Promise<RefundWorkflowState>;
};
export class SandboxError extends Error{
 readonly code:"forbidden"|"busy"|"request_unavailable"|"unavailable";
 constructor(code:SandboxError["code"]){super(code);this.code=code;}
}
const headers={"Cache-Control":"no-store","Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST,OPTIONS"};
const reply=(http:number,status:string,extra:Record<string,unknown>={})=>Response.json({status,...extra},{status:http,headers});
async function input(req:Request):Promise<RequestInput|null>{
 const reader=req.body?.getReader();if(!reader)return null;
 const decoder=new TextDecoder("utf-8",{fatal:true});let raw="",bytes=0;
 try{
  while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>1024){await reader.cancel();return null;}raw+=decoder.decode(value,{stream:true});}
  const b=object(JSON.parse(raw+decoder.decode()));if(!b)return null;
  const n=Object.keys(b).length;
  if(b.action==="read"&&n===2&&isUuid(b.sitting_id))return {action:b.action,sitting_id:b.sitting_id};
  if(b.action==="quote"&&n===3&&isUuid(b.sitting_id)&&isUuid(b.request_id))return {action:b.action,sitting_id:b.sitting_id,request_id:b.request_id};
  if((b.action==="submit"||b.action==="execute")&&n===2&&isUuid(b.request_id))return {action:b.action,request_id:b.request_id};
  if(b.action==="decide"&&n===3&&isUuid(b.request_id)&&(b.decision==="approve"||b.decision==="reject"))return {action:b.action,request_id:b.request_id,decision:b.decision};
  if(b.action==="operator_list"&&n===1)return {action:b.action};
  if(b.action==="operator_list"&&n===3&&date(b.after_at)&&isUuid(b.after_request))return {action:b.action,after_at:b.after_at,after_request:b.after_request};
  return null;
 }catch{return null;}finally{reader.releaseLock();}
}
// Projections explicites : ne jamais retourner le JSON brut des RPC (secret,
// bail, identifiant Stripe, utilisateur ou champs futurs).
function quoteProjection(value:unknown,request:string){
 const q=object(value);if(!q||q.request_id!==request||q.state!=="simulation_only"||!version(q.policy_version)||!role(q.actor_role)||q.phase!=="before"||
  !band(q.timing_band)||q.currency!=="eur"||!amount(q.original_amount_cents)||q.original_amount_cents<=0||!amount(q.proposed_refund_cents)||
  q.proposed_refund_cents>q.original_amount_cents||typeof q.refund_application_fee!=="boolean"||!date(q.created_at))throw Error("invalid_quote");
 return {request_id:q.request_id,state:q.state,policy_version:q.policy_version,actor_role:q.actor_role,timing_band:q.timing_band,currency:q.currency,
 original_amount_cents:q.original_amount_cents,proposed_refund_cents:q.proposed_refund_cents,refund_application_fee:q.refund_application_fee,created_at:q.created_at};
}
function reviewProjection(value:unknown){
 const r=object(value);if(!r||!isUuid(r.request_id)||!state(r.state)||!role(r.actor_role)||!amount(r.original_amount_cents)||r.original_amount_cents<=0||
  !amount(r.proposed_refund_cents)||r.proposed_refund_cents>r.original_amount_cents||!date(r.submitted_at)||!stripeState(r.stripe_status))throw Error("invalid_review");
 return {request_id:r.request_id,state:r.state,actor_role:r.actor_role,original_amount_cents:r.original_amount_cents,proposed_refund_cents:r.proposed_refund_cents,submitted_at:r.submitted_at,stripe_status:r.stripe_status};
}
function readProjection(value:unknown){
 const d=object(value);if(!d||typeof d.can_quote!=="boolean")throw Error("invalid_read");
 return {can_quote:d.can_quote,review:d.review===null?null:reviewProjection(d.review)};
}
function listProjection(value:unknown){
 if(!Array.isArray(value)||value.length>50)throw Error("invalid_list");
 return value.map(v=>{
  const r=object(v);if(!r||!isUuid(r.attempt_id)||!band(r.timing_band)||!version(r.policy_version)||
   typeof r.refund_application_fee!=="boolean"||typeof r.can_approve!=="boolean"||typeof r.can_reject!=="boolean"||typeof r.can_execute!=="boolean")throw Error("invalid_item");
  return {...reviewProjection(r),attempt_id:r.attempt_id,timing_band:r.timing_band,policy_version:r.policy_version,refund_application_fee:r.refund_application_fee,
   can_approve:r.can_approve,can_reject:r.can_reject,can_execute:r.can_execute};
 });
}
export function cancellationSandboxHandler(store:SandboxStore,enabled:boolean,executionEnabled:boolean){
 return async(req:Request):Promise<Response>=>{
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
  if(req.method!=="POST")return reply(405,"method");
  if(!enabled)return reply(503,"unavailable");
  try{
   const token=req.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];if(!token)return reply(401,"unauthorized");
   const user=await store.verify(token),actor=user?verifiedIdentity(token,user):null;
   if(!actor)return reply(401,"unauthorized");
   const b=await input(req);if(!b)return reply(400,"invalid");
   if(b.action==="read")return reply(200,"ok",{data:readProjection(await store.read(b.sitting_id,actor))});
   if(b.action==="quote")return reply(200,"ok",{data:quoteProjection(await store.quote(b.sitting_id,b.request_id,actor),b.request_id)});
   if(b.action==="submit"||b.action==="decide"){
    const result=b.action==="submit"?await store.submit(b.request_id,actor):await store.decide(b.request_id,b.decision,actor);
    if(!state(result))throw Error("invalid_state");
    return reply(200,"ok",{state:result});
   }
   if(b.action==="operator_list")return reply(200,"ok",{data:listProjection(await store.list(actor,b.after_at&&b.after_request?{at:b.after_at,request:b.after_request}:undefined)),execution_enabled:executionEnabled});
   if(!executionEnabled)return reply(503,"unavailable");
   const result=await store.execute(b.request_id,actor);
   if(!["unavailable","review_required","zero_refund_no_command","stripe_observed","retry_required","stale"].includes(result))throw Error("invalid_state");
   return reply(result==="unavailable"?503:200,result);
  }catch(e){
   if(e instanceof SandboxError)return reply(e.code==="forbidden"?403:e.code==="unavailable"?503:409,e.code);
   return reply(503,"unavailable");
  }
 };
}
