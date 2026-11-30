import { stripeEventVerifier } from "./signature.ts";
const secret = "whsec_fictif";
const verify = stripeEventVerifier("sk_test_fictif", secret);
async function signed(raw: string, timestamp = Math.floor(Date.now() / 1000)) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const result = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(timestamp + "." + raw),
  );
  return "t=" + timestamp + ",v1=" +
    [...new Uint8Array(result)].map((b) => b.toString(16).padStart(2, "0"))
      .join("");
}
async function rejected(fn: () => Promise<unknown>) {
  let failed = false;
  try {
    await fn();
  } catch {
    failed = true;
  }
  if (!failed) throw Error("Signature invalide acceptée");
}
Deno.test("SDK Stripe : corps UTF-8 brut signé accepté sans requête réseau", async () => {
  const raw = '{\n"id":"evt_Fictif","message":"Événement fictif"\n}';
  const event = await verify(raw, await signed(raw)) as { id: string };
  if (event.id !== "evt_Fictif") throw Error("Événement inattendu");
});
Deno.test("SDK Stripe : corps modifié, mauvaise signature et livraison ancienne refusés", async () => {
  const raw = '{"id":"evt_Fictif"}', signature = await signed(raw);
  await rejected(() => verify(raw + " ", signature));
  await rejected(() => verify(raw, "t=1,v1=0000"));
  await rejected(() => verify(raw, "signature absente"));
  await rejected(async () =>
    verify(raw, await signed(raw, Math.floor(Date.now() / 1000) - 301))
  );
});
Deno.test("SDK Stripe : rotation avec plusieurs signatures v1", async () => {
  const raw = '{"id":"evt_Fictif"}';
  await verify(raw, (await signed(raw)) + ",v1=" + "0".repeat(64));
});
