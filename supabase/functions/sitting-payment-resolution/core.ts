import type { SavedSittingCheckout } from "../_shared/sitting-checkout.ts";
import type { CheckoutReviewResult } from "../_shared/sitting-checkout-expiry.ts";
import {
  type VerifiedIdentity,
  verifiedIdentity,
} from "../_shared/verified-session.ts";
export type ResolutionState = { status: "done" | "held" } | {
  status: "prepared";
  id: string;
  claim: string;
  operator_id: string;
  can_expire: boolean;
  session: string | null;
  saved: SavedSittingCheckout;
};
export type ResolutionStore = {
  verify(token: string): Promise<string | null>;
  prepare(
    attempt: string,
    request: string,
    operator: VerifiedIdentity,
  ): Promise<ResolutionState>;
  finish(
    request: string,
    claim: string,
    operator: VerifiedIdentity,
    outcome: CheckoutReviewResult,
  ): Promise<"done" | "held" | "stale">;
  release(
    request: string,
    claim: string,
    operator: VerifiedIdentity,
  ): Promise<void>;
};
export class ResolutionError extends Error {
  constructor(
    public readonly code: "forbidden" | "busy" | "request_unavailable",
  ) {
    super(code);
  }
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const headers = {
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization,apikey,content-type,x-client-info",
  "Access-Control-Allow-Methods": "POST,OPTIONS",
};
const reply = (status: number, value: string) =>
  Response.json({ status: value }, { status, headers });
async function body(
  req: Request,
): Promise<{ attempt: string; request: string } | null> {
  const reader = req.body?.getReader();
  if (!reader) return null;
  let text = "", bytes = 0;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 1024) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    const b = JSON.parse(text);
    if (
      !b || Array.isArray(b) || Object.keys(b).length !== 2 ||
      typeof b.attempt_id !== "string" || !UUID.test(b.attempt_id) ||
      typeof b.request_id !== "string" || !UUID.test(b.request_id)
    ) return null;
    return { attempt: b.attempt_id, request: b.request_id };
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}
/** Intervention explicite d'un opérateur autorisé en base. Le client ne décide jamais de la preuve Stripe ni du statut final. */
export function resolutionHandler(
  store: ResolutionStore,
  provider: {
    inspect: (
      saved: SavedSittingCheckout,
      session: string | null,
    ) => Promise<CheckoutReviewResult>;
    expire: (
      saved: SavedSittingCheckout,
      session: string | null,
    ) => Promise<CheckoutReviewResult>;
  },
  enabled: boolean,
) {
  return async (req: Request): Promise<Response> => {
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }
    if (req.method !== "POST") return reply(405, "method");
    if (!enabled) return reply(503, "unavailable");
    let claimed:
      | { id: string; claim: string; operator: VerifiedIdentity }
      | null = null;
    try {
      const token = req.headers.get("authorization")?.match(/^Bearer (\S+)$/i)
        ?.[1];
      if (!token) return reply(401, "unauthorized");
      const user = await store.verify(token),
        operator = user ? verifiedIdentity(token, user) : null;
      if (!operator) return reply(401, "unauthorized");
      const input = await body(req);
      if (!input) return reply(400, "invalid");
      const state = await store.prepare(input.attempt, input.request, operator);
      if (state?.status === "done" || state?.status === "held") {
        return reply(200, state.status);
      }
      if (
        state?.status !== "prepared" || state.id !== input.request ||
        !UUID.test(state.claim) || state.operator_id !== operator.id ||
        state.saved?.id !== input.attempt ||
        typeof state.can_expire !== "boolean" ||
        (state.session !== null &&
          !/^cs_test_[A-Za-z0-9]+$/.test(state.session))
      ) throw Error("invalid_reservation");
      claimed = { id: state.id, claim: state.claim, operator };
      // Sans demande de retrait/refus préalable, ne pas forcer une fermeture de session.
      const outcome =
        await (state.can_expire ? provider.expire : provider.inspect)(
          state.saved,
          state.session,
        );
      if (
        ![
          "open",
          "expired",
          "payment_detected",
          "in_progress",
          "reconciliation_required",
        ].includes(outcome)
      ) throw Error("invalid_outcome");
      const result = await store.finish(
        state.id,
        state.claim,
        operator,
        outcome,
      );
      if (result === "done" && outcome === "expired" && state.can_expire) {
        return reply(200, "done");
      }
      if (result === "held") return reply(200, "held");
      if (result === "stale") return reply(409, "retry_required");
      throw Error("invalid_result");
    } catch (error) {
      if (error instanceof ResolutionError) {
        return reply(error.code === "forbidden" ? 403 : 409, error.code);
      }
      return reply(503, "unavailable");
    } finally {
      if (claimed) {
        try {
          await store.release(claimed.id, claimed.claim, claimed.operator);
        } catch { /* Bail technique, aucune suppression de l'historique. */ }
      }
    }
  };
}
