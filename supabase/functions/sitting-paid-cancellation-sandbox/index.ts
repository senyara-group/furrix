// deno-lint-ignore no-import-prefix
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { cancellationSandboxReadiness } from "./readiness.ts";
import { SandboxError } from "./core.ts";
import { wiredCancellationSandbox } from "./handler.ts";

const project=Deno.env.get("SUPABASE_URL")??"", key=Deno.env.get("STRIPE_FURRIX_TEST_SECRET_KEY")??"";
const settings=cancellationSandboxReadiness({
 requested:Deno.env.get("FURRIX_STRIPE_PAID_CANCELLATION_SANDBOX_ENABLED"),
 project,key,recipe:Deno.env.get("FURRIX_STRIPE_PAYMENT_RECIPE_ENABLED"),
 policy:Deno.env.get("FURRIX_STRIPE_PAID_CANCELLATION_POLICY"),
 execution:Deno.env.get("FURRIX_STRIPE_PAID_REFUND_EXECUTION_ENABLED"),
 checkoutEvents:Deno.env.get("FURRIX_STRIPE_PAYMENT_EVENTS_ENABLED"),
 checkoutSecret:Deno.env.get("STRIPE_FURRIX_PAYMENT_EVENTS_SECRET")??"",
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
Deno.serve(wiredCancellationSandbox({project,key,settings,rpc,send:fetch,
 async verify(token){const {data,error}=await admin.auth.getUser(token);return error?null:data.user?.id??null;},
}));
