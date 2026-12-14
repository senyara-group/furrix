import { expect, test, type Page } from "@playwright/test";
import { admin, createAccount, createPet, type Account } from "./support/seed";
import { go, signIn } from "./support/app";

let owner: Account, pet: string;
test.beforeAll(async () => {
  owner = await createAccount("photo", "Camille Test");
  pet = await createPet(owner, "Rex");
});

// Deux petites images PNG valides (1 × 1 px, couleurs différentes).
const png = (b64: string, name: string) => ({ name, mimeType: "image/png", buffer: Buffer.from(b64, "base64") });
const red = png("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "rouge.png");
const blue = png("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==", "bleu.png");

/** Toute écriture vers le stockage ou la fiche animal pendant le test. */
function watchWrites(page: Page) {
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" && r.method() !== "HEAD" && /\/storage\/v1\/object|\/rest\/v1\/pets/.test(r.url())) writes.push(r.method() + " " + r.url());
  });
  return writes;
}

async function storedPhotos() {
  const { data, error } = await admin().from("pets").select("photos").eq("id", pet).single();
  if (error) throw error;
  return (data.photos ?? []) as string[];
}

test("choisir, voir l'aperçu, remplacer, annuler : rien n'est envoyé @mobile", async ({ page }) => {
  await signIn(page, owner);
  await go(page, "#/animaux");
  const writes = watchWrites(page);
  await page.getByLabel("Photo de Rex").setInputFiles(red);
  const preview = page.getByRole("region", { name: "Nouvelle photo de Rex" });
  await expect(preview.getByRole("img", { name: "Aperçu de la nouvelle photo de Rex" })).toBeVisible();
  const first = await preview.getByRole("img").getAttribute("src");
  await page.getByLabel("Changer la photo de Rex").setInputFiles(blue);
  await expect.poll(() => preview.getByRole("img").getAttribute("src")).not.toBe(first);
  await preview.getByRole("button", { name: "Annuler" }).click();
  await expect(preview).toHaveCount(0);
  await expect(page.getByLabel("Photo de Rex")).toBeAttached();
  await page.waitForTimeout(500);
  expect(writes).toEqual([]);
  expect(await storedPhotos()).toEqual([]);
});

test("fichier trop lourd : message clair, l'écran reste utilisable @mobile", async ({ page }) => {
  await signIn(page, owner);
  await go(page, "#/animaux");
  const writes = watchWrites(page);
  await page.getByLabel("Photo de Rex").setInputFiles({ name: "enorme.jpg", mimeType: "image/jpeg", buffer: Buffer.alloc(31 * 1024 * 1024, 1) });
  await expect(page.getByRole("alert").filter({ hasText: "trop lourd" })).toBeVisible();
  await expect(page.getByText("Ce fichier est trop lourd pour être préparé (30 Mo maximum).")).toBeVisible();
  // Un mauvais format aussi.
  await page.getByLabel("Photo de Rex").setInputFiles({ name: "photo.heic", mimeType: "image/heic", buffer: Buffer.alloc(2048, 1) });
  await expect(page.getByText(/Format non pris en charge/)).toBeVisible();
  // Puis une bonne photo : le bouton de validation est visible et utilisable, même sur petit écran.
  await page.getByLabel("Photo de Rex").setInputFiles(red);
  const confirm = page.getByRole("button", { name: "Confirmer la photo" });
  await confirm.scrollIntoViewIfNeeded();
  await expect(confirm).toBeInViewport();
  await expect(confirm).toBeEnabled();
  const box = await confirm.boundingBox();
  const width = page.viewportSize()!.width;
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(writes).toEqual([]);
});

test("confirmer : la photo est enregistrée et reste après rechargement", async ({ page }) => {
  await signIn(page, owner);
  await go(page, "#/animaux");
  await page.getByLabel("Photo de Rex").setInputFiles(blue);
  await page.getByRole("button", { name: "Confirmer la photo" }).click();
  await expect(page.getByText("Photo enregistrée.")).toBeVisible();
  expect(await storedPhotos()).toHaveLength(1);
  await page.reload();
  await expect(page.getByRole("button", { name: "Remplacer la photo" }).or(page.getByText("Remplacer la photo"))).toBeVisible();
});

test("photo du gardien sur un écran de 320 px : aperçu, annulation sans envoi, puis enregistrement", async ({ browser }) => {
  const sitter = await createAccount("gardien-photo", "Gaby Test");
  const { error } = await sitter.client.rpc("save_sitter_offer", {
    p_kind: "particulier", p_bio: "Gardien fictif pour les tests.", p_city: "Lille", p_lat: 50.63, p_lng: 3.06,
    p_species: ["chien"], p_max_weight: null, p_outdoor: "jardin",
    p_services: [{ service: "visite", price_cents: 1500 }], p_active: true, p_weekdays: [1, 2, 3, 4, 5], p_capacity: 1, p_periods: [],
  });
  if (error) throw error;
  const context = await browser.newContext({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await signIn(page, sitter);
  await go(page, "#/garde?vue=profil");
  const writes = watchWrites(page);
  await page.getByLabel("Photo de ta fiche de gardien").setInputFiles(red);
  const preview = page.getByRole("region", { name: "Nouvelle photo de ta fiche" });
  await expect(preview.getByRole("img")).toBeVisible();
  await preview.getByRole("button", { name: "Annuler" }).click();
  await page.waitForTimeout(500);
  expect(writes).toEqual([]);
  await page.getByLabel("Photo de ta fiche de gardien").setInputFiles(blue);
  const confirm = page.getByRole("button", { name: "Confirmer la photo" });
  await confirm.scrollIntoViewIfNeeded();
  await expect(confirm).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/gardien-photo-320.png", fullPage: false });
  await confirm.click();
  await expect(page.getByText("Photo enregistrée : elle s’affiche sur ta fiche.")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("img", { name: "Ta photo de gardien" })).toBeVisible();
  await context.close();
});

test("téléphone : clavier ouvert, la barre d'onglets cède la place ; clavier fermé, elle revient @mobile", async ({ page, isMobile }) => {
  test.skip(!isMobile, "écran tactile seulement");
  await signIn(page, owner);
  await go(page, "#/compte");
  const tabbar = page.locator(".app-tabbar");
  await expect(tabbar).toBeVisible();
  const size = page.viewportSize()!;
  const field = page.getByRole("textbox").first();
  await field.focus();
  await expect(tabbar).toBeVisible(); // le focus seul n'est pas un clavier
  await page.setViewportSize({ width: size.width, height: Math.round(size.height * 0.6) }); // clavier ouvert
  await expect(tabbar).toBeHidden();
  await page.setViewportSize(size); // Retour Android : clavier fermé, le champ garde le focus
  await expect(field).toBeFocused();
  await expect(tabbar).toBeVisible();
});

test("téléphone : aucune carte d'animal ne déborde en largeur @mobile", async ({ page, isMobile }) => {
  test.skip(!isMobile, "téléphone seulement");
  await page.setViewportSize({ width: 320, height: 640 });
  await signIn(page, owner);
  await go(page, "#/animaux");
  await expect(page.locator(".pet-card").first()).toBeVisible();
  const overflow = await page.locator(".pet-card").evaluateAll((cards) => cards.map((c) => c.scrollWidth - c.clientWidth));
  expect(overflow.every((d) => d <= 1)).toBe(true);
});
