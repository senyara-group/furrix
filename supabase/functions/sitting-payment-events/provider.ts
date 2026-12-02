import {
  paymentStripeCall,
  type PaymentStripeReporter,
} from "../_shared/sitting-stripe-diagnostics.ts";
import type { PaymentEvent, PaymentReceipt } from "./core.ts";
import { FURRIX_STRIPE_SANDBOX } from "../sitter-stripe-onboarding/stripe.ts";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Relecture du paiement sur le compte Connect indiqué par l'événement signé, jamais sur la plateforme. */
export function paymentReceiptReader(
  key: string,
  send: typeof fetch = fetch,
  report?: PaymentStripeReporter,
) {
  const read = async (
    url: string,
    account?: string,
  ): Promise<Record<string, unknown>> => {
    if (!/^sk_test_[A-Za-z0-9]+$/.test(key)) throw Error("test_key_required");
    return await paymentStripeCall(send, report)(
      account ? "read_session" : "platform",
      url,
      {
        headers: {
          Authorization: "Bearer " + key,
          "Stripe-Version": "2026-11-18.endive",
          ...(account ? { "Stripe-Account": account } : {}),
        },
        signal: AbortSignal.timeout(15000),
      },
    );
  };
  return async (event: PaymentEvent): Promise<PaymentReceipt | null> => {
    if (
      !/^acct_[A-Za-z0-9]+$/.test(event.account) ||
      event.account === FURRIX_STRIPE_SANDBOX ||
      !/^cs_test_[A-Za-z0-9]+$/.test(event.session)
    ) throw Error("invalid_event");
    if (
      (await read("https://api.stripe.com/v1/account")).id !==
        FURRIX_STRIPE_SANDBOX
    ) throw Error("wrong_platform");
    const s = await read(
      "https://api.stripe.com/v1/checkout/sessions/" +
        encodeURIComponent(event.session) +
        "?expand%5B0%5D=payment_intent.latest_charge",
      event.account,
    );
    const metadata = s.metadata as Record<string, unknown> | null;
    // Un gardien avec tableau de bord complet peut aussi recevoir des paiements hors Furrix.
    if (!metadata?.furrix_attempt) return null;
    const pi = s.payment_intent as Record<string, unknown> | null;
    const im = pi && typeof pi === "object"
      ? pi.metadata as Record<string, unknown> | null
      : null;
    const charge =
      pi && typeof pi.latest_charge === "object" && pi.latest_charge !== null
        ? pi.latest_charge as Record<string, unknown>
        : null;
    if (
      s.id !== event.session || s.livemode !== false || s.mode !== "payment" ||
      typeof metadata?.furrix_attempt !== "string" ||
      !uuid.test(metadata.furrix_attempt) ||
      typeof s.client_reference_id !== "string" ||
      !uuid.test(s.client_reference_id) ||
      typeof s.amount_total !== "number" ||
      !Number.isSafeInteger(s.amount_total) ||
      typeof s.expires_at !== "number" || !Number.isSafeInteger(s.expires_at) ||
      typeof s.currency !== "string" || typeof s.status !== "string" ||
      typeof s.payment_status !== "string" ||
      (pi !== null && (typeof pi !== "object" || Array.isArray(pi)))
    ) throw Error("invalid_session");
    // Projection fermée : ne transmettre ni URL Checkout, ni e-mail, ni coordonnées client à la base.
    return {
      event: event.id,
      type: event.type,
      account: event.account,
      created: event.created,
      attempt: metadata.furrix_attempt,
      reference: s.client_reference_id,
      session: event.session,
      livemode: false,
      mode: s.mode,
      currency: s.currency,
      amount: s.amount_total,
      expires: s.expires_at,
      session_status: s.status,
      payment_status: s.payment_status,
      paid_event: event.paid,
      charge_ok: !!charge && charge.object === "charge" &&
        charge.payment_intent === pi?.id &&
        charge.status === "succeeded" && charge.paid === true &&
        charge.captured === true &&
        charge.livemode === false && charge.refunded === false &&
        charge.amount_refunded === 0 &&
        charge.disputed === false && charge.currency === s.currency &&
        charge.amount === s.amount_total &&
        charge.amount_captured === s.amount_total,
      intent: typeof pi?.id === "string" ? pi.id : null,
      intent_status: typeof pi?.status === "string" ? pi.status : null,
      intent_livemode: typeof pi?.livemode === "boolean" ? pi.livemode : null,
      intent_currency: typeof pi?.currency === "string" ? pi.currency : null,
      intent_amount:
        typeof pi?.amount === "number" && Number.isSafeInteger(pi.amount)
          ? pi.amount
          : null,
      received: typeof pi?.amount_received === "number" &&
          Number.isSafeInteger(pi.amount_received)
        ? pi.amount_received
        : null,
      fee: typeof pi?.application_fee_amount === "number" &&
          Number.isSafeInteger(pi.application_fee_amount)
        ? pi.application_fee_amount
        : null,
      intent_attempt:
        typeof im?.furrix_attempt === "string" && uuid.test(im.furrix_attempt)
          ? im.furrix_attempt
          : null,
    };
  };
}
