import { expect, it } from 'vitest';
import { checkoutEnabled, paymentEventsConfigured } from '../../supabase/functions/sitting-checkout/readiness';
const dev = 'https://jemikzqgbpaivlujnfgl.supabase.co';
it('ouvre une route de recette uniquement avec les deux interrupteurs et le projet de test', () => {
 expect(checkoutEnabled('true', dev, 'sk_test_fictif', 'true')).toBe(true);
});
it.each([undefined, 'false', '', 'TRUE', '1'])('ferme la recette sans accord explicite : %s', recipe => {
 expect(checkoutEnabled('true', dev, 'sk_test_fictif', recipe)).toBe(false);
});
it.each([undefined, 'false', '', 'TRUE'])('ferme une route sans son propre interrupteur : %s', route => {
 expect(checkoutEnabled(route, dev, 'sk_test_fictif', 'true')).toBe(false);
});
it.each(['sk_live_fictif', 'rk_test_fictif', '', 'sk_test_avec espace'])('refuse les clés hors recette : %s', key => {
 expect(checkoutEnabled('true', dev, key, 'true')).toBe(false);
});
it.each(['https://other.supabase.co', dev + '/', dev + '.evil.test'])('refuse tout autre projet : %s', project => {
 expect(checkoutEnabled('true', project, 'sk_test_fictif', 'true')).toBe(false);
});
it('exige un récepteur ouvert avec une clé de signature configurée pour les nouveaux paiements', () => {
 expect(paymentEventsConfigured('true', 'whsec_fictif')).toBe(true);
 expect(paymentEventsConfigured('false', 'whsec_fictif')).toBe(false);
 expect(paymentEventsConfigured(undefined, 'whsec_fictif')).toBe(false);
 expect(paymentEventsConfigured('true', '')).toBe(false);
 expect(paymentEventsConfigured('true', 'sk_test_fictif')).toBe(false);
});
