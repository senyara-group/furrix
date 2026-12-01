import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import FirstSteps from "./FirstSteps";
import * as service from "./service";
import { journeyPlan, type JourneyFacts } from "./journey";
import type { PetRow } from "../../types/database";
import { createFakeSupabase } from "../../test/fakeSupabase";

const client = createFakeSupabase().client;
const luna = { id: "p1", name: "Luna", photos: ["private/luna"] } as PetRow;
const filou = { id: "p2", name: "Filou", photos: null } as PetRow;
const account = { name: "Alex", city: "Lille" };

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("prochaine étape", () => {
  const plan = (facts: Partial<JourneyFacts>) =>
    journeyPlan({ profile: account, pets: [], sitter: null, pro: null, ...facts });

  it("sans rien de renseigné, propose de choisir son profil", () => {
    const p = plan({});
    expect(p.undecided).toBe(true);
    expect(p.next).toBeNull();
  });

  it("propriétaire : le premier animal, puis son portrait, sans redemander l’animal", () => {
    expect(plan({ pets: [filou] }).next).toMatchObject({ id: "portrait", href: "#/animaux?animal=p2", action: "Ajouter le portrait de Filou" });
    const ready = plan({ pets: [luna] });
    expect(ready.next).toBeNull();
    expect(ready.journeys[0]!.complete).toBe(true);
  });

  it("gardien : un profil en pause demande seulement d’être rendu visible", () => {
    const p = plan({ sitter: { active: false } });
    expect(p.journeys.map((j) => j.role)).toEqual(["gardien"]);
    expect(p.journeys[0]!.steps.map((s) => s.done)).toEqual([true, false]);
    expect(p.next).toMatchObject({ id: "visible-gardien", href: "#/garde?vue=profil" });
  });

  it("professionnel : activité et prestations faites, il reste le premier créneau", () => {
    const p = plan({ pro: { active: true, services: 2, slots: 0 }, pets: [luna] });
    expect(p.journeys.map((j) => j.role)).toEqual(["professionnel", "proprietaire"]);
    expect(p.next).toMatchObject({ id: "creneau", href: "#/services?vue=creneaux", action: "Publier mon premier créneau" });
  });

  it("indique précisément ce qui manque, avec un accès direct", () => {
    const p = journeyPlan({ profile: { name: " ", city: null }, pets: [luna, filou], pro: { active: false, services: 1, slots: 3 }, sitter: null });
    expect(p.missing.map((m) => [m.label, m.href])).toEqual([
      ["Ton prénom", "#/compte"],
      ["Ta ville", "#/compte"],
      ["Le portrait de Filou", "#/animaux?animal=p2"],
      ["Ton activité professionnelle est en pause : elle n’apparaît pas dans l’annuaire", "#/services?vue=profil"],
    ]);
  });

  it("tout est prêt sauf le compte : la prochaine étape est de le compléter", () => {
    const p = journeyPlan({ profile: { name: "Alex", city: "" }, pets: [luna], sitter: null, pro: null });
    expect(p.next).toMatchObject({ role: "compte", action: "Ajouter ma ville", href: "#/compte" });
  });

  it("une lecture impossible n’invente pas de rôle", () => {
    const p = journeyPlan({ profile: account, pets: [luna] });
    expect(p.journeys.map((j) => j.role)).toEqual(["proprietaire"]);
  });
});

describe("accueil des nouveaux membres", () => {
  it("nouveau compte : trois entrées claires, dont gardien et professionnel sans animal", async () => {
    vi.spyOn(service, "loadJourneyRemote").mockResolvedValue({ sitter: null, pro: null });
    render(<FirstSteps client={client} owner="a" profile={{ name: null, city: null }} pets={[]} />);
    expect(await screen.findByRole("heading", { name: "Par quoi veux-tu commencer ?" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Présenter mon animal" }).getAttribute("href")).toBe("#/animaux?nouveau=1");
    expect(screen.getByRole("link", { name: "Proposer des gardes" }).getAttribute("href")).toBe("#/garde?vue=profil");
    expect(screen.getByRole("link", { name: "Créer mon activité" }).getAttribute("href")).toBe("#/services?vue=profil");
  });

  it("professionnel : la prochaine étape mise en avant, les étapes faites sans bouton", async () => {
    vi.spyOn(service, "loadJourneyRemote").mockResolvedValue({ sitter: null, pro: { active: true, services: 1, slots: 0 } });
    render(<FirstSteps client={client} owner="a" profile={account} pets={[]} />);
    expect(await screen.findByRole("heading", { name: "Publier un créneau" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Publier mon premier créneau" }).getAttribute("href")).toBe("#/services?vue=creneaux");
    const steps = screen.getByRole("region", { name: "Parcours professionnel" });
    expect(within(steps).getAllByText("Fait")).toHaveLength(2);
    expect(within(steps).queryAllByRole("link")).toHaveLength(0);
    expect(screen.getByRole("link", { name: "Proposer des gardes" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Proposer mes services" })).toBeNull();
  });

  it("propriétaire : un seul accès par information manquante, sans répéter la prochaine étape", async () => {
    vi.spyOn(service, "loadJourneyRemote").mockResolvedValue({ sitter: null, pro: null });
    render(<FirstSteps client={client} owner="a" profile={{ name: "Alex", city: null }} pets={[filou, { ...filou, id: "p3", name: "Moka" }]} />);
    expect(await screen.findByRole("link", { name: "Ajouter le portrait de Filou" })).toBeTruthy();
    const missing = screen.getByRole("region", { name: "Informations manquantes" });
    expect(within(missing).getByText("Ta ville")).toBeTruthy();
    expect(within(missing).getByText("Le portrait de Moka")).toBeTruthy();
    expect(within(missing).queryByText("Le portrait de Filou")).toBeNull();
    expect(screen.getByRole("link", { name: "Rencontres" }).getAttribute("href")).toBe("#/rencontres");
  });

  it("disparaît quand tout est prêt", async () => {
    const load = vi.spyOn(service, "loadJourneyRemote").mockResolvedValue({ sitter: { active: true }, pro: null });
    const view = render(<FirstSteps client={client} owner="a" profile={account} pets={[luna]} />);
    await vi.waitFor(() => expect(load).toHaveBeenCalled());
    await Promise.resolve();
    expect(view.container.textContent).toBe("");
  });

  it("permet de masquer le guide pour ce compte sans le masquer à un autre", async () => {
    vi.spyOn(service, "loadJourneyRemote").mockResolvedValue({ sitter: null, pro: null });
    const view = render(<FirstSteps client={client} owner="a" profile={{ name: null, city: null }} pets={[]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Masquer ce guide sur cet appareil" }));
    expect(screen.queryByText(/Par quoi veux-tu commencer/)).toBeNull();
    view.rerender(<FirstSteps client={client} owner="b" profile={{ name: null, city: null }} pets={[]} />);
    expect(await screen.findByText(/Par quoi veux-tu commencer/)).toBeTruthy();
    expect(localStorage.getItem("furrix:first-steps:v1:a")).toBe("1");
    expect(localStorage.getItem("furrix:first-steps:v1:b")).toBeNull();
  });
});
