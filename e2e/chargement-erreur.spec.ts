import { expect, test } from "@playwright/test";
import { createAccount, type Account } from "./support/seed";
import { go, signIn } from "./support/app";

let account: Account;

test.beforeAll(async () => {
  account = await createAccount("chargement", "Lou Test");
});

test("une page qui ne charge pas affiche « Réessayer », puis s'ouvre au nouvel essai @mobile", async ({ page }) => {
  // Fichier de l'écran Aide injoignable (coupure réseau ou ancienne version supprimée du serveur).
  let blocked = true;
  await page.route(/\/src\/app\/tools\/Help\.tsx/, (route) => (blocked ? route.abort("failed") : route.continue()));
  await signIn(page, account);
  await go(page, "#/aide");
  await expect(page.getByText("Cette page n’a pas pu se charger")).toBeVisible();
  // Le reste de l'application reste utilisable : pas d'écran blanc.
  await expect(page.locator("#app-content")).toBeVisible();
  blocked = false;
  await page.getByRole("button", { name: "Réessayer" }).click();
  await expect(page.getByRole("heading", { name: "Comment faire ?" })).toBeVisible();
});
