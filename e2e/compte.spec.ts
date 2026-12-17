import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { admin, createAccount } from "./support/seed";
import { go, signIn } from "./support/app";
import { lastLink } from "./support/mail";

const strong = () => "Mdp-" + randomBytes(9).toString("base64url") + "7a";
const email = (label: string) => `e2e-${label}-${randomBytes(4).toString("hex")}@example.test`;

test.describe("inscription sur invitation (bêta privée)", () => {
  test("invitation → mot de passe → notice acceptée → accès à l'application", async ({ page }) => {
    const address = email("invite");
    const root = admin();
    const link = await root.auth.admin.generateLink({ type: "invite", email: address });
    if (link.error) throw link.error;
    const token = link.data.properties.hashed_token;
    const granted = await root.rpc("grant_private_beta_access", { p_user: link.data.user.id });
    if (granted.error) throw granted.error;

    await go(page, `#/auth/invite?type=invite&token_hash=${token}`);
    await expect(page.getByRole("heading", { name: "Fais tes premiers pas avec nous." })).toBeVisible();
    // Le jeton ne reste pas dans l'adresse.
    await expect(page).toHaveURL(/#\/auth\/invite$/);
    await page.getByRole("button", { name: "Accepter mon invitation" }).click();

    // Choix du mot de passe : refus d'un mot de passe faible, puis d'une confirmation différente.
    const password = strong();
    await page.getByLabel("Nouveau mot de passe").fill("court");
    await page.getByLabel("Confirmer le mot de passe").fill("court");
    await page.getByRole("button", { name: "Enregistrer le mot de passe" }).click();
    await expect(page.getByRole("alert").first()).toBeVisible();
    await page.getByLabel("Nouveau mot de passe").fill(password);
    await page.getByLabel("Confirmer le mot de passe").fill(password + "x");
    await page.getByRole("button", { name: "Enregistrer le mot de passe" }).click();
    await expect(page.getByText(/ne correspondent pas/)).toBeVisible();
    await page.getByLabel("Confirmer le mot de passe").fill(password);
    await page.getByRole("button", { name: "Enregistrer le mot de passe" }).click();
    await expect(page.getByText("Mot de passe modifié. Connecte-toi avec ton nouveau mot de passe.")).toBeVisible();

    // Première connexion : la notice de test doit être acceptée (deux déclarations) avant tout accès.
    await page.getByLabel("Ton e-mail").fill(address);
    await page.getByLabel("Mot de passe").fill(password);
    await page.getByRole("button", { name: "Se connecter" }).click();
    await expect(page.getByRole("heading", { name: "Bienvenue parmi les premiers." })).toBeVisible();
    await page.getByText("Je déclare avoir au moins 18 ans.").click();
    await page.getByRole("button", { name: "Entrer dans la bêta" }).click();
    await expect(page.getByText(/Confirme les deux déclarations/)).toBeVisible();
    await page.getByText("J’ai lu la notice et souhaite participer aux tests.").click();
    await page.getByRole("button", { name: "Entrer dans la bêta" }).click();
    await expect(page.getByText("Bêta privée · Version de test")).toBeVisible();

    // Trace serveur de l'acceptation.
    const { data } = await root.from("private_beta_members").select("accepted_at, declared_adult").eq("user_id", link.data.user.id).single();
    expect(data?.accepted_at).toBeTruthy();
    expect(data?.declared_adult).toBe(true);
  });

  test("lien d'invitation invalide : message clair, aucun accès", async ({ page }) => {
    await go(page, "#/auth/invite?type=invite&token_hash=" + "x".repeat(40));
    await page.getByRole("button", { name: "Accepter mon invitation" }).click();
    await expect(page.getByText(/Invitation expirée ou impossible à confirmer/)).toBeVisible();
  });

  test("sans invitation : l'inscription libre est fermée", async ({ page }) => {
    await go(page, "#/auth/login");
    await page.getByRole("button", { name: "Créer un compte" }).click();
    await expect(page.getByText("La bêta privée est accessible sur invitation uniquement.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Créer mon compte" })).toHaveCount(0);
  });
});

