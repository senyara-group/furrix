import type { SavedSittingCheckout } from "./sitting-checkout.ts";
import {
  parseCommissionBasisPoints,
  sittingPaymentQuote,
} from "./sitting-payment-quote.ts";
import { FURRIX_STRIPE_SANDBOX } from "../sitter-stripe-onboarding/stripe.ts";

export type CheckoutExpiryResult =
  | "expired"
  | "payment_detected"
  | "in_progress"
  | "reconciliation_required";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type CheckoutReviewResult = CheckoutExpiryResult | "open";
type InspectionOptions = {
  enabled: boolean;
  secret: string;
  transport?: typeof fetch;
};

/**
 * Diagnostic serveur exclusivement en lecture : aucune expiration, création ou résolution métier.
 * « payment_detected » couvre aussi une autorisation, un remboursement ou un litige : ce n'est pas une confirmation.
 * Le futur appelant doit autoriser l'opérateur et lire la tentative privée en base ; aucune route cliente n'est exposée.
 */
export function sittingCheckoutReview(options: InspectionOptions) {
  return checkoutInspection(options, false);
}
/**
 * Adaptateur de test : le point d'entrée d'annulation reste verrouillé et doit autoriser la personne puis réserver l'annulation en base.
 * Ne change aucune garde et ne rembourse rien. « expired » exige une relecture Stripe sans paiement engagé.
 */
export function sittingCheckoutExpiry(
  options: InspectionOptions,
) {
  const expire = checkoutInspection(options, true);
  return async (
    saved: SavedSittingCheckout,
    session: string | null,
  ): Promise<CheckoutExpiryResult> => {
    const outcome = await expire(saved, session);
    return outcome === "open" ? "reconciliation_required" : outcome;
  };
}

