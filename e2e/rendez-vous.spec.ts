import { expect, test, type Page } from "@playwright/test";
import { createAccount, createPet, createProfessional, publishSlot, type Account } from "./support/seed";
import { choose, go, openAs } from "./support/app";

let owner: Account, pro: Account, pet: string;

test.beforeAll(async () => {
  owner = await createAccount("proprio", "Alice Test");
  pro = await createAccount("pro", "Paul Test");
  pet = await createPet(owner, "Rex");
  await createProfessional(pro, "Cabinet Test");
});

const label = (iso: string) =>
  new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Paris" }).format(new Date(iso));

/** Côté propriétaire : choisir le créneau sur la fiche du pro et envoyer la demande. */
async function requestFromProfile(page: Page, slot: string, share: boolean) {
  await go(page, `#/services?professionnel=${pro.id}`);
  await page.locator(`a[href*="creneau=${slot}"]`).click();
  await choose(page, "Ton animal", "Rex");
  await choose(page, "Prestation", /Consultation/);
  await page.getByLabel("Ton message", { exact: false }).fill("Bonjour, première visite.");
  if (share) await page.getByText("Partager le nom, l’espèce").click();
  await page.getByRole("button", { name: "Envoyer la demande" }).click();
  await expect(page.getByText("Demande envoyée").first()).toBeVisible();
  return new URL(page.url()).hash.match(/rendezvous=([0-9a-f-]+)/)?.[1] ?? "";
}

test("demande → nouvel horaire → acceptation, identique des deux côtés après rechargement", async ({ browser }) => {
  const first = await publishSlot(pro, 3, 10);
  const other = await publishSlot(pro, 3, 15);
  const ownerPage = await openAs(browser, owner);
  const id = await requestFromProfile(ownerPage, first.id, true);
  expect(id).not.toBe("");

  // Côté pro : la demande arrive dans « À traiter », il propose un autre horaire depuis le détail.
  const proPage = await openAs(browser, pro);
  await go(proPage, "#/services?vue=demandes");
  const card = proPage.getByRole("article", { name: "Consultation · Alice Test" });
  await expect(card).toContainText("Rex");
  await card.getByRole("link", { name: "Proposer un autre créneau" }).click();
  await choose(proPage, "Autre créneau", label(other.starts) + " → " + new Intl.DateTimeFormat("fr-FR", { timeStyle: "short", timeZone: "Europe/Paris" }).format(new Date(other.ends)));
  await proPage.getByRole("button", { name: "Proposer cet autre créneau" }).click();
  await expect(proPage.getByText("Autre créneau proposé")).toBeVisible();

  // Côté propriétaire : le nouvel horaire s'affiche, il l'accepte.
  // Le détail ouvert ne se met pas à jour seul : le propriétaire repasse par sa liste.
  await go(ownerPage, "#/services?vue=rendez-vous");
  await ownerPage.getByRole("link", { name: "Voir le rendez-vous" }).click();
  await expect(ownerPage.getByText("Autre créneau proposé")).toBeVisible();
  await expect(ownerPage.getByText(label(other.starts))).toBeVisible();
  await ownerPage.getByRole("button", { name: "Accepter ce nouveau créneau" }).click();
  await expect(ownerPage.getByText("Rendez-vous confirmé")).toBeVisible();

  // Même horaire et même statut des deux côtés, après rechargement.
  for (const page of [ownerPage, proPage]) {
    await go(page, `#/services?vue=rendez-vous&rendezvous=${id}`);
    await page.reload();
    await expect(page.getByText("Rendez-vous confirmé")).toBeVisible();
    await expect(page.getByText(label(other.starts))).toBeVisible();
    await expect(page.getByText(label(first.starts))).toHaveCount(0);
  }
});

/** Carte d'une demande reçue, repérée par son horaire (plusieurs demandes du même propriétaire). */
const received = (page: Page, iso: string) =>
  page.getByRole("article", { name: "Consultation · Alice Test" }).filter({ hasText: label(iso) });

const dayOf = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date(iso));