test.describe("mot de passe oublié", () => {
  test("lien reçu par e-mail → nouveau mot de passe → l'ancien ne marche plus @mobile", async ({ page }) => {
    const account = await createAccount("oubli", "Olga Test");
    await go(page, "#/auth/login");
    await page.getByRole("button", { name: "Mot de passe oublié ?" }).click();
    await page.getByLabel("Ton e-mail").fill(account.email.toUpperCase());
    await page.getByRole("button", { name: "Recevoir le lien" }).click();
    await expect(page.getByText(/Si un compte correspond à cette adresse/)).toBeVisible();

    const link = await lastLink(account.email, "/auth/v1/verify");
    await page.goto(link);
    await expect(page.getByLabel("Nouveau mot de passe")).toBeVisible();
    // Les paramètres du lien ne restent pas dans l'adresse.
    await expect(page).toHaveURL(/#\/auth\/reset$/);
    const password = strong();
    await page.getByLabel("Nouveau mot de passe").fill(password);
    await page.getByLabel("Confirmer le mot de passe").fill(password);
    await page.getByRole("button", { name: "Enregistrer le mot de passe" }).click();
    await expect(page.getByText("Mot de passe modifié. Connecte-toi avec ton nouveau mot de passe.")).toBeVisible();

    // L'ancien mot de passe est refusé, le nouveau ouvre l'espace.
    await page.getByLabel("Ton e-mail").fill(account.email);
    await page.getByLabel("Mot de passe").fill(account.password);
    await page.getByRole("button", { name: "Se connecter" }).click();
    await expect(page.getByRole("alert").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Se connecter" })).toBeVisible();
    await signIn(page, { ...account, password });
    await expect(page.getByText("Bêta privée · Version de test")).toBeVisible();
  });

  // PROBLÈME CONNU, non corrigé : le code de récupération ne doit pas être modifié sans accord.
  // Lien déjà utilisé ou expiré : Supabase renvoie vers « /#error=access_denied&error_code=otp_expired » (sans #/auth/reset),
  // et l'application affiche la connexion sans aucun message. Ce test passera quand l'erreur sera expliquée.
  test("lien déjà utilisé ou expiré : message clair et nouveau lien proposé", async ({ page }) => {
    test.fail(true, "Lien de récupération expiré : aucun message affiché (voir le commentaire ci-dessus).");
    const account = await createAccount("oubli-vieux", "Omar Test");
    await go(page, "#/auth/login");
    await page.getByRole("button", { name: "Mot de passe oublié ?" }).click();
    await page.getByLabel("Ton e-mail").fill(account.email);
    await page.getByRole("button", { name: "Recevoir le lien" }).click();
    const link = await lastLink(account.email, "/auth/v1/verify");
    const used = await fetch(link, { redirect: "manual" });
    expect(used.status).toBeGreaterThanOrEqual(300);
    await page.goto(link);
    await expect(page.getByText(/expiré|invalide/i).first()).toBeVisible({ timeout: 5_000 });
    await expect(page.getByRole("button", { name: "Demander un nouveau lien" })).toBeVisible();
  });
});

test.describe("suppression du compte", () => {
  test("confirmation par mot de passe et SUPPRIMER → accès fermé, demande enregistrée @mobile", async ({ page }) => {
    const account = await createAccount("suppr", "Sacha Test");
    await signIn(page, account);
    await go(page, "#/compte");
    await page.getByRole("button", { name: "Préparer la suppression de mon compte" }).click();
    await expect(page.getByRole("heading", { name: "Supprimer mon compte" })).toBeVisible();
    const submit = page.getByRole("button", { name: "Demander la suppression définitive" });
    await expect(page.getByLabel("Ton mot de passe actuel")).toBeVisible();
    await expect(submit).toBeDisabled();

    // Mauvais mot de passe : refusé, le compte reste ouvert.
    await page.getByLabel("Ton mot de passe actuel").fill("Faux-mot-de-passe-1");
    await page.getByLabel("Écris SUPPRIMER pour confirmer").fill("supprimer");
    await page.getByText("Je comprends l’effacement des données personnelles").click();
    await expect(submit).toBeDisabled();
    await page.getByLabel("Écris SUPPRIMER pour confirmer").fill("SUPPRIMER");
    await submit.click();
    await expect(page.getByText("Le mot de passe n’a pas pu être confirmé. Réessaie.")).toBeVisible();
    const before = await admin().from("account_deletions").select("user_id").eq("user_id", account.id);
    expect(before.data).toHaveLength(0);

    // Bon mot de passe : demande acceptée, retour à la connexion avec l'accusé de réception.
    await page.getByLabel("Ton mot de passe actuel").fill(account.password);
    await submit.click();
    await expect(page.getByText("Demande de suppression enregistrée")).toBeVisible();
    await expect(page.getByRole("button", { name: "Se connecter" })).toBeVisible();
    const after = await admin().from("account_deletions").select("user_id").eq("user_id", account.id);
    expect(after.data).toHaveLength(1);

    // Plus d'accès à l'espace avec ce compte.
    await page.getByLabel("Ton e-mail").fill(account.email);
    await page.getByLabel("Mot de passe").fill(account.password);
    await page.getByRole("button", { name: "Se connecter" }).click();
    await expect(page.getByText("Bêta privée · Version de test")).toHaveCount(0);
  });

  test("« Conserver mon compte » ne supprime rien", async ({ page }) => {
    const account = await createAccount("garde-compte", "Gaby Test");
    await signIn(page, account);
    await go(page, "#/compte");
    await page.getByRole("button", { name: "Préparer la suppression de mon compte" }).click();
    await page.getByRole("button", { name: "Conserver mon compte" }).click();
    await expect(page.getByRole("button", { name: "Préparer la suppression de mon compte" })).toBeVisible();
    const rows = await admin().from("account_deletions").select("user_id").eq("user_id", account.id);
    expect(rows.data).toHaveLength(0);
  });
});
