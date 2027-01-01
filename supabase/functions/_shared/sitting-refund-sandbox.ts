import { FURRIX_STRIPE_SANDBOX } from "../sitter-stripe-onboarding/stripe.ts";

export type SandboxRefundCommand = {
  state: "sandbox_command";
  request_id: string;
  attempt_id: string;
  claim: string;
  stripe_account: string;
  payment_intent: string;
  original_amount_cents: number;
  refund_amount_cents: number;
  application_fee_cents: number;
  refund_application_fee: boolean;
  first_claimed_at: string;
  lease_until: string;
};
export type SandboxRefundReceipt = {
  request_id: string;
  account: string;
  intent: string;
  refund_id: string;
  currency: "eur";
  amount: number;
  status: "pending" | "requires_action" | "succeeded" | "failed" | "canceled" | "unknown";
  livemode: false;
};
export type SandboxRefundOutcome =
  | { outcome: "observed"; receipt: SandboxRefundReceipt }
  | { outcome: "retry_required" | "review_required" };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const stripeId = (v: unknown, prefix: string): v is string =>
  typeof v === "string" && new RegExp("^" + prefix + "[A-Za-z0-9]{1,120}$").test(v);
const object = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null;
const int = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v);
const status = (v: unknown): v is Exclude<SandboxRefundReceipt["status"], "unknown"> =>
  v === "pending" || v === "requires_action" || v === "succeeded" || v === "failed" || v === "canceled";
const held = (): SandboxRefundOutcome => ({ outcome: "review_required" });
const retry = (): SandboxRefundOutcome => ({ outcome: "retry_required" });
const version = "2026-11-18.endive";

function validCommand(c: SandboxRefundCommand, now: number): boolean {
  const first = Date.parse(c.first_claimed_at), lease = Date.parse(c.lease_until);
  return c.state === "sandbox_command" && uuid.test(c.request_id) && uuid.test(c.attempt_id) && uuid.test(c.claim) &&
    stripeId(c.stripe_account, "acct_") && c.stripe_account !== FURRIX_STRIPE_SANDBOX &&
    stripeId(c.payment_intent, "pi_") && int(c.original_amount_cents) && c.original_amount_cents > 0 &&
    c.original_amount_cents <= 99999999 && int(c.refund_amount_cents) && c.refund_amount_cents >= 1 &&
    c.refund_amount_cents <= c.original_amount_cents && int(c.application_fee_cents) &&
    c.application_fee_cents >= 0 && c.application_fee_cents < c.original_amount_cents &&
    typeof c.refund_application_fee === "boolean" &&
    Number.isFinite(now) && Number.isFinite(first) && Number.isFinite(lease) &&
    first <= now && now - first < 23 * 3600_000 && lease > now && lease - now <= 120_000;
}
const emptyList = (v: Record<string, unknown>): boolean =>
  v.object === "list" && v.has_more === false && Array.isArray(v.data) && v.data.length === 0;
function refundMatches(v: Record<string, unknown>, c: SandboxRefundCommand, charge: string, id?: string): boolean {
  return v.object === "refund" && stripeId(v.id, "re_") && (id === undefined || v.id === id) &&
    (v.livemode === undefined || v.livemode === false) && v.currency === "eur" && v.amount === c.refund_amount_cents &&
    v.payment_intent === c.payment_intent && v.charge === charge &&
    object(v.metadata)?.furrix_refund_request === c.request_id && (status(v.status) || v.status === null);
}

/**
 * Primitive serveur isolée, sans endpoint ni appelant dans l'application.
 * Uniquement commande durable approuvée + bail non expiré ; test key et plateforme DEV.
 * L'absence de remboursements/litiges est une condition conservatrice, pas un verrou Stripe :
 * un compte gardien peut agir en parallèle. Aucune activation tant que le circuit n'est pas validé.
 */
