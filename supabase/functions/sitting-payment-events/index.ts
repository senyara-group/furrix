import { logPaymentStripeDiagnostic } from "../_shared/sitting-stripe-diagnostics.ts";
// Version alignée sur les autres fonctions Supabase.
// deno-lint-ignore no-import-prefix
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { paymentEventsHandler } from "./core.ts";
import { paymentReceiptReader } from "./provider.ts";
import { stripeEventVerifier } from "./signature.ts";
const project = Deno.env.get("SUPABASE_URL") ?? "";
const key = Deno.env.get("STRIPE_FURRIX_TEST_SECRET_KEY") ?? "";
const secret = Deno.env.get("STRIPE_FURRIX_PAYMENT_EVENTS_SECRET") ?? "";
const enabled =
  Deno.env.get("FURRIX_STRIPE_PAYMENT_EVENTS_ENABLED") === "true" &&
  project === "https://jemikzqgbpaivlujnfgl.supabase.co" &&
  /^sk_test_[A-Za-z0-9]+$/.test(key) && /^whsec_[A-Za-z0-9]+$/.test(secret);
const admin = createClient(
  project,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  { auth: { persistSession: false, autoRefreshToken: false } },
);
// Ne pas instancier Stripe avec une clé vide quand le service est fermé.
const verify = enabled
  ? stripeEventVerifier(key, secret)
  : () => Promise.reject(Error("unavailable"));
Deno.serve(
  paymentEventsHandler(
    {
      verify,
      retrieve: paymentReceiptReader(key, fetch, logPaymentStripeDiagnostic),
    },
    async (receipt) => {
      const { error } = await admin.rpc("record_sitting_payment", {
        p_receipt: receipt,
      });
      if (error) throw Error("record_failed");
    },
    enabled,
  ),
);
