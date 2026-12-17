import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { admin, createAccount, createPet, createProfessional, publishSlot, requestAppointment, type Account } from "./support/seed";
import { go, signIn } from "./support/app";

// Conversation de rendez-vous de 130 messages : au-delà des 50 premiers chargés.
let owner: Account, appointment: string;
const TOTAL = 130;

test.beforeAll(async () => {
  owner = await createAccount("histo-proprio", "Hélène Test");
  const pro = await createAccount("histo-pro", "Hugo Test");
  const pet = await createPet(owner, "Biscotte");
  await createProfessional(pro, "Cabinet Historique");
  const slot = await publishSlot(pro, 4, 10);
  appointment = await requestAppointment(owner, slot.id, pet, false);
  const rows = Array.from({ length: TOTAL }, (_, i) => ({
    appointment_id: appointment,
    sender_id: i % 2 ? pro.id : owner.id,
    text: i === 4 ? "Le carnet de santé est dans le sac bleu." : `Échange numéro ${i + 1}`,
    request_id: randomUUID(),
  }));
  const { error } = await admin().from("professional_messages").insert(rows);
  if (error) throw error;
});

test("longue conversation : messages précédents par pages et recherche dans tout l'historique @mobile", async ({ page }) => {
  await signIn(page, owner);
  await go(page, "#/services?vue=conversation&rendezvous=" + appointment);
  await expect(page.getByText(`Échange numéro ${TOTAL}`)).toBeVisible();
  await expect(page.getByText("Échange numéro 80", { exact: true })).toHaveCount(0);
  await expect(page.locator("[data-message]")).toHaveCount(50);

  // Recherche : absent des 50 derniers, trouvé après « Chercher dans toute la conversation ».
  await page.getByRole("button", { name: "Rechercher dans la conversation" }).click();
  const field = page.getByLabel("Rechercher dans la conversation");
  await field.fill("carnet");
  await expect(page.getByText("Aucun message chargé ne contient ce mot.")).toBeVisible();
  await field.press("Enter");
  await expect(page.locator("[data-message]")).toHaveCount(50);
  await page.getByRole("button", { name: "Chercher dans toute la conversation" }).click();
  await expect(page.locator("[data-message]")).toHaveCount(TOTAL);
  await expect(page.getByText("Résultat 1 sur 1.")).toBeVisible();
  await expect(page.locator('[aria-current="true"]')).toContainText("sac bleu");
  await expect(page.getByRole("button", { name: "Charger les messages précédents" })).toHaveCount(0);
});

test("messages précédents : un clic charge la page suivante, le fil reste dans l'ordre", async ({ page }) => {
  await signIn(page, owner);
  await go(page, "#/services?vue=conversation&rendezvous=" + appointment);
  await expect(page.locator("[data-message]")).toHaveCount(50);
  await page.getByRole("button", { name: "Charger les messages précédents" }).click();
  await expect(page.locator("[data-message]")).toHaveCount(100);
  await page.getByRole("button", { name: "Charger les messages précédents" }).click();
  await expect(page.locator("[data-message]")).toHaveCount(TOTAL);
  const texts = await page.locator("[data-message]").allInnerTexts();
  expect(texts[0]).toContain("Échange numéro 1");
  expect(texts[TOTAL - 1]).toContain(`Échange numéro ${TOTAL}`);
});
