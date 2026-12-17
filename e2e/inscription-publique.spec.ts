import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { admin } from "./support/seed";

// Application construite SANS bêta privée (projet « inscription », port 5175) : inscription ouverte,
// conditions d'utilisation et confidentialité acceptées à l'inscription, puis exigées à chaque nouvelle version.
// La base (comme DEV) reste en bêta privée : une règle serveur réserve la lecture aux membres de la bêta.
// Pour tester l'inscription ouverte, le compte reçoit ce droit, comme le ferait l'ouverture du service côté serveur.
async function openServerFor(userId: string) {
  const root = admin();
  const granted = await root.rpc("grant_private_beta_access", { p_user: userId });
  if (granted.error) throw granted.error;
  const accepted = await root.from("private_beta_members").update({ accepted_at: new Date().toISOString(), notice_version: "2026-11-17", declared_adult: true }).eq("user_id", userId);
  if (accepted.error) throw accepted.error;
}

const password = () => "Mdp-" + randomBytes(9).toString("base64url") + "7a";
const email = (label: string) => `e2e-${label}-${randomBytes(4).toString("hex")}@example.test`;

test("inscription : trois déclarations obligatoires, conditions tracées côté serveur", async ({ page }) => {
  const address = email("inscription"), secret = password();
  await page.goto("/#/auth/login");
  await page.getByRole("button", { name: "Créer un compte" }).click();
  await expect(page.getByRole("link", { name: "conditions d’utilisation", exact: true })).toHaveAttribute("href", "https://furrix.fr/conditions");
  await page.getByLabel("Ton e-mail").fill(address);
  await page.getByLabel("Mot de passe", { exact: true }).fill(secret);
  await page.getByLabel("Confirmer le mot de passe").fill(secret);

  // Sans les cases : refus, aucun compte créé.
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await expect(page.getByText(/Accepte les conditions d’utilisation pour continuer/)).toBeVisible();
  await page.getByRole("checkbox", { name: "Je déclare avoir au moins 18 ans." }).check();
  await page.getByRole("checkbox", { name: /J’accepte les/ }).check();
  await page.getByRole("checkbox", { name: /J’ai pris connaissance/ }).check();
  await page.getByRole("button", { name: "Créer mon compte" }).click();

  // Base e2e sans confirmation d'e-mail : le compte est créé et connecté.
  await expect(page.getByText(/Si cette adresse peut être inscrite/)).toBeVisible();
  let user: { id: string } | undefined;
  await expect.poll(async () => {
    user = (await admin().auth.admin.listUsers({ perPage: 1000 })).data.users.find((u) => u.email === address);
    return !!user;
  }).toBe(true);
  // Service ouvert : l'espace s'ouvre sans redemander les conditions déjà acceptées à l'inscription.
  await openServerFor(user!.id);
  await page.reload();
  await expect(page.getByRole("button", { name: "Ouvrir le menu du compte" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Avant de continuer." })).toHaveCount(0);
  const consent = await admin().from("registration_consents").select("terms_version, privacy_version, declared_adult").eq("user_id", user!.id).single();
  expect(consent.data).toMatchObject({ terms_version: "e2e-1", privacy_version: "e2e-1", declared_adult: true });
});

test("compte sans acceptation des conditions : « Avant de continuer » bloque l'accès jusqu'aux trois cases", async ({ page }) => {
  const address = email("sans-conditions"), secret = password();
  const created = await admin().auth.admin.createUser({ email: address, password: secret, email_confirm: true });
  if (created.error) throw created.error;
  await openServerFor(created.data.user.id);
  await page.goto("/#/auth/login");
  await page.getByLabel("Ton e-mail").fill(address);
  await page.getByLabel("Mot de passe").fill(secret);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByRole("heading", { name: "Avant de continuer." })).toBeVisible();
  await page.getByRole("checkbox", { name: "Je déclare avoir au moins 18 ans." }).check();
  await page.getByRole("button", { name: "Continuer" }).click();
  await expect(page.getByText(/Confirme les trois déclarations/)).toBeVisible();
  await page.getByRole("checkbox", { name: /J’accepte les/ }).check();
  await page.getByRole("checkbox", { name: /J’ai pris connaissance/ }).check();
  await page.getByRole("button", { name: "Continuer" }).click();
  await expect(page.getByRole("button", { name: "Ouvrir le menu du compte" })).toBeVisible({ timeout: 20_000 });
  // Accepté une fois : la reconnexion ne redemande rien.
  await page.reload();
  await expect(page.getByRole("button", { name: "Ouvrir le menu du compte" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Avant de continuer." })).toHaveCount(0);
});

test("accès encore fermé côté serveur : après les trois cases, un message l'explique au lieu de ne rien faire", async ({ page }) => {
  const address = email("acces-ferme"), secret = password();
  const created = await admin().auth.admin.createUser({ email: address, password: secret, email_confirm: true });
  if (created.error) throw created.error;
  await page.goto("/#/auth/login");
  await page.getByLabel("Ton e-mail").fill(address);
  await page.getByLabel("Mot de passe").fill(secret);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByRole("heading", { name: "Avant de continuer." })).toBeVisible();
  await page.getByRole("checkbox", { name: "Je déclare avoir au moins 18 ans." }).check();
  await page.getByRole("checkbox", { name: /J’accepte les/ }).check();
  await page.getByRole("checkbox", { name: /J’ai pris connaissance/ }).check();
  await page.getByRole("button", { name: "Continuer" }).click();
  await expect(page.getByText(/ton accès à Furrix n’est pas encore ouvert/)).toBeVisible();
  // Les réponses sont bien enregistrées côté serveur.
  const consent = await admin().from("registration_consents").select("terms_version").eq("user_id", created.data.user.id).single();
  expect(consent.data?.terms_version).toBe("e2e-1");
});