/** Même validation des preuves dans les deux parcours ; seul l'adaptateur d'expiration autorise une mutation. */
function checkoutInspection(options: InspectionOptions, expireOpen: boolean) {
  const send = options.transport ?? fetch;
  return async (
    saved: SavedSittingCheckout,
    session: string | null,
  ): Promise<CheckoutReviewResult> => {
    if (!options.enabled) throw Error("payments_unavailable");
    if (!/^sk_test_[A-Za-z0-9]+$/.test(options.secret)) {
      throw Error("test_key_required");
    }
    if (
      !UUID.test(saved.id) ||
      !/^acct_[A-Za-z0-9]+$/.test(saved.stripe_account) ||
      saved.stripe_account === FURRIX_STRIPE_SANDBOX ||
      !Number.isSafeInteger(saved.prepared_at) ||
      !Number.isSafeInteger(saved.expires_at) ||
      saved.expires_at - saved.prepared_at < 1800 ||
      saved.expires_at - saved.prepared_at > 86400
    ) throw Error("invalid_attempt");
    const quote = sittingPaymentQuote(
      saved.request,
      saved.request.owner_id,
      parseCommissionBasisPoints(saved.commission_basis_points),
      saved.prepared_at * 1000,
    );
    // Création incertaine : ne pas chercher une session par ses seules métadonnées et ne pas en créer une autre.
    if (session === null) return "reconciliation_required";
    if (!/^cs_test_[A-Za-z0-9]+$/.test(session)) throw Error("invalid_session");
    const headers = {
      Authorization: "Bearer " + options.secret,
      "Stripe-Version": "2026-11-18.endive",
    };
    const call = async (
      url: string,
      init: RequestInit,
    ): Promise<Record<string, unknown>> => {
      try {
        const response = await send(url, {
          ...init,
          signal: AbortSignal.timeout(15000),
        });
        if (!response.ok) throw Error();
        const value = await response.json();
        if (!value || typeof value !== "object" || Array.isArray(value)) {
          throw Error();
        }
        return value;
      } catch {
        throw Error("stripe_unavailable");
      }
    };
    if (
      (await call("https://api.stripe.com/v1/account", { headers })).id !==
        FURRIX_STRIPE_SANDBOX
    ) throw Error("wrong_sandbox");
    const base = "https://api.stripe.com/v1/checkout/sessions/" +
      encodeURIComponent(session);
    const connected = { ...headers, "Stripe-Account": saved.stripe_account };
    const inspect = async (): Promise<CheckoutExpiryResult | "open"> => {
      const s = await call(
        base + "?expand%5B0%5D=payment_intent.latest_charge",
        { headers: connected },
      );
      const meta = s.metadata as Record<string, unknown> | null;
      if (
        s.id !== session || s.livemode !== false || s.mode !== "payment" ||
        s.currency !== "eur" ||
        s.amount_total !== quote.amount_cents ||
        s.client_reference_id !== saved.id ||
        meta?.furrix_attempt !== saved.id ||
        typeof s.expires_at !== "number" ||
        !Number.isSafeInteger(s.expires_at) ||
        s.expires_at < saved.prepared_at || s.expires_at > saved.expires_at
      ) throw Error("invalid_checkout");
      // Un statut payé suffit pour interdire l'annulation automatique, même si d'autres données sont incomplètes.
      if (s.payment_status === "paid") return "payment_detected";
      if (s.payment_status !== "unpaid") return "reconciliation_required";
      // Une récupération peut créer une autre session payable après expiration de l'originale.
      const recovery = s.after_expiration as {
        recovery?: { enabled?: unknown };
      } | null;
      if (
        s.recovered_from !== null ||
        (recovery !== null && recovery?.recovery?.enabled !== false) ||
        !Array.isArray(s.payment_method_types) ||
        s.payment_method_types.length !== 1 ||
        s.payment_method_types[0] !== "card"
      ) return "reconciliation_required";
      const pi = s.payment_intent as Record<string, unknown> | null;
      if (pi !== null) {
        if (!pi || typeof pi !== "object" || Array.isArray(pi)) {
          throw Error("invalid_checkout");
        }
        const pm = pi.metadata as Record<string, unknown> | null;
        if (
          typeof pi.id !== "string" || !/^pi_[A-Za-z0-9]+$/.test(pi.id) ||
          pi.livemode !== false ||
          pi.currency !== "eur" || pi.amount !== quote.amount_cents ||
          pi.application_fee_amount !== quote.application_fee_cents ||
          pm?.furrix_attempt !== saved.id ||
          typeof pi.amount_received !== "number" ||
          !Number.isSafeInteger(pi.amount_received) || pi.amount_received < 0 ||
          typeof pi.amount_capturable !== "number" ||
          !Number.isSafeInteger(pi.amount_capturable) ||
          pi.amount_capturable < 0
        ) throw Error("invalid_checkout");
        const charge = pi.latest_charge as Record<string, unknown> | null;
        if (
          pi.status === "succeeded" || pi.status === "requires_capture" ||
          pi.amount_received > 0 || pi.amount_capturable > 0 ||
          (charge && typeof charge === "object" &&
            (charge.paid === true || charge.disputed === true ||
              (typeof charge.amount_captured === "number" &&
                charge.amount_captured > 0) ||
              (typeof charge.amount_refunded === "number" &&
                charge.amount_refunded > 0)))
        ) return "payment_detected";
        // Une charge non développée ou incomplète ne prouve pas l'absence d'encaissement.
        if (
          charge !== null &&
          (!charge || typeof charge !== "object" || Array.isArray(charge) ||
            charge.payment_intent !== pi.id || charge.paid !== false ||
            charge.disputed !== false ||
            charge.amount_captured !== 0 || charge.amount_refunded !== 0)
        ) return "reconciliation_required";
        if (s.status === "expired" && pi.status === "canceled") {
          return "expired";
        }
        if (s.status !== "open" || pi.status !== "requires_payment_method") {
          return "in_progress";
        }
      }
      if (s.status === "expired" && pi === null) return "expired";
      if (s.status === "open") return "open";
      return s.status === "complete"
        ? "in_progress"
        : "reconciliation_required";
    };
    const before = await inspect();
    if (!expireOpen) return before;
    if (before !== "open") return before;
    try {
      await call(base + "/expire", {
        method: "POST",
        headers: {
          ...connected,
          "Content-Type": "application/x-www-form-urlencoded",
          "Idempotency-Key": "furrix-sitting-expire-v1-" + saved.id + "-" +
            session,
        },
        body: "",
      });
    } catch {
      /* Réponse perdue ou paiement concurrent : relire, sans supposer que l'expiration a échoué. */
    }
    try {
      const after = await inspect();
      return after === "open" ? "reconciliation_required" : after;
    } catch {
      return "reconciliation_required";
    }
  };
}
