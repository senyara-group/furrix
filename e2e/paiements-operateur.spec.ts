import { expect, test } from "@playwright/test";
import { createAccount, createPaymentCase, localSql, type Account } from "./support/seed";
import { go, openAs } from "./support/app";

let owner: Account, sitter: Account, operator: Account, curious: Account, attempt: string;
test.beforeAll(async () => {
  owner = await createAccount("paie-proprio", "Prune Test");
  sitter = await createAccount("paie-gardien", "Gaston Test");
  operator = await createAccount("paie-equipe", "Équipe Test");
  curious = await createAccount("paie-curieux", "Curieux Test");
  ({ attempt } = await createPaymentCase(owner, sitter));
  localSql(`insert into public.sitting_payment_operators(user_id,active) values('${operator.id}',true);`);
});

test("espace de suivi des paiements : réservé, explicite et reprenable sans doublon", async ({ browser }) => {
  // Un compte ordinaire ne voit ni l'entrée, ni la liste, ni le dossier.
  const other = await openAs(browser, curious);
  await go(other, "#/compte");
  await expect(other.getByRole("heading", { name: "Mon compte" })).toBeVisible();
  await expect(other.getByText("Suivi des paiements")).toHaveCount(0);
  await go(other, `#/compte?vue=paiements&dossier=${attempt}`);
  await expect(other.getByText("Accès réservé")).toBeVisible();
  await expect(other.getByText("Retrait ou refus interrompu")).toHaveCount(0);

  // L'opérateur trouve le dossier, comprend le problème et ce que fera l'action.
  const team = await openAs(browser, operator);
  await go(team, "#/compte");
  await team.getByRole("link", { name: "Ouvrir le suivi des paiements" }).click();
  await team.locator(`a[href$="dossier=${attempt}"]`).click();
  await expect(team.getByText(/le traitement s’est coupé avant la fin/)).toBeVisible();
  await expect(team.getByText(/Retrait demandé par le propriétaire · non terminé/)).toBeVisible();
  await expect(team.getByText(/Si rien n’a été payé, il la ferme puis termine le retrait demandé par le propriétaire/)).toBeVisible();

  // Confirmation obligatoire. En local, le service de traitement est fermé (pas de clé Stripe de test) :
  // l'intervention ne reçoit pas de réponse exploitable et doit se reprendre avec la même référence.
  await team.getByRole("button", { name: "Terminer le retrait" }).click();
  await team.getByRole("button", { name: "Confirmer : terminer le retrait" }).click();
  await expect(team.getByText(/Service indisponible|Connexion interrompue/)).toBeVisible();
  const first = await team.evaluate((id) => localStorage.getItem(`furrix:payment-resolution:${id}`), attempt);
  expect(first).toMatch(/^[0-9a-f-]{36}$/);

  // Fermeture et réouverture : la reprise est proposée et garde la même référence.
  await team.reload();
  const sent: string[] = [];
  team.on("request", (r) => { if (r.url().includes("/functions/v1/sitting-payment-resolution") && r.method() === "POST") sent.push(JSON.parse(r.postData() ?? "{}").request_id); });
  await team.getByRole("button", { name: "Reprendre l’intervention" }).click();
  await expect(team.getByText(/Service indisponible|Connexion interrompue/)).toBeVisible();
  expect(sent).toEqual([first]);

  // Rien n'a été modifié par ces essais : ni la garde, ni la tentative, ni le retrait.
  expect(localSql(`select r.status||'/'||a.payment_state||'/'||c.result from public.sitting_payment_attempts a join public.sitting_requests r on r.id=a.sitting_id join public.sitting_checkout_cancellations c on c.attempt_id=a.id where a.id='${attempt}'`)).toBe("accepted/prepared/pending");
});
