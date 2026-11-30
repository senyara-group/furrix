export type PaymentReceipt = {
  event: string;
  type: string;
  account: string;
  created: number;
  attempt: string;
  reference: string;
  session: string;
  livemode: boolean;
  mode: string;
  currency: string;
  amount: number;
  expires: number;
  session_status: string;
  payment_status: string;
  paid_event: boolean;
  charge_ok: boolean;
  intent: string | null;
  intent_status: string | null;
  intent_livemode: boolean | null;
  intent_currency: string | null;
  intent_amount: number | null;
  received: number | null;
  fee: number | null;
  intent_attempt: string | null;
};
export type PaymentEvent = {
  id: string;
  type: string;
  account: string;
  created: number;
  session: string;
  livemode: boolean;
  paid: boolean;
};
export type PaymentEventsProvider = {
  verify(raw: string, signature: string): Promise<unknown>;
  retrieve(event: PaymentEvent): Promise<PaymentReceipt | null>;
};
export const paymentEventTypes = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.expired",
  "checkout.session.async_payment_failed",
];
const headers = { "Cache-Control": "no-store" };
const reply = (status: number) =>
  Response.json({ received: status === 200 }, { status, headers });
/** Aucun JWT utilisateur : seule la signature Stripe authentifie ce point d'entrée. */
export function paymentEventsHandler(
  provider: PaymentEventsProvider,
  record: (receipt: PaymentReceipt) => Promise<void>,
  enabled: boolean,
) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== "POST") return reply(405);
    if (!enabled) return reply(503);
    const signature = req.headers.get("stripe-signature");
    if (!signature || signature.length > 4096) return reply(400);
    // Garder les octets reçus : aucune désérialisation/résérialisation avant la vérification SDK.
    const reader = req.body?.getReader();
    if (!reader) return reply(400);
    let raw = "", bytes = 0;
    const decoder = new TextDecoder("utf-8", { fatal: true });
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 262144) {
          await reader.cancel();
          return reply(413);
        }
        raw += decoder.decode(value, { stream: true });
      }
      raw += decoder.decode();
    } catch {
      return reply(400);
    } finally {
      reader.releaseLock();
    }
    let event: unknown;
    try {
      event = await provider.verify(raw, signature);
    } catch {
      return reply(400);
    }
    const e = event as {
      id?: unknown;
      type?: unknown;
      account?: unknown;
      created?: unknown;
      livemode?: unknown;
      data?: {
        object?: { id?: unknown; status?: unknown; payment_status?: unknown };
      };
    } | null;
    if (!e || typeof e.type !== "string") return reply(400);
    // Les autres familles d'événements et le mode live ne doivent jamais écrire dans Furrix DEV.
    if (!paymentEventTypes.includes(e.type) || e.livemode === true) {
      return reply(200);
    }
    if (
      e.livemode !== false || typeof e.id !== "string" ||
      !/^evt_[A-Za-z0-9]+$/.test(e.id) ||
      typeof e.account !== "string" || !/^acct_[A-Za-z0-9]+$/.test(e.account) ||
      typeof e.created !== "number" || !Number.isSafeInteger(e.created) ||
      typeof e.data?.object?.id !== "string" ||
      !/^cs_test_[A-Za-z0-9]+$/.test(e.data.object.id)
    ) return reply(400);
    try {
      const receipt = await provider.retrieve({
        id: e.id,
        type: e.type,
        account: e.account,
        created: e.created,
        session: e.data.object.id,
        livemode: false,
        paid: [
          "checkout.session.completed",
          "checkout.session.async_payment_succeeded",
        ].includes(e.type) &&
          e.data.object.status === "complete" &&
          e.data.object.payment_status === "paid",
      });
      if (receipt) await record(receipt);
      return reply(200);
    } catch {
      return reply(503);
    } // Stripe pourra rejouer ; ne jamais acquitter une écriture incertaine.
  };
}
