import { expect, test, type Page } from "@playwright/test";
import { createAccount, createPet, createSitter, requestSitting, type Account } from "./support/seed";
import { go, openAs } from "./support/app";

// Demande de garde, acceptation et refus (sans paiement : on s'arrête avant l'étape « Payer »), et notifications.
let owner: Account, sitter: Account;

test.beforeAll(async () => {
  owner = await createAccount("garde-proprio", "Camille Test");
  sitter = await createAccount("garde-gardien", "Gaspard Test");
  await createPet(owner, "Pistache");
  await createSitter(sitter);
});

/** Choix d'un jour puis d'une heure dans le calendrier du design system. */
async function pickSlot(page: Page, label: string, day: Date, hour: string) {
  await page.getByRole("button", { name: label }).click();
  const name = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" }).format(day);
  const dayButton = page.getByRole("dialog", { name: `${label} : jour` }).getByRole("button", { name, exact: true });
  for (let i = 0; i < 3 && !(await dayButton.isVisible()); i++) await page.getByRole("button", { name: "Mois suivant" }).click();
  await dayButton.click();
  await page.getByRole("dialog", { name: `${label} : heure` }).getByRole("button", { name: hour, exact: true }).click();
}

test("demande depuis la fiche → reçue par le gardien → acceptée : le propriétaire voit l'étape de paiement @mobile", async ({ browser }) => {
  const ownerPage = await openAs(browser, owner);
  await go(ownerPage, `#/garde?vue=fiche&gardien=${sitter.id}`);
  await ownerPage.getByRole("button", { name: "Demander une garde" }).click();
  await expect(ownerPage.getByRole("button", { name: "Envoyer la demande" })).toBeVisible();
  const start = new Date(); start.setDate(start.getDate() + 10);
  const end = new Date(start); end.setDate(end.getDate() + 2);
  await pickSlot(ownerPage, "Début de la garde", start, "10:00");
  await pickSlot(ownerPage, "Fin de la garde", end, "18:00");
  await ownerPage.getByLabel("Message à Gaspard").fill("Pistache adore les balades.");
  await expect(ownerPage.getByText("Aucun paiement maintenant")).toBeVisible();
  await ownerPage.getByRole("button", { name: "Envoyer la demande" }).click();
  await expect(ownerPage.getByText("Demande envoyée").first()).toBeVisible();
  const id = new URL(ownerPage.url()).hash.match(/demande=([0-9a-f-]+)/)?.[1] ?? "";
  expect(id).not.toBe("");

  // Gardien : la notification arrive, elle mène à la demande.
  const sitterPage = await openAs(browser, sitter);
  await go(sitterPage, "#/notifications");
  const card = sitterPage.getByRole("article").or(sitterPage.locator(".fx-card")).filter({ hasText: "Non lue · Garde" }).first();
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Consulter" }).click();
  await expect(sitterPage.getByText("Demande de garde reçue").first()).toBeVisible();
  await expect(sitterPage.getByText("« Pistache adore les balades. »")).toBeVisible();
  await sitterPage.getByRole("button", { name: "Accepter" }).click();
  await expect(sitterPage.getByText(/Demande acceptée|En attente du paiement|attend le paiement/i).first()).toBeVisible();

  // Propriétaire : la demande acceptée attend le paiement ; on s'arrête là (aucun paiement en test).
  await go(ownerPage, `#/garde?vue=suivi&demande=${id}`);
  await ownerPage.reload();
  await expect(ownerPage.getByText(/accept/i).first()).toBeVisible();
  await expect(ownerPage.getByText("Demande envoyée")).toHaveCount(0);
});

/** Une seule demande active par propriétaire et gardien : chaque test a son propriétaire. */
async function freshOwner(label: string) {
  const account = await createAccount(label, "Camille Test");
  return { account, pet: await createPet(account, "Pistache") };
}

test("refus par le gardien, avec confirmation : le propriétaire voit le refus", async ({ browser }) => {
  const other = await freshOwner("garde-refus");
  const id = await requestSitting(other.account, sitter.id, other.pet, 20);
  const sitterPage = await openAs(browser, sitter);
  await go(sitterPage, `#/garde?vue=suivi&demande=${id}`);
  await sitterPage.getByRole("button", { name: "Refuser" }).click();
  // Une confirmation évite un refus par erreur ; « Garder la demande » annule.
  await sitterPage.getByRole("button", { name: "Garder la demande" }).click();
  await expect(sitterPage.getByRole("button", { name: "Accepter" })).toBeVisible();
  await sitterPage.getByRole("button", { name: "Refuser" }).click();
  await sitterPage.getByRole("button", { name: "Oui, refuser" }).click();
  await expect(sitterPage.getByText("Demande refusée").first()).toBeVisible();

  const ownerPage = await openAs(browser, other.account);
  await go(ownerPage, `#/garde?vue=suivi&demande=${id}`);
  await expect(ownerPage.getByRole("heading", { name: "Gaspard Test ne peut pas garder Pistache" })).toBeVisible();
  await expect(ownerPage.getByRole("button", { name: /Payer/ })).toHaveCount(0);
});

test("notifications : non lues signalées, « Tout marquer comme lu » vide le compteur", async ({ browser }) => {
  const other = await freshOwner("garde-notif");
  await requestSitting(other.account, sitter.id, other.pet, 30);
  const sitterPage = await openAs(browser, sitter);
  await go(sitterPage, "#/notifications");
  await expect(sitterPage.getByText(/Non lue/).first()).toBeVisible();
  await sitterPage.getByRole("button", { name: "Tout marquer comme lu" }).click();
  await expect(sitterPage.getByText(/Non lue/)).toHaveCount(0);
  await expect(sitterPage.getByRole("button", { name: "Tout marquer comme lu" })).toBeDisabled();
  await sitterPage.reload();
  await expect(sitterPage.getByText(/Lue · Garde/).first()).toBeVisible();
  await expect(sitterPage.getByText(/Non lue/)).toHaveCount(0);
});
