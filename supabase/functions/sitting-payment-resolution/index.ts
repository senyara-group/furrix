import { logPaymentStripeDiagnostic } from "../_shared/sitting-stripe-diagnostics.ts";
// Version figée, alignée sur les autres fonctions déployables.
// deno-lint-ignore no-import-prefix
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import {
  sittingCheckoutExpiry,
  sittingCheckoutReview,
} from "../_shared/sitting-checkout-expiry.ts";
import { checkoutEnabled } from "../sitting-checkout/readiness.ts";
import { ResolutionError, resolutionHandler } from "./core.ts";
const project = Deno.env.get("SUPABASE_URL") ?? "",
  key = Deno.env.get("STRIPE_FURRIX_TEST_SECRET_KEY") ?? "";
const enabled = checkoutEnabled(
  Deno.env.get("FURRIX_STRIPE_PAYMENT_RESOLUTION_ENABLED"),
  project,
  key,
  Deno.env.get("FURRIX_STRIPE_PAYMENT_RECIPE_ENABLED"),
);
const admin = createClient(
  project,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  { auth: { persistSession: false, autoRefreshToken: false } },
);
function fail(code: string): never {
  if (code === "42501") throw new ResolutionError("forbidden");
  if (code === "55P03") throw new ResolutionError("busy");
  if (code === "22023" || code === "55000") {
    throw new ResolutionError("request_unavailable");
  }
  throw Error("database_unavailable");
}
Deno.serve(resolutionHandler({
  async verify(token) {
    const { data, error } = await admin.auth.getUser(token);
    return error ? null : data.user?.id ?? null;
  },
  async prepare(attempt, request, operator) {
    const { data, error } = await admin.rpc(
      "prepare_sitting_payment_resolution",
      {
        p_attempt: attempt,
        p_request: request,
        p_operator: operator.id,
        p_session: operator.session,
      },
    );
    if (error) fail(error.code);
    return data;
  },
  async finish(request, claim, operator, outcome) {
    const { data, error } = await admin.rpc(
      "finish_sitting_payment_resolution",
      {
        p_request: request,
        p_claim: claim,
        p_operator: operator.id,
        p_session: operator.session,
        p_outcome: outcome,
      },
    );
    if (error) fail(error.code);
    return data;
  },
  async release(request, claim, operator) {
    const { error } = await admin.rpc("release_sitting_payment_resolution", {
      p_request: request,
      p_claim: claim,
      p_operator: operator.id,
      p_session: operator.session,
    });
    if (error) fail(error.code);
  },
}, {
  inspect: sittingCheckoutReview({
    enabled,
    secret: key,
    report: logPaymentStripeDiagnostic,
  }),
  expire: sittingCheckoutExpiry({
    enabled,
    secret: key,
    report: logPaymentStripeDiagnostic,
  }),
}, enabled));
