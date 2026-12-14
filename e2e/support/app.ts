import { expect, type Browser, type Page } from "@playwright/test";
import type { Account } from "./seed";

/** Connexion par l'écran réel, dans un contexte de navigateur séparé par compte. */
export async function signIn(page: Page, account: Account) {
  await page.goto("/#/auth/login");
  await page.getByLabel("Ton e-mail").fill(account.email);
  await page.getByLabel("Mot de passe").fill(account.password);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByRole("button", { name: "Se connecter" })).toHaveCount(0);
}

export async function openAs(browser: Browser, account: Account) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, account);
  return page;
}

/** Navigation par l'adresse, comme un lien partagé ou un rechargement. */
export async function go(page: Page, hash: string) {
  await page.goto("/" + hash);
}

/** Liste déroulante du design system (bouton « combobox » + liste d'options). */
export async function choose(page: Page, label: string, option: string | RegExp) {
  await page.getByRole("combobox", { name: label }).click();
  await page.getByRole("option", { name: option }).click();
}
