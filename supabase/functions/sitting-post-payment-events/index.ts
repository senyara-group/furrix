// deno-lint-ignore no-import-prefix
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { logPaymentStripeDiagnostic } from "../_shared/sitting-stripe-diagnostics.ts";
import { stripeEventVerifier } from "../sitting-payment-events/signature.ts";
import { postPaymentEventsHandler } from "./core.ts";
import { postPaymentReceiptReader } from "./provider.ts";
const project=Deno.env.get("SUPABASE_URL")??"";
const key=Deno.env.get("STRIPE_FURRIX_TEST_SECRET_KEY")??"";
const secret=Deno.env.get("STRIPE_FURRIX_POST_PAYMENT_EVENTS_SECRET")??"";
const enabled=Deno.env.get("FURRIX_STRIPE_POST_PAYMENT_EVENTS_ENABLED")==="true"&&
  project==="https://jemikzqgbpaivlujnfgl.supabase.co"&&/^sk_test_[A-Za-z0-9]+$/.test(key)&&/^whsec_[A-Za-z0-9]+$/.test(secret);
const admin=createClient(project,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"",{auth:{persistSession:false,autoRefreshToken:false}});
Deno.serve(postPaymentEventsHandler({
  verify:enabled?stripeEventVerifier(key,secret):()=>Promise.reject(Error("unavailable")),
  retrieve:postPaymentReceiptReader(key,fetch,logPaymentStripeDiagnostic),
},async receipt=>{
  const {error}=await admin.rpc("record_sitting_post_payment_observation",{p_receipt:receipt});
  if(error)throw Error("record_failed");
},enabled));
