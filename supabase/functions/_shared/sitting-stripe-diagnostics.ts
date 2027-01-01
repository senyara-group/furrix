export type PaymentStripeOperation =
  | "platform"
  | "create_session"
  | "read_session"
  | "expire_session"
  | "read_post_payment";
export type PaymentStripeDiagnostic = {
  event: "sitting_stripe_error";
  operation: PaymentStripeOperation;
  http_status: number | null;
  code: string;
  request_id: string | null;
};
export type PaymentStripeReporter = (event: PaymentStripeDiagnostic) => void;
const codes = new Set([
  "parameter_unknown",
  "parameter_missing",
  "parameter_invalid_integer",
  "resource_missing",
  "api_key_expired",
  "rate_limit",
  "idempotency_key_in_use",
  "lock_timeout",
]);
const types = new Set([
  "invalid_request_error",
  "api_error",
  "authentication_error",
  "rate_limit_error",
  "idempotency_error",
]);
function errorCode(value: unknown): string {
  if (!value || typeof value !== "object" || !("error" in value)) {
    return "stripe_error";
  }
  const error = value.error;
  if (!error || typeof error !== "object") return "stripe_error";
  if (
    "code" in error && typeof error.code === "string" && codes.has(error.code)
  ) return error.code;
  if (
    "type" in error && typeof error.type === "string" && types.has(error.type)
  ) return error.type;
  return "stripe_error";
}
/** Journal fermé, sans URL, corps, compte, tentative ni exception brute. Ne constitue pas une preuve financière. */
export function paymentStripeCall(
  send: typeof fetch,
  report: PaymentStripeReporter = () => {},
) {
  return async (
    operation: PaymentStripeOperation,
    url: string,
    init: RequestInit,
  ): Promise<Record<string, unknown>> => {
    const emit = (code: string, response?: Response) => {
      const id = response?.headers.get("request-id") ?? "";
      try {
        report({
          event: "sitting_stripe_error",
          operation,
          http_status: response?.status ?? null,
          code,
          request_id: /^req_[A-Za-z0-9]{1,80}$/.test(id) ? id : null,
        });
      } catch {
        /* La journalisation ne modifie ni le résultat ni les mécanismes de reprise. */
      }
    };
    let response: Response;
    try {
      response = await send(url, init);
    } catch {
      emit("network_error");
      throw Error("stripe_unavailable");
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      emit("invalid_response", response);
      throw Error("stripe_unavailable");
    }
    if (!response.ok) {
      emit(errorCode(body), response);
      throw Error("stripe_unavailable");
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      emit("invalid_response", response);
      throw Error("stripe_unavailable");
    }
    return body as Record<string, unknown>;
  };
}
/** Seuls les champs de la projection fermée sont imprimés par les points d'entrée serveur. */
export const logPaymentStripeDiagnostic: PaymentStripeReporter = (event) =>
  console.warn(JSON.stringify(event));
