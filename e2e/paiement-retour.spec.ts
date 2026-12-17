import { expect, test } from "@playwright/test";
import { createAccount, createPaymentCase, localSql, type Account } from "./support/seed";
import { go, openAs } from "./support/app";

let owner: Account, sitter: Account;
test.beforeAll(async () => {
  owner = await createAccount("retour-proprio", "Rose Test");
  sitter = await createAccount("retour-gardien", "Gus Test");
});

/** Ce que ferait la réception signée de Stripe, appliqué directement à la base locale (triggers ignorés pour ce seul essai). */
const confirmLate = (sitting: string, attempt: string) => localSql(`
  set session_replication_role = replica;
  update public.sitting_payment_attempts set payment_state='paid', payment_intent_id='pi_e2e${attempt.replaceAll("-", "")}', paid_at=now() where id='${attempt}';
  update public.sitting_requests set status='confirmed', paid_at=(select paid_at from public.sitting_payment_attempts where id='${attempt}') where id='${sitting}';
  set session_replication_role = origin;`);

test("retour de Stripe : « vérification en cours » sans échec ni second paiement, puis confirmation tardive", async ({ browser }) => {
  const { sitting, attempt } = await createPaymentCase(owner, sitter, { withdrawal: false });
  const page = await openAs(browser, owner);
  // Comme le clic « Ouvrir Stripe » : seul l'identifiant de la demande est retenu dans l'onglet.
  await page.evaluate((id) => sessionStorage.setItem("furrix:checkout-return", JSON.stringify({ id, at: Date.now() })), sitting);
  await go(page, "#/garde?vue=mes-gardes&paiement=retour");
  await expect(page.getByText("Paiement en cours de vérification")).toBeVisible();
  await expect(page.getByText(/échec|refusé/i)).toHaveCount(0);

  // La confirmation arrive pendant les relectures : le bandeau passe à « confirmé » sans action.
  confirmLate(sitting, attempt);
  await expect(page.getByText("Paiement confirmé")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/la garde de Recette paiement est réservée/)).toBeVisible();
});

// L’écran de paiement de recette n’est affiché que pour le projet Furrix DEV : son comportement
// « confirmation qui tarde » est couvert par les tests unitaires (paymentReturn.test.tsx).

test("retour « interrompu » : garde non confirmée, reprise de la même page proposée", async ({ browser }) => {
  const { sitting } = await createPaymentCase(owner, sitter, { withdrawal: false });
  const page = await openAs(browser, owner);
  await page.evaluate((id) => sessionStorage.setItem("furrix:checkout-return", JSON.stringify({ id, at: Date.now() })), sitting);
  await go(page, "#/garde?vue=mes-gardes&paiement=interrompu");
  await expect(page.getByText("Paiement non terminé")).toBeVisible();
  await expect(page.getByRole("link", { name: "Revenir au paiement" })).toHaveAttribute("href", `#/garde?vue=paiement&demande=${sitting}`);
});
