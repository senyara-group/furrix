import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import LostPetsArea from "./LostPetsArea";
import * as api from "./service";
import { lostHref } from "./links";
import { AppError } from "../services/errors";
import type { LostAlert } from "./types";
import { createFakeSupabase } from "../test/fakeSupabase";

const owner = "10000000-0000-0000-0000-000000000001";
const id = "30000000-0000-0000-0000-000000000001";
const alert: LostAlert = {
  id, reporter_id: owner, pet_id: "pet", display_name: "Luna", species: "chien", city: "Lille", latitude: 50.63, longitude: 3.06,
  last_seen_at: "2026-11-19T12:00:00Z", description: "Collier bleu", instructions: null, photo_path: null, radius_km: 25, status: "lost", is_mine: true,
};
beforeEach(() => {
  window.history.replaceState(null, "", "/" + lostHref("list", id));
  vi.spyOn(api, "listOwnLost").mockResolvedValue([alert]);
  vi.spyOn(api, "listNotifications").mockResolvedValue([]);
  vi.spyOn(api, "listSightings").mockResolvedValue([]);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); window.history.replaceState(null, "", "/"); });
/** Relectures de la fiche (avec identifiant) : une par réponse, la dernière se répète ; la liste reste vide. */
const detail = (...rows: LostAlert[]) => {
  let n = 0;
  return vi.spyOn(api, "listLost").mockImplementation(async (_c, _city, _after, wanted) => wanted ? [rows[Math.min(n++, rows.length - 1)]!] : []);
};
const mount = () => render(<LostPetsArea client={createFakeSupabase().client} owner={owner} pets={[]} />);
const confirmFound = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Mon animal est retrouvé" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirmer" }));
};

it("après confirmation, montre l’état enregistré et n’offre plus les actions d’une alerte active", async () => {
  const list = detail(alert, { ...alert, status: "found" });
  const update = vi.spyOn(api, "updateLost").mockResolvedValue();
  mount();
  await confirmFound();
  const banner = (await screen.findByText("Luna est indiqué comme retrouvé")).closest(".app-lost-state") as HTMLElement;
  expect(update).toHaveBeenCalledWith(expect.anything(), id, "Collier bleu", "", "found");
  expect(screen.getByText(/C’est enregistré\. Les personnes prévenues reçoivent une notification de retour/)).toBeTruthy();
  await waitFor(() => expect(document.activeElement).toBe(banner));
  expect(screen.getByText("Retrouvé")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Mon animal est retrouvé" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Enregistrer les modifications" })).toBeNull();
  expect(screen.queryByRole("button", { name: /Partager/ })).toBeNull();
  expect(list.mock.calls.filter((c) => c[3] === id)).toHaveLength(2);
});

it("un ancien lien montre que l’animal est retrouvé, sans formulaire d’observation", async () => {
  vi.spyOn(api, "listLost").mockResolvedValue([{ ...alert, is_mine: false, reporter_id: "autre", status: "found" }]);
  mount();
  expect(await screen.findByText("Bonne nouvelle : Luna a été retrouvé")).toBeTruthy();
  expect(screen.getByText(/il n’y a plus d’observation à transmettre/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Transmettre mon observation" })).toBeNull();
  expect(screen.queryByText("Signaler cette annonce")).toBeNull();
});

it("un ancien lien d’alerte clôturée (non renvoyée aux autres) dit qu’elle n’est plus active", async () => {
  vi.spyOn(api, "listLost").mockResolvedValue([]);
  mount();
  expect(await screen.findByText(/Cette alerte n’est plus active : elle a été clôturée/)).toBeTruthy();
});

it("l’auteur voit son alerte clôturée comme telle", async () => {
  vi.spyOn(api, "listLost").mockResolvedValue([{ ...alert, status: "closed" }]);
  mount();
  expect(await screen.findByText("Alerte clôturée")).toBeTruthy();
  expect(screen.getByText(/Elle n’est plus visible des autres membres/)).toBeTruthy();
});

it("réponse perdue : n’annonce pas de succès, puis la vérification montre l’état réellement enregistré", async () => {
  detail(alert, { ...alert, status: "found" });
  const update = vi.spyOn(api, "updateLost").mockRejectedValue(new AppError("network", "Connexion perdue"));
  mount();
  await confirmFound();
  expect(await screen.findByText("Enregistrement non confirmé")).toBeTruthy();
  expect(screen.queryByText(/est indiqué comme retrouvé/)).toBeNull();
  expect(screen.getByText("Recherché")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Vérifier l’état de l’alerte" }));
  expect(await screen.findByText("Luna est indiqué comme retrouvé")).toBeTruthy();
  expect(update).toHaveBeenCalledTimes(1);
});

it("réponse perdue puis vérification : l’alerte toujours active est dite telle, sans renvoi", async () => {
  vi.spyOn(api, "listLost").mockResolvedValue([alert]);
  const update = vi.spyOn(api, "updateLost").mockRejectedValue(new AppError("network", "Connexion perdue"));
  mount();
  await confirmFound();
  fireEvent.click(await screen.findByRole("button", { name: "Vérifier l’état de l’alerte" }));
  expect(await screen.findByText(/Vérification faite : ton alerte est toujours active/)).toBeTruthy();
  expect(screen.queryByText("Enregistrement non confirmé")).toBeNull();
  expect(screen.getByRole("button", { name: "Mon animal est retrouvé" })).toBeTruthy();
  expect(update).toHaveBeenCalledTimes(1);
});

it("un refus certain le dit, sans proposer de vérification", async () => {
  vi.spyOn(api, "listLost").mockResolvedValue([alert]);
  vi.spyOn(api, "updateLost").mockRejectedValue(new AppError("forbidden", "Tu n'as pas le droit d'effectuer cette action."));
  mount();
  await confirmFound();
  expect(await screen.findByText(/Ton alerte n’a pas changé d’état/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Vérifier l’état de l’alerte" })).toBeNull();
});
