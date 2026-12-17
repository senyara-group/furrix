import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { createFakeSupabase } from "../test/fakeSupabase";
import ProfessionalProfile, { copyName } from "./ProfessionalProfile";
import * as service from "./service";
import type { OwnProfessional } from "./types";

const owner = "11111111-1111-4111-8111-111111111111";
const own = {
  professional_id: "22222222-2222-4222-8222-222222222222", user_id: owner, name: "Cabinet de test", category: "veterinaire", city: "Lille",
  bio: "Présentation déclarée pour le test.", species: ["chien", "chat"], hours: "Sur rendez-vous", accessibility: "Plain-pied",
  phone: "0320000000", website: "https://example.org/", active: true, updated_at: "", latitude: 50.63, longitude: 3.06, distance_km: null,
  services: [{ name: "Toilettage chien", unit: "séance", price_cents: 4500 }, { name: "Coupe des griffes", unit: "séance", price_cents: 1000 }],
} as unknown as OwnProfessional;
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const name = (i: number) => screen.getByLabelText(`Prestation ${i}`) as HTMLInputElement;

it("nom de copie libre et borné", () => {
  expect(copyName("Toilettage", ["Toilettage"])).toBe("Toilettage (copie)");
  expect(copyName("Toilettage", ["Toilettage", "toilettage (COPIE)"])).toBe("Toilettage (copie 2)");
  expect(copyName("x".repeat(100), []).length).toBeLessThanOrEqual(100);
  expect(copyName("  ", [])).toBe("Prestation (copie)");
});

it("dupliquer : nouvelle ligne juste après, éditable, rien d’envoyé avant l’enregistrement", async () => {
  vi.spyOn(service, "ownProfessional").mockResolvedValue(own);
  const save = vi.spyOn(service, "saveProfessional").mockResolvedValue({} as never);
  render(<ProfessionalProfile client={createFakeSupabase().client} owner={owner} />);
  await screen.findByLabelText("Prestation 1");
  fireEvent.click(screen.getByRole("button", { name: "Dupliquer la prestation 1" }));
  expect(name(2).value).toBe("Toilettage chien (copie)");
  expect((screen.getByLabelText(/^Tarif 2 \(€\)/) as HTMLInputElement).value).toBe("45");
  expect((screen.getByLabelText("Unité 2") as HTMLInputElement).value).toBe("séance");
  expect(name(3).value).toBe("Coupe des griffes");
  await waitFor(() => expect(document.activeElement).toBe(name(2)));
  expect(screen.getByText("Prestation 2 ajoutée, pas encore publiée")).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
  // Modifier la copie ne touche pas l'original.
  fireEvent.change(name(2), { target: { value: "Toilettage chat" } });
  fireEvent.change(screen.getByLabelText(/^Tarif 2 \(€\)/), { target: { value: "38" } });
  expect(name(1).value).toBe("Toilettage chien");
  expect((screen.getByLabelText(/^Tarif 1 \(€\)/) as HTMLInputElement).value).toBe("45");
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer mon activité" }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  const sent = save.mock.calls[0]![1].p_services;
  expect(sent).toEqual([
    { id: expect.any(String), name: "Toilettage chien", unit: "séance", price_cents: 4500 },
    { id: expect.any(String), name: "Toilettage chat", unit: "séance", price_cents: 3800 },
    { id: expect.any(String), name: "Coupe des griffes", unit: "séance", price_cents: 1000 },
  ]);
  // La copie a son propre identifiant : jamais celui de la prestation d'origine.
  expect(new Set(sent.map((s) => s.id)).size).toBe(3);
});

it("deux prestations du même nom : enregistrement refusé avant le serveur", async () => {
  vi.spyOn(service, "ownProfessional").mockResolvedValue(own);
  const save = vi.spyOn(service, "saveProfessional").mockResolvedValue({} as never);
  render(<ProfessionalProfile client={createFakeSupabase().client} owner={owner} />);
  await screen.findByLabelText("Prestation 1");
  fireEvent.click(screen.getByRole("button", { name: "Dupliquer la prestation 1" }));
  fireEvent.change(name(2), { target: { value: " toilettage CHIEN " } });
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer mon activité" }));
  expect((await screen.findAllByText(/Ce nom est déjà utilisé par une autre prestation/)).length).toBeGreaterThan(0);
  expect(save).not.toHaveBeenCalled();
});

it("les rendez-vous déjà demandés gardent leur nom et tarif : c’est dit à côté des tarifs", async () => {
  vi.spyOn(service, "ownProfessional").mockResolvedValue(own);
  render(<ProfessionalProfile client={createFakeSupabase().client} owner={owner} />);
  expect(await screen.findByText(/Les rendez-vous déjà demandés gardent le nom et le tarif enregistrés/)).toBeTruthy();
});

it("modifier et dupliquer conservent les identifiants existants ; la copie reçoit le sien", async () => {
  const ids = ["60000000-0000-4000-8000-000000000001", "60000000-0000-4000-8000-000000000002"];
  vi.spyOn(service, "ownProfessional").mockResolvedValue({ ...own, services: own.services.map((s, i) => ({ ...s, id: ids[i] })) });
  const save = vi.spyOn(service, "saveProfessional").mockResolvedValue({} as never);
  render(<ProfessionalProfile client={createFakeSupabase().client} owner={owner} />);
  await screen.findByLabelText("Prestation 1");
  fireEvent.change(name(1), { target: { value: "Toilettage chien complet" } });
  fireEvent.click(screen.getByRole("button", { name: "Dupliquer la prestation 2" }));
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer mon activité" }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  const sent = save.mock.calls[0]![1].p_services as { id: string; name: string }[];
  expect(sent.map((s) => s.name)).toEqual(["Toilettage chien complet", "Coupe des griffes", "Coupe des griffes (copie)"]);
  expect(sent[0]!.id).toBe(ids[0]);
  expect(sent[1]!.id).toBe(ids[1]);
  expect(sent[2]!.id).not.toBe(ids[1]);
  expect(sent[2]!.id).toMatch(/^[0-9a-f-]{36}$/);
});