test("refus sans partage et annulation avec partage, sur des demandes séparées", async ({ browser }) => {
  const a = await publishSlot(pro, 4, 9);
  const b = await publishSlot(pro, 4, 14);
  const ownerPage = await openAs(browser, owner);
  const declined = await requestFromProfile(ownerPage, a.id, false);
  const cancelled = await requestFromProfile(ownerPage, b.id, true);

  const proPage = await openAs(browser, pro);
  await go(proPage, "#/services?vue=demandes");
  // Sans partage, le pro ne voit pas l'animal ; avec partage, il le voit.
  await expect(received(proPage, a.starts)).toContainText("Informations non partagées");
  await expect(received(proPage, b.starts)).toContainText("Rex · chien · Beagle · 3 ans");

  await received(proPage, a.starts).getByRole("button", { name: "Refuser" }).click();
  await received(proPage, a.starts).getByRole("button", { name: "Oui, refuser" }).click();
  await expect(proPage.getByText("Demande de Alice Test refusée.")).toBeVisible();

  await received(proPage, b.starts).getByRole("button", { name: "Accepter" }).click();
  await expect(proPage.getByText("Rendez-vous confirmé avec Alice Test.")).toBeVisible();
  await go(proPage, "#/services?vue=demandes&onglet=a-venir");
  await received(proPage, b.starts).getByRole("button", { name: "Annuler le rendez-vous" }).click();
  await received(proPage, b.starts).getByLabel("Motif d’annulation").fill("Fermeture exceptionnelle.");
  await received(proPage, b.starts).getByRole("button", { name: "Oui, annuler" }).click();
  await expect(proPage.getByText("Rendez-vous avec Alice Test annulé.")).toBeVisible();

  for (const page of [ownerPage, proPage]) {
    await go(page, `#/services?vue=rendez-vous&rendezvous=${declined}`);
    await page.reload();
    await expect(page.getByText("Demande refusée")).toBeVisible();
    await go(page, `#/services?vue=rendez-vous&rendezvous=${cancelled}`);
    await page.reload();
    await expect(page.getByText("Rendez-vous annulé")).toBeVisible();
    await expect(page.getByText("Fermeture exceptionnelle.")).toBeVisible();
  }
  await expect(ownerPage.getByText("Annulé par l’établissement.", { exact: false })).toBeVisible();
});

test("le retour depuis la conversation ramène au bon onglet et au bon jour", async ({ browser }) => {
  const slot = await publishSlot(pro, 5, 11);
  const ownerPage = await openAs(browser, owner);
  await requestFromProfile(ownerPage, slot.id, true);
  const proPage = await openAs(browser, pro);
  await go(proPage, "#/services?vue=demandes");
  await received(proPage, slot.starts).getByRole("button", { name: "Accepter" }).click();
  await expect(proPage.getByText("Rendez-vous confirmé avec Alice Test.")).toBeVisible();

  // Onglet « À venir » → conversation → retour : même onglet.
  await go(proPage, "#/services?vue=demandes&onglet=a-venir");
  await received(proPage, slot.starts).getByRole("link", { name: /conversation/ }).click();
  await expect(proPage.getByRole("heading", { name: "Conversation" })).toBeVisible();
  await proPage.getByRole("button", { name: "Demandes reçues" }).click();
  await expect(proPage).toHaveURL(/vue=demandes&onglet=a-venir/);
  await expect(received(proPage, slot.starts)).toBeVisible();

  // Agenda du jour → conversation → retour : même jour.
  const day = dayOf(slot.starts);
  await go(proPage, `#/services?vue=agenda&date=${day}`);
  await proPage.getByRole("link", { name: /conversation/i }).first().click();
  await expect(proPage.getByRole("heading", { name: "Conversation" })).toBeVisible();
  await proPage.getByRole("button", { name: "Agenda" }).click();
  await expect(proPage).toHaveURL(new RegExp(`vue=agenda.*date=${day}`));

  // Détail ouvert depuis l'agenda → conversation → retour au détail → retour à l'agenda du même jour.
  await proPage.getByRole("link", { name: /détail/i }).first().click();
  await proPage.getByRole("link", { name: /Écrire au propriétaire|Voir la conversation/ }).click();
  await proPage.getByRole("button", { name: "Retour à la demande" }).click();
  await expect(proPage).toHaveURL(new RegExp(`vue=rendez-vous.*depuis=agenda.*date=${day}`));
  await proPage.locator(".fx-pagehead, header").getByRole("button", { name: "Agenda" }).first().click();
  await expect(proPage).toHaveURL(new RegExp(`vue=agenda.*date=${day}`));
});

test("deux demandes le même jour : seule celle traitée change", async ({ browser }) => {
  const morning = await publishSlot(pro, 6, 9);
  const noon = await publishSlot(pro, 6, 12);
  const later = await publishSlot(pro, 6, 16);
  const ownerPage = await openAs(browser, owner);
  const first = await requestFromProfile(ownerPage, morning.id, true);
  const second = await requestFromProfile(ownerPage, noon.id, true);

  const proPage = await openAs(browser, pro);
  await go(proPage, "#/services?vue=demandes");
  await received(proPage, noon.starts).getByRole("link", { name: "Proposer un autre créneau" }).click();
  await choose(proPage, "Autre créneau", new RegExp(label(later.starts).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  await proPage.getByRole("button", { name: "Proposer cet autre créneau" }).click();
  await expect(proPage.getByText("Autre créneau proposé")).toBeVisible();

  for (const page of [ownerPage, proPage]) {
    await go(page, `#/services?vue=rendez-vous&rendezvous=${first}`);
    await page.reload();
    await expect(page.getByText(label(morning.starts))).toBeVisible();
    await expect(page.getByText(/Demande envoyée|À traiter/).first()).toBeVisible();
    await go(page, `#/services?vue=rendez-vous&rendezvous=${second}`);
    await page.reload();
    await expect(page.getByText("Autre créneau proposé")).toBeVisible();
    await expect(page.getByText(label(later.starts))).toBeVisible();
  }
});
