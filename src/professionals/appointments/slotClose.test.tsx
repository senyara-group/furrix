import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { createFakeSupabase } from "../../test/fakeSupabase";
import { AppError } from "../../services/errors";
import * as service from "./service";
import * as profiles from "../service";
import type { OwnProfessional } from "../types";
import { SlotManager } from "./Slots";
import { slotLabel, type Appointment, type Slot } from "./types";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const at = (time: string) => new Date(`2030-12-02T${time}`).toISOString();
const slot = (id: string, from: string, to: string, available = true): Slot => ({ id, starts_at: at(from), ends_at: at(to), available });
const slots = [
  slot("libre-1", "09:00", "09:30"),
  slot("libre-2", "10:00", "10:30"),
  slot("libre-3", "11:00", "11:30"),
  slot("demande", "14:00", "14:30"),
  slot("confirme", "15:00", "15:30", false),
];
const professional: OwnProfessional = { user_id: "moi", name: "Activité de test", category: "toilettage", city: "Lille", bio: "Présentation", species: ["chien"], hours: "", accessibility: "", phone: null, website: null, services: [], latitude: 50.63, longitude: 3.06, active: true, updated_at: "2026-12-07T10:00:00Z" };
const pending = { id: "r", role: "professional", slot_id: "demande", status: "pending" } as Appointment;
const label = (id: string) => slotLabel(slots.find((s) => s.id === id)!);

const open = async (appointments: Appointment[] | Error = [pending]) => {
  vi.spyOn(profiles, "ownProfessional").mockResolvedValue(professional);
  const list = vi.spyOn(service, "listSlots").mockResolvedValue(slots);
  if (appointments instanceof Error) vi.spyOn(service, "listAppointments").mockRejectedValue(appointments);
  else vi.spyOn(service, "listAppointments").mockResolvedValue(appointments as never);
  render(<SlotManager client={createFakeSupabase().client} owner="moi" />);
  await screen.findByRole("heading", { name: "Mes créneaux à venir" });
  return list;
};
const box = (id: string) => screen.getByRole("checkbox", { name: `${label(id)} · Libre` });

it("seuls les créneaux libres se sélectionnent ; ceux avec demande ou rendez-vous restent protégés", async () => {
  await open();
  expect(screen.getAllByRole("checkbox")).toHaveLength(3);
  expect(screen.getByText(/Demande en cours : réponds-y avant de fermer ce créneau/)).toBeTruthy();
  expect(screen.getByText(/Rendez-vous confirmé : ce créneau reste ouvert/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Tout sélectionner (3 libres)" }));
  expect(screen.getByRole("button", { name: "Fermer la sélection (3)" })).toBeTruthy();
});

it("demande une confirmation, puis affiche réussites, refus et réponses perdues ; ne rejoue que l’incertain", async () => {
  const close = vi.spyOn(service, "closeSlot")
    .mockResolvedValueOnce()
    .mockRejectedValueOnce(new AppError("invalid_data", "Le créneau ou la demande a changé."))
    .mockRejectedValueOnce(new AppError("network", "Connexion perdue"))
    .mockResolvedValueOnce();
  const list = await open();
  fireEvent.click(box("libre-1")); fireEvent.click(box("libre-2")); fireEvent.click(box("libre-3"));
  fireEvent.click(screen.getByRole("button", { name: "Fermer la sélection (3)" }));
  expect(screen.getByText("Fermer 3 créneaux ?")).toBeTruthy();
  expect(close).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Confirmer la fermeture" }));
  const summary = await screen.findByRole("region", { name: "Bilan de la fermeture" });
  expect(within(summary).getByText("1 créneau fermé, 1 refusé, 1 à vérifier.")).toBeTruthy();
  expect(within(summary).getByText(/Refusé : une demande ou un rendez-vous y est rattaché/)).toBeTruthy();
  expect(close.mock.calls.map((c) => c[1])).toEqual(["libre-1", "libre-2", "libre-3"]);
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  fireEvent.click(await screen.findByRole("button", { name: "Réessayer (1)" }));
  await waitFor(() => expect(close).toHaveBeenCalledTimes(4));
  expect(close.mock.calls[3]![1]).toBe("libre-3");
  expect(await screen.findByText("2 créneaux fermés, 1 refusé, 0 à vérifier.")).toBeTruthy();
});

it("annuler la confirmation ne ferme rien", async () => {
  const close = vi.spyOn(service, "closeSlot");
  await open();
  fireEvent.click(box("libre-2"));
  fireEvent.click(screen.getByRole("button", { name: "Fermer la sélection (1)" }));
  fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
  expect(screen.queryByText("Fermer 1 créneau ?")).toBeNull();
  expect((box("libre-2") as HTMLInputElement).checked).toBe(true);
  expect(close).not.toHaveBeenCalled();
});

it("sans les demandes, le dit et laisse le serveur protéger les créneaux", async () => {
  await open(new Error("hors ligne"));
  expect(screen.getByText(/Les demandes n’ont pas pu être chargées/)).toBeTruthy();
  expect(screen.getAllByRole("checkbox")).toHaveLength(4);
});