export function sandboxRefundExecutor(config: {
  enabled: boolean;
  project: string;
  secret: string;
  send: typeof fetch;
  /** Revalidation serveur du même bail et de l'habilitation après les GET. */
  authorize: (command: Readonly<SandboxRefundCommand>)=>Promise<boolean>;
  now?: () => number;
}) {
  const { enabled, project, secret, send, authorize } = config;
  const now = config.now ?? Date.now;
  const call = async (path: string, account?: string, init?: { body: URLSearchParams; key: string }) => {
    const res = await send("https://api.stripe.com/v1/" + path, {
      method: init ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + secret, "Stripe-Version": version,
        ...(account ? { "Stripe-Account": account } : {}),
        ...(init ? { "Content-Type": "application/x-www-form-urlencoded", "Idempotency-Key": init.key } : {}),
      },
      ...(init ? { body: init.body } : {}),
      signal: AbortSignal.timeout(15000),
      redirect: "error",
    });
    if (!res.ok) throw Error("stripe_unavailable");
    const result = object(await res.json());
    if (!result) throw Error("stripe_unavailable");
    return result;
  };
  return async (command: SandboxRefundCommand): Promise<SandboxRefundOutcome> => {
    // Snapshot indépendant du code appelant : corps et clé ne changent pas en plein traitement.
    const c = { ...command };
    if (!enabled || project !== "https://jemikzqgbpaivlujnfgl.supabase.co" ||
      !/^sk_test_[A-Za-z0-9]+$/.test(secret) || typeof authorize!=="function" || !validCommand(c, now())) return held();
    let charge: string;
    try {
      if ((await call("account")).id !== FURRIX_STRIPE_SANDBOX) return held();
      const p = await call("payment_intents/" + encodeURIComponent(c.payment_intent) + "?expand%5B0%5D=latest_charge", c.stripe_account);
      const ch = object(p.latest_charge);
      if (p.object !== "payment_intent" || p.id !== c.payment_intent || p.livemode !== false ||
        p.status !== "succeeded" || p.currency !== "eur" || p.amount !== c.original_amount_cents ||
        p.amount_received !== c.original_amount_cents || (p.application_fee_amount !== c.application_fee_cents && !(c.application_fee_cents===0 && p.application_fee_amount===null)) ||
        object(p.metadata)?.furrix_attempt !== c.attempt_id ||
        ch?.object !== "charge" || !stripeId(ch.id, "ch_") || ch.payment_intent !== c.payment_intent ||
        ch.livemode !== false || ch.currency !== "eur" || ch.status !== "succeeded" || ch.paid !== true ||
        ch.captured !== true || ch.amount !== c.original_amount_cents || ch.amount_captured !== c.original_amount_cents ||
        ch.amount_refunded !== 0 || ch.refunded !== false || ch.disputed !== false) return held();
      charge = ch.id;
      // Même un remboursement pending/failed ou une contestation close impose
      // une revue humaine. Pas de calcul de solde à partir d'une liste partielle.
      const filter = "?payment_intent=" + encodeURIComponent(c.payment_intent) + "&limit=1";
      if (!emptyList(await call("refunds" + filter, c.stripe_account))) return held();
      if (!emptyList(await call("disputes" + filter, c.stripe_account))) return held();
      // La relecture peut avoir pris du temps : ne pas envoyer après expiration du bail.
      if (!validCommand(c, now())) return held();
      if(await authorize(Object.freeze({...c}))!==true || !validCommand(c, now()))return held();
    } catch { return retry(); }
    let created: Record<string, unknown>;
    try {
      created = await call("refunds", c.stripe_account, {
        key: "furrix-refund-" + c.request_id,
        body: new URLSearchParams({
          payment_intent: c.payment_intent,
          amount: String(c.refund_amount_cents),
          refund_application_fee: String(c.refund_application_fee),
          "metadata[furrix_refund_request]": c.request_id,
        }),
      });
    } catch {
      // Réponse potentiellement perdue : seule la même commande bornée peut être
      // reprise ; la prochaine lecture d'un remboursement existant impose une revue.
      return retry();
    }
    const refundId = created.id;
    if (!stripeId(refundId, "re_") || !refundMatches(created, c, charge)) return held();
    try {
      const current = await call("refunds/" + encodeURIComponent(refundId), c.stripe_account);
      if (!refundMatches(current, c, charge, refundId)) return held();
      // Aucun état métier dérivé du POST ou du GET. La base journalise cette observation.
      return { outcome: "observed", receipt: {
        request_id: c.request_id, account: c.stripe_account, intent: c.payment_intent, refund_id: refundId,
        currency: "eur", amount: c.refund_amount_cents, status: status(current.status) ? current.status : "unknown", livemode: false,
      } };
    } catch {
      // Une création a répondu : ne jamais encourager un nouveau POST tant que ce dossier n'est pas rapproché.
      return held();
    }
  };
}
