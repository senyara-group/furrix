import { expect, test, type Page, type Route } from "@playwright/test";
import { admin, createAccount, createProfessional, type Account } from "./support/seed";
import { choose, go, openAs } from "./support/app";

let pro: Account;
test.beforeAll(async () => {
  pro = await createAccount("pro-lot", "Paula Test");
  await createProfessional(pro, "Cabinet Lot");
});

const PUBLISH = "**/rest/v1/rpc/publish_professional_slot";
const paris = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(d);
const inDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };

/** Créneaux réellement publiés ce jour-là, lus directement en base (la vérité, pas l'écran). */
async function published(day: Date) {
  const key = paris(day);
  const { data, error } = await admin().from("professional_slots")
    .select("id,starts_at").eq("professional_id", pro.id).eq("active", true).order("starts_at");
  if (error) throw error;
  return (data ?? []).filter((s) => paris(new Date(s.starts_at)) === key);
}

async function prepare(page: Page, day: Date, start: string, end: string, minutes = "30") {
  await go(page, "#/services?vue=creneaux");
  await page.getByRole("button", { name: "Jour" }).click();
  const name = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" }).format(day);
  const dayButton = page.getByRole("button", { name, exact: true });
  if (!(await dayButton.isVisible())) await page.getByRole("button", { name: "Mois suivant" }).click();
  await dayButton.click();
  await choose(page, "Début", start);
  await choose(page, "Fin", end);
  await page.getByLabel("Durée de chaque créneau (minutes)").fill(minutes);
  await page.getByRole("button", { name: /Préparer/ }).click();
}

test("un double clic sur « Publier » ne crée aucun doublon", async ({ browser }) => {
  const page = await openAs(browser, pro);
  const day = inDays(8);
  await prepare(page, day, "09:00", "11:00");
  await page.getByRole("button", { name: "Publier 4 créneaux" }).dblclick();
  await expect(page.getByText("4 publiés, 0 à vérifier, 0 refusé, 0 non envoyé.")).toBeVisible();
  expect(await published(day)).toHaveLength(4);
});

test("réponse perdue pendant l'envoi : « À vérifier », puis la reprise publie sans doublon", async ({ browser }) => {
  const page = await openAs(browser, pro);
  const day = inDays(9);
  await prepare(page, day, "14:00", "16:00");
  let n = 0;
  // La 2ᵉ et la 3ᵉ requête arrivent au serveur, mais la réponse est coupée.
  await page.route(PUBLISH, async (route: Route) => {
    n++;
    if (n === 2 || n === 3) { await route.fetch(); return route.abort("connectionreset"); }
    return route.continue();
  });
  await page.getByRole("button", { name: "Publier 4 créneaux" }).click();
  await expect(page.getByText("2 publiés, 2 à vérifier, 0 refusé, 0 non envoyé.")).toBeVisible();
  expect(await published(day)).toHaveLength(4);
  await page.unroute(PUBLISH);
  await page.getByRole("button", { name: "Reprendre la publication (2)" }).click();
  await expect(page.getByText("4 publiés, 0 à vérifier, 0 refusé, 0 non envoyé.")).toBeVisible();
  expect(await published(day)).toHaveLength(4);
});

test("coupure réseau en plein lot : rien de perdu, la reprise complète le lot", async ({ browser }) => {
  const page = await openAs(browser, pro);
  const day = inDays(10);
  await prepare(page, day, "09:00", "11:00");
  let n = 0;
  await page.route(PUBLISH, async (route: Route) => {
    n++;
    if (n === 2) await page.context().setOffline(true);
    return n >= 2 ? route.abort("internetdisconnected") : route.continue();
  });
  await page.getByRole("button", { name: "Publier 4 créneaux" }).click();
  await expect(page.getByText(/1 publié, 3 à vérifier/)).toBeVisible();
  expect(await published(day)).toHaveLength(1);
  await page.unroute(PUBLISH);
  await page.context().setOffline(false);
  await page.getByRole("button", { name: "Reprendre la publication (3)" }).click();
  await expect(page.getByText("4 publiés, 0 à vérifier, 0 refusé, 0 non envoyé.")).toBeVisible();
  expect(await published(day)).toHaveLength(4);
});

test("rechargement pendant l'envoi : la liste publiée reste juste et un nouveau lot ne double rien", async ({ browser }) => {
  const page = await openAs(browser, pro);
  const day = inDays(11);
  await prepare(page, day, "09:00", "11:00");
  let n = 0;
  // Pendant la 3ᵉ requête, l'appli est rechargée : cette requête n'atteint jamais le serveur.
  await page.route(PUBLISH, async (route: Route) => {
    n++;
    if (n < 3) return route.continue();
    await route.abort("aborted");
  });
  await page.getByRole("button", { name: "Publier 4 créneaux" }).click();
  await expect.poll(() => n).toBeGreaterThanOrEqual(3);
  await page.unroute(PUBLISH);
  await page.reload();
  const before = await published(day);
  expect(before).toHaveLength(2);
  // À la reprise, le même lot est préparé à nouveau : les deux déjà publiés sont refusés, les deux autres partent.
  await prepare(page, day, "09:00", "11:00");
  await page.getByRole("button", { name: "Publier 4 créneaux" }).click();
  await expect(page.getByText("2 publiés, 0 à vérifier, 2 refusés, 0 non envoyé.")).toBeVisible();
  const after = await published(day);
  expect(after).toHaveLength(4);
  expect(new Set(after.map((s) => s.starts_at)).size).toBe(4);
});
