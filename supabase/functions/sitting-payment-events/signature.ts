// SDK officiel uniquement côté serveur, version figée pour la vérification cryptographique.
// deno-lint-ignore no-import-prefix
import Stripe from "npm:stripe@23.2.0";
/** La tolérance de cinq minutes porte sur la livraison signée, pas sur l'âge de l'événement rejoué. */
export function stripeEventVerifier(key: string, secret: string) {
  const stripe = new Stripe(key, {
    httpClient: Stripe.createFetchHttpClient(),
  });
  return async (raw: string, signature: string): Promise<unknown> => {
    if (
      !/^sk_test_[A-Za-z0-9]+$/.test(key) ||
      !/^whsec_[A-Za-z0-9]+$/.test(secret)
    ) throw Error("test_configuration_required");
    return await stripe.webhooks.constructEventAsync(
      raw,
      signature,
      secret,
      300,
      Stripe.createSubtleCryptoProvider(),
    );
  };
}
