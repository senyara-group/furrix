import { expect, test, type Page } from "@playwright/test";
import { admin, createAccount, createMeetingPet, type Account } from "./support/seed";
import { go, openAs } from "./support/app";

let alice: Account, bruno: Account, rex: string, moka: string, autre: string;
// Noms uniques par essai : la base locale garde les comptes des essais précédents.
const run = Math.random().toString(36).slice(2, 6);
const A = `Alice ${run}`, B = `Bruno ${run}`;
// Un lieu propre à l'essai, loin des animaux des essais précédents : avec le filtre
// « À moins de 5 km », la liste ne montre que les animaux de cet essai.
const spot = { lat: 44 + Math.random() * 5, lng: 0 + Math.random() * 5 };
test.beforeAll(async () => {
  alice = await createAccount("rencontre-a", A);
  bruno = await createAccount("rencontre-b", B);
  rex = await createMeetingPet(alice, "Rex", spot);
  // Alice a un deuxième animal : les actions doivent rester rattachées au bon.
  autre = await createMeetingPet(alice, "Pixel", spot);
  moka = await createMeetingPet(bruno, "Moka", spot);
});

/** Depuis la liste, ouvrir la fiche d'un animal et l'aimer au nom de l'animal actif. */
async function like(page: Page, asPet: string, target: string, owner: string) {
  await go(page, "#/rencontres");
  const chip = page.getByRole("button", { name: /Animal sélectionné/ });
  if (!(await chip.textContent())?.includes(asPet)) {
    await chip.click();
    await page.getByRole("group", { name: "Animal sélectionné" }).getByRole("button", { name: new RegExp(asPet) }).click()
      .catch(async () => page.getByRole("list", { name: "Animal sélectionné" }).getByText(asPet).click());
  }
  await page.getByRole("radio", { name: "Liste" }).or(page.getByRole("button", { name: "Liste" })).first().click();
  const near = page.getByRole("button", { name: "À moins de 5 km" });
  if ((await near.getAttribute("aria-pressed")) !== "true") await near.click();
  await page.getByRole("region", { name: "Liste" }).getByRole("button", { name: new RegExp(`^${target} .*Avec ${owner}`) }).click();
  await page.getByRole("button", { name: `J’aime au nom de ${asPet}` }).click();
}

test("deux j'aime → match → message → proposition → acceptation, chez les deux, pour le bon animal", async ({ browser }) => {
  const a = await openAs(browser, alice);
  await like(a, "Rex", "Moka", B);
  const b = await openAs(browser, bruno);
  await like(b, "Moka", "Rex", A);
  await expect(b.getByRole("region", { name: "Match réciproque" })).toBeVisible();
  await expect(b.getByText(`Moka et Rex (${A})`)).toBeVisible();

  // Le match est rattaché à Rex et Moka, pas à Pixel.
  const { data: matches } = await admin().from("matches").select("id,pet_a,pet_b");
  const mine = (matches ?? []).filter((m) => [m.pet_a, m.pet_b].includes(moka));
  expect(mine).toHaveLength(1);
  const match = mine[0];
  if (!match) throw new Error('Le match attendu entre Rex et Moka est absent.');
  expect([match.pet_a, match.pet_b].sort()).toEqual([rex, moka].sort());
  expect([match.pet_a, match.pet_b]).not.toContain(autre);
  const matchId = match.id as string;

  // Message de Bruno, reçu par Alice.
  await b.getByRole("link", { name: `Écrire à ${A}` }).click();
  await b.getByLabel("Ton message").fill("Bonjour Alice, Moka adore les balades !");
  await b.getByRole("button", { name: "Envoyer" }).click();
  await expect(b.getByText("Bonjour Alice, Moka adore les balades !")).toBeVisible();
  await go(a, `#/messages?match=${matchId}`);
  await expect(a.getByText("Bonjour Alice, Moka adore les balades !")).toBeVisible();
  await expect(a.getByText(/Match de Rex et Moka/)).toBeVisible();
  // Recherche dans les messages chargés : résultat marqué, puis fermeture.
  await a.getByRole("button", { name: "Rechercher dans la conversation" }).click();
  await a.getByLabel("Rechercher dans la conversation").fill("BALADES");
  await expect(a.getByText("Résultat 1 sur 1.")).toBeVisible();
  await expect(a.locator("mark", { hasText: "balades" })).toBeVisible();
  await a.getByRole("button", { name: "Fermer la recherche" }).click();
  await expect(a.locator("mark")).toHaveCount(0);

  // Proposition d'Alice : balade, lieu, un créneau.
  await go(a, `#/messages?match=${matchId}&vue=proposer`);
  await a.getByRole("radio", { name: "Balade" }).or(a.getByRole("button", { name: "Balade" })).first().click();
  await a.getByLabel("Lieu").fill("Parc de la Citadelle");
  await a.getByRole("button", { name: "Créneau 1" }).click();
  await a.locator(".fx-cal__day:not([disabled])").nth(2).click();
  await a.locator(".fx-cal__hour:not([disabled])").first().click();
  await a.getByRole("button", { name: "Envoyer la proposition" }).click();
  await expect(a.getByText("Proposition envoyée")).toBeVisible();

  // Bruno accepte ; les deux voient la rencontre confirmée, même après rechargement.
  await go(b, `#/messages?match=${matchId}`);
  await b.reload();
  await go(b, `#/messages?match=${matchId}&vue=rencontre`);
  await expect(b.getByText("À toi de répondre")).toBeVisible();
  await expect(b.getByText("Parc de la Citadelle").first()).toBeVisible();
  await b.getByRole("button", { name: /^Accepter / }).click();
  const read = async () => (await admin().from("meeting_proposals").select("status,chosen_slot,proposer_id").eq("match_id", matchId).single()).data;
  await expect.poll(async () => (await read())?.status).toBe("accepted");
  const proposal = await read();
  expect(proposal!.proposer_id).toBe(alice.id);
  expect(proposal!.chosen_slot).not.toBeNull();
  for (const page of [a, b]) {
    await go(page, `#/messages?match=${matchId}&vue=rencontre`);
    await page.reload();
    await expect(page.getByText("Parc de la Citadelle").first()).toBeVisible();
    await expect(page.getByText(/confirmée/i).first()).toBeVisible();
    await expect(page.getByText(/Pixel/)).toHaveCount(0);
  }
});
