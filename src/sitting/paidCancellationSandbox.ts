import type { FurrixClient } from '../services/supabaseClient';

export type PaidReviewState='submitted'|'rejected'|'approved_for_sandbox'|'executing'|'stripe_observed'|'review_required';
const states:readonly string[]=['submitted','rejected','approved_for_sandbox','executing','stripe_observed','review_required'];
export type PaidReview={request_id:string;state:PaidReviewState;actor_role:'owner'|'sitter';original_amount_cents:number;proposed_refund_cents:number;submitted_at:string;stripe_status:string|null};
export type PaidQuote={request_id:string;state:'simulation_only';policy_version:string;actor_role:'owner'|'sitter';timing_band:string;currency:'eur';original_amount_cents:number;proposed_refund_cents:number;refund_application_fee:boolean;created_at:string};
export type PaidRead={can_quote:boolean;review:PaidReview|null};
export type PaidOperatorRow=PaidReview&{attempt_id:string;timing_band:string;policy_version:string;refund_application_fee:boolean;can_approve:boolean;can_reject:boolean;can_execute:boolean};
export type PaidOperatorPage={rows:PaidOperatorRow[];executionEnabled:boolean};
export type PaidProblem='forbidden'|'unauthorized'|'busy'|'request_unavailable'|'network'|'unavailable'|'invalid';
const problems:readonly string[]=['forbidden','unauthorized','busy','request_unavailable','network','unavailable','invalid'];
export class PaidSandboxError extends Error{constructor(public readonly problem:PaidProblem){super(problem);this.name='PaidSandboxError';}}
export const paidCancellationSandboxEnabled=(flag:string|undefined,project:string|undefined)=>flag==='true'&&project==='https://jemikzqgbpaivlujnfgl.supabase.co';
export const paidSandboxUiEnabled=()=>paidCancellationSandboxEnabled(import.meta.env.VITE_SITTING_TEST_PAID_CANCELLATION,import.meta.env.VITE_SUPABASE_URL);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const obj=(v:unknown):Record<string,unknown>|null=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null;
const cents=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=99999999;
const role=(v:unknown)=>v==='owner'||v==='sitter';
const stamp=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const band=(v:unknown)=>v==='over_7_days'||v==='7_days_to_48h'||v==='under_48h';
const stripeStates=['pending','requires_action','succeeded','failed','canceled','unknown'];
const fail=():never=>{throw new PaidSandboxError('unavailable');};
async function call(client:FurrixClient,body:Record<string,unknown>){
 let reply:{data:unknown;error:unknown};
 try{reply=await client.functions.invoke('sitting-paid-cancellation-sandbox',{body});}catch{throw new PaidSandboxError('network');}
 if(reply.error){
  const e=reply.error as {name?:string;context?:Response};
  if(e.name==='FunctionsFetchError')throw new PaidSandboxError('network');
  let status:unknown;try{status=(await e.context?.json())?.status;}catch{/* réponse de passerelle */}
  if(typeof status==='string'&&problems.includes(status))throw new PaidSandboxError(status as PaidProblem);
  if(e.context?.status===401)throw new PaidSandboxError('unauthorized');
  if(e.context?.status===403)throw new PaidSandboxError('forbidden');
  return fail();
 }
 const d=obj(reply.data);if(!d||typeof d.status!=='string')return fail();return d;
}
function review(v:unknown):PaidReview{
 const r=obj(v);if(!r||!id(r.request_id)||typeof r.state!=='string'||!states.includes(r.state)||!role(r.actor_role)||
  !cents(r.original_amount_cents)||r.original_amount_cents<=0||!cents(r.proposed_refund_cents)||r.proposed_refund_cents>r.original_amount_cents||
  !stamp(r.submitted_at)||!(r.stripe_status===null||typeof r.stripe_status==='string'&&stripeStates.includes(r.stripe_status)))return fail();
 return r as unknown as PaidReview;
}
export async function readPaidReview(client:FurrixClient,sitting:string):Promise<PaidRead>{
 const r=await call(client,{action:'read',sitting_id:sitting}),d=obj(r.data);
 if(r.status!=='ok'||!d||typeof d.can_quote!=='boolean')return fail();
 return {can_quote:d.can_quote,review:d.review===null?null:review(d.review)};
}
export async function quotePaidReview(client:FurrixClient,sitting:string,request:string):Promise<PaidQuote>{
 const r=await call(client,{action:'quote',sitting_id:sitting,request_id:request}),q=obj(r.data);
 if(r.status!=='ok'||!q||q.request_id!==request||q.state!=='simulation_only'||typeof q.policy_version!=='string'||!role(q.actor_role)||!band(q.timing_band)||q.currency!=='eur'||
 !cents(q.original_amount_cents)||q.original_amount_cents<=0||!cents(q.proposed_refund_cents)||q.proposed_refund_cents>q.original_amount_cents||typeof q.refund_application_fee!=='boolean'||!stamp(q.created_at))return fail();
 return q as unknown as PaidQuote;
}
export async function submitPaidReview(client:FurrixClient,request:string):Promise<PaidReviewState>{
 const r=await call(client,{action:'submit',request_id:request});
 if(r.status!=='ok'||typeof r.state!=='string'||!states.includes(r.state))return fail();return r.state as PaidReviewState;
}
export async function listPaidReviews(client:FurrixClient,after?:PaidOperatorRow):Promise<PaidOperatorPage>{
 const r=await call(client,{action:'operator_list',...(after?{after_at:after.submitted_at,after_request:after.request_id}:{})});
 if(r.status!=='ok'||typeof r.execution_enabled!=='boolean'||!Array.isArray(r.data)||r.data.length>50)return fail();
 const rows=r.data.map(v=>{
  const a=obj(v);if(!a||!id(a.attempt_id)||!band(a.timing_band)||typeof a.policy_version!=='string'||typeof a.refund_application_fee!=='boolean'||
    typeof a.can_approve!=='boolean'||typeof a.can_reject!=='boolean'||typeof a.can_execute!=='boolean')return fail();
  return {...a,...review(a)} as unknown as PaidOperatorRow;
 });
 return {rows,executionEnabled:r.execution_enabled};
}
export async function actPaidReview(client:FurrixClient,request:string,action:'approve'|'reject'|'execute'):Promise<string>{
 const r=await call(client,action==='execute'?{action,request_id:request}:{action:'decide',request_id:request,decision:action});
 if(action==='execute'){
  if(!['stripe_observed','review_required','retry_required','stale','zero_refund_no_command'].includes(r.status as string))return fail();
  return r.status as string;
 }
 if(r.status!=='ok'||typeof r.state!=='string'||!states.includes(r.state))return fail();
 return r.state;
}
export const paidStateLabel:Record<PaidReviewState,string>={submitted:'Demande à examiner',rejected:'Demande refusée',approved_for_sandbox:'Validée pour test',executing:'Traitement de test en cours',stripe_observed:'Observation Stripe enregistrée',review_required:'Vérification manuelle nécessaire'};
export const stripeRefundLabel:Record<string,string>={pending:'En attente',requires_action:'Action requise',succeeded:'Réussi en test',failed:'Échec',canceled:'Annulé',unknown:'Inconnu'};
export const paidProblemLabel=(e:unknown)=>e instanceof PaidSandboxError&&e.problem==='forbidden'?'Accès refusé pour ce compte.':e instanceof PaidSandboxError&&e.problem==='unauthorized'?'Reconnecte-toi puis actualise le suivi.':e instanceof PaidSandboxError&&e.problem==='busy'?'Un traitement est déjà en cours. Actualise le suivi.':e instanceof PaidSandboxError&&e.problem==='request_unavailable'?'Cette demande ou ce devis n’est plus disponible. Actualise le suivi.':'La réponse du serveur de test n’a pas pu être confirmée. Actualise le suivi.';
