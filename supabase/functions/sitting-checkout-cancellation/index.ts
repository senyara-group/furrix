import { logPaymentStripeDiagnostic } from "../_shared/sitting-stripe-diagnostics.ts";
// Version figée et alignée sur les autres fonctions déployables.
// deno-lint-ignore no-import-prefix
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { sittingCheckoutExpiry } from "../_shared/sitting-checkout-expiry.ts";
import { checkoutEnabled } from "../sitting-checkout/readiness.ts";
import { CancellationError, cancellationHandler } from "./core.ts";
const project = Deno.env.get("SUPABASE_URL") ?? "";
const key = Deno.env.get("STRIPE_FURRIX_TEST_SECRET_KEY") ?? "";
// Interrupteur dédié, indépendant de l'ouverture des nouveaux paiements ; recette commune explicitement ouverte.
const enabled = checkoutEnabled(
  Deno.env.get("FURRIX_STRIPE_CHECKOUT_CANCELLATION_ENABLED"),
  project,
  key,
  Deno.env.get("FURRIX_STRIPE_PAYMENT_RECIPE_ENABLED"),
);
const admin = createClient(
  project,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  { auth: { persistSession: false, autoRefreshToken: false } },
);
function fail(code: string) {
  if (code === "42501") throw new CancellationError("forbidden");
  if (code === "55P03") throw new CancellationError("busy");
  if (code === "55000" || code === "22023") {
    throw new CancellationError("request_unavailable");
  }
  throw Error("database_unavailable");
}
Deno.serve(cancellationHandler(
  {
    async verify(token) {
      const { data, error } = await admin.auth.getUser(token);
      return error ? null : data.user?.id ?? null;
    },
    async prepare(request, identity, action) {
      const { data, error } = await admin.rpc(
        "prepare_sitting_checkout_cancellation",
        {
          p_sitting: request,
          p_actor: identity.id,
          p_session: identity.session,
          p_action: action,
        },
      );
      if (error) fail(error.code);
      return data;
    },
    async finish(attempt, claim, outcome) {
      const { data, error } = await admin.rpc(
        "finish_sitting_checkout_cancellation",
        { p_attempt: attempt, p_claim: claim, p_outcome: outcome },
      );
      if (error) fail(error.code);
      return data;
    },
    async release(attempt, claim) {
      const { error } = await admin.rpc(
        "release_sitting_checkout_cancellation",
        { p_attempt: attempt, p_claim: claim },
      );
      if (error) throw Error("release");
    },
  },
  sittingCheckoutExpiry({
    enabled,
    secret: key,
    report: logPaymentStripeDiagnostic,
  }),
  enabled,
));
