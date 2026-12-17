import { expect, test, type Page } from "@playwright/test";
import { admin, createAccount, type Account } from "./support/seed";
import { choose, go, openAs } from "./support/app";

// Profil professionnel (création puis modification par l'écran) et recherche de professionnels.
let pro: Account, owner: Account;
const NAME = "Clinique des Tests " + Date.now().toString(36);

test.beforeAll(async () => {
  pro = await createAccount("pro-profil", "Pauline Test");
  owner = await createAccount("pro-cherche", "Olivier Test");
});

/** Service public des communes simulé : aucun appel réseau sortant pendant les parcours. */
async function fakeCities(page: Page) {
  await page.route("https://geo.api.gouv.fr/communes**", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify([{ nom: "Roubaix", codesPostaux: ["59100"], codeDepartement: "59", centre: { coordinates: [3.18, 50.69] } }]),
  }));
}
async function pickCity(page: Page, label: string) {
  await page.getByLabel(label).fill("Roubaix");
  await page.getByRole("listbox", { name: "Villes proposées" }).getByRole("option", { name: /Roubaix/ }).first().click();
}
async function services() {
  const { data } = await admin().from("professional_profiles").select("name, city, active, services").eq("user_id", pro.id).single();
  return data as { name: string; city: string; active: boolean; services: { id: string; name: string; price_cents: number | null; unit: string }[] };
}

test("création du profil pro, prestations dupliquées puis modifiées : identifiants stables @mobile", async ({ browser }) => {
  const page = await openAs(browser, pro);
  await fakeCities(page);
  await go(page, "#/services?vue=profil");
  await page.getByLabel("Nom de l’établissement ou de l’activité").fill(NAME);
  await choose(page, "Catégorie", "Vétérinaire");
  await page.getByLabel("Présentation").fill("Cabinet créé par un parcours de test.");
  await page.getByRole("group", { name: "Animaux accueillis" }).getByText("Chiens").click();
  await pickCity(page, "Ville ou commune");
  await expect(page.getByText("Secteur confirmé.")).toBeVisible();
  await page.getByLabel("Prestation 1", { exact: true }).fill("Consultation");
  await page.getByLabel("Tarif 1 (€) (facultatif)", { exact: true }).fill("45");
  await page.getByRole("button", { name: "Dupliquer la prestation 1" }).click();
  await page.getByLabel("Prestation 2", { exact: true }).fill("Vaccin");
  await page.getByLabel("Tarif 2 (€) (facultatif)", { exact: true }).fill("30");
  // Nouveau profil en pause par défaut : il est publié explicitement.
  await page.getByLabel("Visibilité du profil professionnel").getByText("Visible dans l’annuaire").click();
  await page.getByRole("button", { name: "Enregistrer mon activité" }).click();
  await expect.poll(async () => (await services())?.active).toBe(true);

  const first = await services();
  expect(first).toMatchObject({ name: NAME, city: "Roubaix", active: true });
  expect(first.services.map((s) => [s.name, s.price_cents])).toEqual([["Consultation", 4500], ["Vaccin", 3000]]);
  expect(new Set(first.services.map((s) => s.id)).size).toBe(2);

  // Modification après rechargement : renommer garde l'identifiant ; un doublon de nom est refusé.
  await page.reload();
  await expect(page.getByLabel("Prestation 2", { exact: true })).toHaveValue("Vaccin");
  await page.getByLabel("Prestation 2", { exact: true }).fill("Consultation");
  await page.getByRole("button", { name: "Enregistrer mon activité" }).click();
  await expect(page.getByText("Ce nom est déjà utilisé par une autre prestation.", { exact: false }).first()).toBeVisible();
  await page.getByLabel("Prestation 2", { exact: true }).fill("Vaccination annuelle");
  await page.getByRole("button", { name: "Enregistrer mon activité" }).click();
  await expect.poll(async () => (await services()).services.map((s) => s.name)).toEqual(["Consultation", "Vaccination annuelle"]);
  const second = await services();
  expect(second.services.map((s) => s.id)).toEqual(first.services.map((s) => s.id));
});

test("recherche : par ville, filtre par nom, puis autour de ma position", async ({ browser }) => {
  const context = await browser.newContext({ geolocation: { latitude: 50.69, longitude: 3.18 }, permissions: ["geolocation"] });
  const page = await context.newPage();
  const { signIn } = await import("./support/app");
  await signIn(page, owner);
  await fakeCities(page);
  await go(page, "#/services");
  await pickCity(page, "Ville ou code postal");
  const results = page.getByRole("region", { name: "Résultats" });
  await expect(results.getByText(NAME).first()).toBeVisible();

  // Filtre par nom : un nom absent vide la liste, le bon nom la retrouve.
  await page.getByLabel("Nom de l’établissement ou du service").fill("zzz-introuvable");
  await expect(results.getByText(NAME)).toHaveCount(0);
  await page.getByLabel("Nom de l’établissement ou du service").fill("clinique des tests");
  await expect(results.getByText(NAME).first()).toBeVisible();

  // La fiche s'ouvre depuis le résultat et montre les prestations.
  await results.getByText(NAME).first().click();
  await expect(page.getByText("Vaccination annuelle").first()).toBeVisible();

  // Position (permission accordée au navigateur de test) : mêmes résultats autour de soi.
  await go(page, "#/services");
  await page.getByRole("button", { name: "Utiliser ma position" }).click();
  await expect(page.getByRole("region", { name: "Résultats" }).getByText(NAME).first()).toBeVisible();
  await context.close();
});

test("profil masqué : il disparaît de la recherche", async ({ browser }) => {
  const page = await openAs(browser, pro);
  await go(page, "#/services?vue=profil");
  await page.getByLabel("Visibilité du profil professionnel").getByText("En pause").click();
  await page.getByRole("button", { name: "Enregistrer mon activité" }).click();
  await expect.poll(async () => (await services())?.active).toBe(false);
  const search = await openAs(browser, owner);
  await fakeCities(search);
  await go(search, "#/services");
  await pickCity(search, "Ville ou code postal");
  await expect(search.getByRole("region", { name: "Résultats" })).toBeVisible();
  await expect(search.getByText(NAME)).toHaveCount(0);
});
