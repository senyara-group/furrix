import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createFakeSupabase, fakeSession } from "../test/fakeSupabase";
import { pickDate } from "../test/pickers";
import type { PetRow } from "../types/database";
import LostPetsArea from "./LostPetsArea";
import * as api from "./service";
import * as privatePhotos from "../pets/privatePhotos";

const owner = fakeSession().user.id;
const pet = { id: "22222222-2222-4222-8222-222222222222", owner_id: owner, name: "Luna", species: "chien", breed: null, age: null, gender: null, purpose: null,
  city: "Lille", bio: null, photos: [`${owner}/22222222-2222-4222-8222-222222222222/1.jpg`], verified: false, created_at: "" } as PetRow;

beforeEach(() => {
  window.history.replaceState(null, "", "/#/animaux-perdus");
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:apercu") });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); window.history.replaceState(null, "", "/"); });

const fill = () => {
  vi.spyOn(api, "listLost").mockResolvedValue([]);
  vi.spyOn(api, "listNotifications").mockResolvedValue([]);
  const fake = createFakeSupabase();
  render(<LostPetsArea client={fake.client} owner={owner} pets={[pet]} />);
  fireEvent.click(screen.getByRole("button", { name: "Déclarer une disparition" }));
  for (const [label, value] of [
    ["Latitude de la zone", "50.632345"],
    ["Longitude de la zone", "3.061234"],
    ["Description et signes distinctifs", "Collier bleu, tache blanche"],
    ["Consignes d’approche", "Ne pas courir après elle"],
  ] as const) fireEvent.change(screen.getByLabelText(label, { exact: false }), { target: { value } });
  pickDate("Vu pour la dernière fois", "2026-11-17", "10:00");
  return fake;
};

it("montre la photo, la description et la zone arrondie, sans rien publier ni copier", async () => {
  const publish = vi.spyOn(api, "publishLost");
  const snapshot = vi.spyOn(api, "snapshotLostPhoto");
  vi.spyOn(privatePhotos, "downloadPrivatePetPhoto").mockResolvedValue(new Blob(["x"], { type: "image/jpeg" }));
  fill();
  fireEvent.click(screen.getByRole("button", { name: "Voir l’aperçu avant de publier" }));
  const preview = screen.getByRole("region", { name: "Ton alerte, telle qu’elle sera vue" });
  expect(document.activeElement).toBe(within(preview).getByRole("heading", { name: "Ton alerte, telle qu’elle sera vue" }));
  expect(within(preview).getByText("Aperçu · pas encore publié")).toBeTruthy();
  expect(within(preview).getByText("Collier bleu, tache blanche")).toBeTruthy();
  expect(within(preview).getByText("Consignes : Ne pas courir après elle")).toBeTruthy();
  expect(within(preview).getByText(/Zone approximative : 50,63, 3,06/)).toBeTruthy();
  expect(within(preview).getByText(/chien · Lille · Dernière observation/)).toBeTruthy();
  expect(await within(preview).findByRole("img", { name: "Portrait de Luna" })).toBeTruthy();
  // L'aperçu ne publie rien, ne copie pas la photo et ne prévient personne.
  expect(publish).not.toHaveBeenCalled();
  expect(snapshot).not.toHaveBeenCalled();
  expect(screen.queryByLabelText("Latitude de la zone")).toBeNull();
});

it("revenir au formulaire garde toute la saisie, et la publication part de l’aperçu", async () => {
  const fake = fill();
  void fake;
  vi.spyOn(privatePhotos, "downloadPrivatePetPhoto").mockResolvedValue(new Blob(["x"], { type: "image/jpeg" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /Copier la photo principale/ }));
  fireEvent.click(screen.getByRole("button", { name: "Voir l’aperçu avant de publier" }));
  expect(screen.getByText("Pas de photo : tu as choisi de ne pas en copier.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Modifier la déclaration" }));
  expect((screen.getByLabelText("Latitude de la zone") as HTMLInputElement).value).toBe("50.63234");
  expect((screen.getByLabelText("Description et signes distinctifs") as HTMLTextAreaElement).value).toBe("Collier bleu, tache blanche");
  expect((screen.getByRole("checkbox", { name: /Copier la photo principale/ }) as HTMLInputElement).checked).toBe(false);
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Voir l’aperçu avant de publier" })));
  const publish = vi.spyOn(api, "publishLost").mockResolvedValue("33333333-3333-4333-8333-333333333333");
  vi.spyOn(api, "listOwnLost").mockResolvedValue([]);
  fireEvent.click(screen.getByRole("button", { name: "Voir l’aperçu avant de publier" }));
  fireEvent.click(screen.getByRole("button", { name: "Publier l’alerte locale" }));
  await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
  expect(publish.mock.calls[0]![1]).toMatchObject({ p_lat: 50.63, p_lng: 3.06, p_description: "Collier bleu, tache blanche" });
  expect(publish.mock.calls[0]![1]).not.toHaveProperty("p_photo");
});

it("une déclaration incomplète n’ouvre pas l’aperçu : le résumé des erreurs mène au champ", () => {
  vi.spyOn(api, "listLost").mockResolvedValue([]);
  vi.spyOn(api, "listNotifications").mockResolvedValue([]);
  render(<LostPetsArea client={createFakeSupabase().client} owner={owner} pets={[pet]} />);
  fireEvent.click(screen.getByRole("button", { name: "Déclarer une disparition" }));
  fireEvent.click(screen.getByRole("button", { name: "Voir l’aperçu avant de publier" }));
  expect(screen.queryByRole("region", { name: "Ton alerte, telle qu’elle sera vue" })).toBeNull();
  expect(document.activeElement).toBe(screen.getByLabelText("Latitude de la zone"));
});
