import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createFakeSupabase } from "../test/fakeSupabase";
import ProfessionalsArea from "./ProfessionalsArea";
import * as service from "./service";
import * as location from "../meetings/location";
import { matchProfessionals } from "./nameSearch";
import type { Professional } from "./types";

const owner = "11111111-1111-4111-8111-111111111111";
const pro = (id: string, name: string, km: number, services: string[]): Professional => ({
  professional_id: id, name, category: "veterinaire", city: "Lille", bio: "Présentation.", species: ["chien"], hours: "", accessibility: "",
  phone: null, website: null, services: services.map((n) => ({ name: n, unit: "séance", price_cents: null })), distance_km: km, latitude: 50.63, longitude: 3.06,
});
const vet = pro("p1", "Clinique Vétérinaire des Oyats", 2, ["Consultation", "Vaccin rage"]);
const groomer = pro("p2", "Toilettage du Vieux-Lille", 7, ["Toilettage chat", "Coupe chien"]);
const coach = pro("p3", "Éduc’Canin", 9, ["Cours collectif"]);
const map = () => screen.getByRole("region", { name: /Carte des activités/ });
const nameField = () => screen.getByLabelText(/Nom de l’établissement ou du service/);
function desktop() {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("min-width"), media: query, addEventListener() {}, removeEventListener() {} }));
}
async function searchLille() {
  fireEvent.change(screen.getByLabelText("Ville ou code postal"), { target: { value: "Lille" } });
  fireEvent.click(screen.getByRole("button", { name: "Trouver la ville" }));
  await within(await screen.findByRole("region", { name: /Carte des activités/ })).findByRole("button", { name: /Clinique/ });
}
beforeEach(() => {
  window.history.replaceState(null, "", "/#/services");
  vi.spyOn(location, "locateTown").mockResolvedValue({ latitude: 50.63, longitude: 3.06, label: "Lille · 59000" });
  vi.spyOn(location, "approximateLocation").mockResolvedValue({ latitude: 50.63, longitude: 3.06 });
  vi.spyOn(service, "searchProfessionals").mockResolvedValue([vet, groomer, coach]);
  vi.spyOn(service, "getProfessional").mockResolvedValue(vet);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.history.replaceState(null, "", "/"); });

it("correspondance : établissement ou service, sans accents ni casse, tous les mots, ordre conservé", () => {
  const all = [vet, groomer, coach];
  expect(matchProfessionals(all, "")).toBe(all);
  expect(matchProfessionals(all, "veterinaire").map((p) => p.professional_id)).toEqual(["p1"]);
  expect(matchProfessionals(all, "TOILETTAGE chat").map((p) => p.professional_id)).toEqual(["p2"]);
  expect(matchProfessionals(all, "vaccin").map((p) => p.professional_id)).toEqual(["p1"]);
  expect(matchProfessionals(all, "educ canin").map((p) => p.professional_id)).toEqual(["p3"]);
  expect(matchProfessionals(all, "chien").map((p) => p.professional_id)).toEqual(["p2"]);
  expect(matchProfessionals(all, "chat clinique")).toEqual([]);
});

it("frappe lettre par lettre : aucune nouvelle recherche ni position demandée, liste et carte identiques", async () => {
  desktop();
  render(<ProfessionalsArea client={createFakeSupabase().client} owner={owner} />);
  await searchLille();
  expect(service.searchProfessionals).toHaveBeenCalledTimes(1);
  for (const v of ["t", "to", "toi", "toil", "toilettage"]) fireEvent.change(nameField(), { target: { value: v } });
  await waitFor(() => expect(screen.getByRole("heading", { name: /1 activité pour « toilettage » près de Lille/ })).toBeTruthy());
  expect(service.searchProfessionals).toHaveBeenCalledTimes(1);
  expect(location.locateTown).toHaveBeenCalledTimes(1);
  expect(location.approximateLocation).not.toHaveBeenCalled();
  expect(screen.getAllByRole("link", { name: /Toilettage du Vieux-Lille/ })).toHaveLength(1);
  expect(screen.queryByRole("link", { name: /Clinique/ })).toBeNull();
  expect(within(map()).getAllByRole("button", { name: /km/ }).map((b) => b.getAttribute("aria-label") ?? b.textContent)).toHaveLength(1);
  expect(within(map()).queryByRole("button", { name: /Clinique/ })).toBeNull();
});

it("un repère sélectionné masqué par le nom est désélectionné", async () => {
  desktop();
  render(<ProfessionalsArea client={createFakeSupabase().client} owner={owner} />);
  await searchLille();
  fireEvent.click(within(map()).getByRole("button", { name: /^Clinique.*, ≈/ }));
  fireEvent.change(nameField(), { target: { value: "cours" } });
  await waitFor(() => expect(within(map()).queryByRole("button", { name: /Voir la fiche/ })).toBeNull());
});

it("aucun nom trouvé : explication et effacement, la ville et le rayon sont gardés", async () => {
  desktop();
  render(<ProfessionalsArea client={createFakeSupabase().client} owner={owner} />);
  await searchLille();
  fireEvent.change(nameField(), { target: { value: "ostéopathe" } });
  expect(await screen.findByText("Aucune activité ne correspond à « ostéopathe »")).toBeTruthy();
  expect(screen.getByText(/3 activités dans ce secteur/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Effacer le nom" }));
  await waitFor(() => expect(screen.getAllByRole("link", { name: /Clinique|Toilettage|Éduc/ })).toHaveLength(3));
  expect(service.searchProfessionals).toHaveBeenCalledTimes(1);
});

it("le nom cherché est retrouvé au retour d’une fiche", async () => {
  desktop();
  render(<ProfessionalsArea client={createFakeSupabase().client} owner={owner} />);
  await searchLille();
  fireEvent.change(nameField(), { target: { value: "vaccin" } });
  fireEvent.click(await screen.findByRole("link", { name: /Clinique/ }));
  window.location.hash = "#/services?professionnel=p1";
  fireEvent(window, new HashChangeEvent("hashchange"));
  await screen.findByText("Présentation.");
  window.location.hash = "#/services";
  fireEvent(window, new HashChangeEvent("hashchange"));
  await waitFor(() => expect((nameField() as HTMLInputElement).value).toBe("vaccin"));
  await screen.findByRole("heading", { name: /1 activité pour « vaccin »/ });
});
