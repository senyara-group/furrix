// deno-lint-ignore no-import-prefix
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { cancellationSandboxReadiness } from "./readiness.ts";
import { cancellationSandboxHandler, SandboxError } from "./core.ts";
import { sandboxRefundWorkflow } from "../_shared/sitting-refund-workflow.ts";
import type { VerifiedIdentity } from "../_shared/verified-session.ts";

const project=Deno.env.get("SUPABASE_URL")??"", key=Deno.env.get("STRIPE_FURRIX_TEST_SECRET_KEY")??"";
const settings=cancellationSandboxReadiness({
 requested:Deno.env.get("FURRIX_STRIPE_PAID_CANCELLATION_SANDBOX_ENABLED"),
 project,key,recipe:Deno.env.get("FURRIX_STRIPE_PAYMENT_RECIPE_ENABLED"),
 policy:Deno.env.get("FURRIX_STRIPE_PAID_CANCELLATION_POLICY"),
 execution:Deno.env.get("FURRIX_STRIPE_PAID_REFUND_EXECUTION_ENABLED"),
 postEvents:Deno.env.get("FURRIX_STRIPE_POST_PAYMENT_EVENTS_ENABLED"),
 postSecret:Deno.env.get("STRIPE_FURRIX_POST_PAYMENT_EVENTS_SECRET")??"",
});
const admin=createClient(project,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"",{auth:{persistSession:false,autoRefreshToken:false}});
async function rpc(name:string,args:Record<string,unknown>){
 const {data,error}=await admin.rpc(name,args);
 if(error)throw new SandboxError(error.code==="42501"?"forbidden":error.code==="55P03"?"busy":
  error.code==="22023"||error.code==="55000"?"request_unavailable":"unavailable");
 return data;
}
const participant=(actor:VerifiedIdentity)=>({p_actor:actor.id,p_session:actor.session,p_policy:settings.policy});
const operator=(actor:VerifiedIdentity)=>({p_operator:actor.id,p_session:actor.session,p_policy:settings.policy});
Deno.serve(cancellationSandboxHandler({
 async verify(token){const {data,error}=await admin.auth.getUser(token);return error?null:data.user?.id??null;},
 read:(sitting,actor)=>rpc("read_sitting_paid_cancellation_sandbox",{p_sitting:sitting,...participant(actor)}),
 quote:(sitting,request,actor)=>rpc("preview_sitting_paid_cancellation_sandbox",{p_sitting:sitting,p_request:request,...participant(actor)}),
 submit:(request,actor)=>rpc("submit_sitting_paid_cancellation_review",{p_request:request,...participant(actor)}),
 list:(actor,after)=>rpc("list_sitting_paid_cancellation_operator_sandbox",{...operator(actor),p_limit:50,
  ...(after?{p_after_at:after.at,p_after_request:after.request}:{})}),
 decide:(request,decision,actor)=>rpc("decide_sitting_paid_cancellation_review",{p_request:request,p_decision:decision,...operator(actor)}),
 execute:(request,actor)=>sandboxRefundWorkflow({enabled:settings.executionEnabled,project,secret:key,send:fetch},{
  claim:id=>rpc("claim_sitting_paid_refund_sandbox",{p_request:id,...operator(actor)}),
  revalidate:async(id,claim)=>await rpc("revalidate_sitting_paid_refund_sandbox",{p_request:id,p_claim:claim,...operator(actor)})===true,
  finish:(id,claim,outcome)=>rpc("finish_sitting_paid_refund_sandbox",{p_request:id,p_claim:claim,p_operator:actor.id,p_session:actor.session,
   p_outcome:outcome.outcome,p_receipt:outcome.outcome==="observed"?outcome.receipt:null}),
 })(request),
},settings.enabled,settings.executionEnabled));
