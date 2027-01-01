import { cancellationSandboxHandler } from "./core.ts";
import { sandboxRefundWorkflow } from "../_shared/sitting-refund-workflow.ts";
import type { VerifiedIdentity } from "../_shared/verified-session.ts";
import type { cancellationSandboxReadiness } from "./readiness.ts";

/** Même câblage RPC pour l'Edge Function et la recette locale, transports injectés. */
export function wiredCancellationSandbox({project,key,settings,rpc,verify,send}:{
 project:string;key:string;settings:ReturnType<typeof cancellationSandboxReadiness>;
 rpc:(name:string,args:Record<string,unknown>)=>Promise<unknown>;
 verify:(token:string)=>Promise<string|null>;
 send:typeof fetch;
}){
const participant=(actor:VerifiedIdentity)=>({p_actor:actor.id,p_session:actor.session,p_policy:settings.policy});
const operator=(actor:VerifiedIdentity)=>({p_operator:actor.id,p_session:actor.session,p_policy:settings.policy});
return cancellationSandboxHandler({
 verify,
 read:(sitting,actor)=>rpc("read_sitting_paid_cancellation_sandbox",{p_sitting:sitting,...participant(actor)}),
 quote:(sitting,request,actor)=>rpc("preview_sitting_paid_cancellation_sandbox",{p_sitting:sitting,p_request:request,...participant(actor)}),
 submit:(request,actor)=>rpc("submit_sitting_paid_cancellation_review",{p_request:request,...participant(actor)}),
 list:(actor,after)=>rpc("list_sitting_paid_cancellation_operator_sandbox",{...operator(actor),p_limit:50,
  ...(after?{p_after_at:after.at,p_after_request:after.request}:{})}),
 decide:(request,decision,actor)=>rpc("decide_sitting_paid_cancellation_review",{p_request:request,p_decision:decision,...operator(actor)}),
 execute:(request,actor)=>sandboxRefundWorkflow({enabled:settings.executionEnabled,project,secret:key,send},{
  claim:id=>rpc("claim_sitting_paid_refund_sandbox",{p_request:id,...operator(actor)}),
  revalidate:async(id,claim)=>await rpc("revalidate_sitting_paid_refund_sandbox",{p_request:id,p_claim:claim,...operator(actor)})===true,
  finish:(id,claim,outcome)=>rpc("finish_sitting_paid_refund_sandbox",{p_request:id,p_claim:claim,p_operator:actor.id,p_session:actor.session,
   p_outcome:outcome.outcome,p_receipt:outcome.outcome==="observed"?outcome.receipt:null}),
 })(request),
},settings.enabled,settings.executionEnabled);
}
