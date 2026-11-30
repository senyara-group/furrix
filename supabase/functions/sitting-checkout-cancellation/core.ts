import type { SavedSittingCheckout } from "../_shared/sitting-checkout.ts";
import type { CheckoutExpiryResult } from "../_shared/sitting-checkout-expiry.ts";
import {
  type VerifiedIdentity,
  verifiedIdentity,
} from "../_shared/verified-session.ts";
export type CancellationAction = "withdraw" | "decline";
export type CancellationState = { status: "done" | "review" } | {
  status: "prepared";
  saved: SavedSittingCheckout;
  session: string | null;
  claim: string;
};
export type CancellationStore = {
  verify(token: string): Promise<string | null>;
  prepare(
    request: string,
    identity: VerifiedIdentity,
    action: CancellationAction,
  ): Promise<CancellationState>;
  finish(
    attempt: string,
    claim: string,
    outcome: CheckoutExpiryResult,
  ): Promise<"done" | "review" | "stale">;
  release(attempt: string, claim: string): Promise<void>;
};
export class CancellationError extends Error {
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
async function actionBody(
  req: Request,
): Promise<{ request: string; action: CancellationAction } | null> {
  const reader = req.body?.getReader();
  if (!reader) return null;
  let raw = "", bytes = 0;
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
      raw += decoder.decode(value, { stream: true });
    }
    raw += decoder.decode();
    const b = JSON.parse(raw);
    if (
      !b || Array.isArray(b) || Object.keys(b).length !== 2 ||
      typeof b.request_id !== "string" || !UUID.test(b.request_id) ||
      (b.action !== "withdraw" && b.action !== "decline")
    ) return null;
    return { request: b.request_id, action: b.action };
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}
/** Le client demande une action ; seul le serveur établit l'identité, la session Stripe et le résultat d'expiration. */
export function cancellationHandler(
  store: CancellationStore,
  expire: (
    saved: SavedSittingCheckout,
    session: string | null,
  ) => Promise<CheckoutExpiryResult>,
  enabled: boolean,
) {
  return async (req: Request): Promise<Response> => {
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }
    if (req.method !== "POST") return reply(405, "method");
    if (!enabled) return reply(503, "unavailable");
    let claimed: { id: string; claim: string } | null = null;
    try {
      const token = req.headers.get("authorization")?.match(/^Bearer (\S+)$/i)
        ?.[1];
      if (!token) return reply(401, "unauthorized");
      const user = await store.verify(token),
        identity = user ? verifiedIdentity(token, user) : null;
      if (!identity) return reply(401, "unauthorized");
      const body = await actionBody(req);
      if (!body) return reply(400, "invalid");
      const state = await store.prepare(body.request, identity, body.action);
      if (state?.status === "done") return reply(200, "done");
      if (state?.status === "review") return reply(409, "review");
      if (state?.status !== "prepared") throw Error("invalid_claim");
      if (UUID.test(state.saved?.id ?? "") && UUID.test(state.claim ?? "")) {
        claimed = { id: state.saved.id, claim: state.claim };
      }
      if (
        !claimed ||
        (state.session !== null &&
          !/^cs_test_[A-Za-z0-9]+$/.test(state.session)) ||
        (body.action === "withdraw"
            ? state.saved.request.owner_id
            : state.saved.request.sitter_id) !== identity.id
      ) throw Error("invalid_claim");
      const outcome = await expire(state.saved, state.session);
      if (
        ![
          "expired",
          "payment_detected",
          "in_progress",
          "reconciliation_required",
        ].includes(outcome)
      ) throw Error("invalid_outcome");
      const result = await store.finish(state.saved.id, state.claim, outcome);
      if (result === "done" && outcome === "expired") return reply(200, "done");
      if (result === "review") return reply(409, "review");
      if (result === "stale") return reply(409, "retry_required");
      throw Error("invalid_result");
    } catch (error) {
      if (error instanceof CancellationError) {
        return reply(error.code === "forbidden" ? 403 : 409, error.code);
      }
      return reply(503, "unavailable");
    } finally {
      if (claimed) {
        try {
          await store.release(claimed.id, claimed.claim);
        } catch {
          /* L'intention reste enregistrée et le bail expirera ; aucune suppression de tentative. */
        }
      }
    }
  };
}
