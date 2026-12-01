/** Recette uniquement : aucun défaut d’ouverture et aucune clé de production acceptée. */
export function checkoutEnabled(
  requested: string | undefined,
  project: string,
  key: string,
  recipe: string | undefined = undefined,
): boolean {
  return recipe === "true" && requested === "true" &&
    project === "https://jemikzqgbpaivlujnfgl.supabase.co" &&
    /^sk_test_[A-Za-z0-9]+$/.test(key);
}

/** Les nouveaux paiements exigent un récepteur signé configuré ; pas les opérations de clôture. */
export function paymentEventsConfigured(enabled: string | undefined, secret: string): boolean {
  return enabled === "true" && /^whsec_[A-Za-z0-9]+$/.test(secret);
}
