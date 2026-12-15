import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { admin, createAccount, createPet, type Account } from "./support/seed";
import { go, signIn } from "./support/app";

let owner: Account, finder: Account, alertId: string;
const run = Math.random().toString(36).slice(2, 6);
const petName = `Filou ${run}`;
const CITY = "Lambersart";

test.beforeAll(async () => {
  owner = await createAccount("perdu-proprio", `Nina ${run}`);
  finder = await createAccount("perdu-temoin", `Omar ${run}`);
  const pet = await createPet(owner, petName);
  alertId = randomUUID();
  const { error } = await owner.client.rpc("publish_lost_alert", {
    p_id: alertId, p_pet: pet, p_city: CITY, p_lat: 50.65, p_lng: 3.02,
    p_seen: new Date(Date.now() - 3 * 3600_000).toISOString(),
    p_description: "Chat roux fictif, collier bleu (fiche de test).", p_instructions: "Ne pas le poursuivre.", p_radius: 10,
  });
  if (error) throw error;
});

test("localisation refusée, recherche par commune, observation puis « retrouvé » après rechargement", async ({ browser }) => {
  // Le témoin refuse la localisation : aucune permission accordée au navigateur.
  const finderContext = await browser.newContext({ permissions: [] });
  await finderContext.addInitScript(() => {
    const deny = (_ok: unknown, fail?: (e: { code: number; message: string }) => void) =>
      fail?.({ code: 1, message: "User denied Geolocation" });
    Object.defineProperty(navigator, "geolocation", { value: { getCurrentPosition: deny, watchPosition: deny, clearWatch: () => {} } });
  });
  const f = await finderContext.newPage();
  await signIn(f, finder);

  // Refus de position pour « Mon secteur » : la cause est dite, rien n'est enregistré, la commune reste possible.
  await go(f, "#/animaux-perdus?vue=sector");
  await f.getByRole("button", { name: "Activer les alertes pour ma zone actuelle" }).click();
  await expect(f.getByText(/La localisation n’est pas autorisée/)).toBeVisible();
  const { data: sector } = await admin().from("lost_alert_subscriptions").select("user_id").eq("user_id", finder.id);
  expect(sector).toEqual([]);

  // Recherche par commune exacte : la fiche fictive apparaît.
  await go(f, "#/animaux-perdus");
  await f.getByLabel("Filtrer par commune exacte").fill(CITY);
  await f.getByRole("button", { name: "Filtrer" }).click();
  const card = f.locator("article.app-lost-card").filter({ hasText: petName });
  await expect(card).toBeVisible();
  await expect(card).toContainText("Recherché");
  await card.getByRole("button", { name: "Voir l’alerte" }).click();

  // Observation transmise au propriétaire.
  await f.getByLabel("Lieu ou secteur").fill("Parc du Canon d'Or");
  await f.getByLabel("Observation et précisions utiles").fill("Vu près du parc vers 18 h, il se cachait sous une voiture.");
  await f.getByRole("button", { name: "Date de l’observation" }).click();
  await f.locator(".fx-cal__day:not([disabled])").last().click();
  await f.locator(".fx-cal__hour:not([disabled])").first().click();
  await f.getByRole("button", { name: "Transmettre mon observation" }).click();
  await expect(f.getByText("Ton observation a été transmise au propriétaire.")).toBeVisible();

  // Le propriétaire voit l'observation et passe l'alerte à « retrouvé ».
  const o = await (await browser.newContext()).newPage();
  await signIn(o, owner);
  await go(o, `#/animaux-perdus?alerte=${alertId}`);
  await expect(o.getByText("Vu près du parc vers 18 h")).toBeVisible();
  await o.getByRole("button", { name: "Mon animal est retrouvé" }).click();
  await o.getByRole("button", { name: "Confirmer" }).click();
  await expect(o.getByText("Alerte marquée retrouvée.")).toBeVisible();

  const { data } = await admin().from("lost_pets").select("status").eq("id", alertId).single();
  expect(data!.status).toBe("found");
  // Après rechargement, le bon statut des deux côtés ; plus d'observation possible.
  for (const page of [o, f]) {
    await go(page, `#/animaux-perdus?alerte=${alertId}`);
    await page.reload();
    await expect(page.getByText("Retrouvé").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Transmettre mon observation" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Mon animal est retrouvé" })).toHaveCount(0);
  }
  await finderContext.close();
});
