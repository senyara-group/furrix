import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase } from "../../test/fakeSupabase";
import { chooseValue, pickDate } from "../../test/pickers";
import { AppError } from "../../services/errors";
import * as service from "./service";
import * as profiles from "../service";
import type { OwnProfessional } from "../types";
import { copyDay, sourceDays } from "./SlotCopy";
import { SlotManager } from "./Slots";
import type { Slot } from "./types";

afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });
const now = new Date("2030-12-01T08:00:00").getTime();
const at = (day: string, time: string) => new Date(`${day}T${time}`).toISOString();
const slot = (id: string, day: string, from: string, to: string, available = true): Slot => ({ id, starts_at: at(day, from), ends_at: at(day, to), available });
const model = [
  slot("a", "2030-12-02", "09:00", "09:30"),
  slot("b", "2030-12-02", "10:00", "11:00", false),
  slot("c", "2030-12-03", "14:00", "14:30"),
];
const professional: OwnProfessional = { user_id: "moi", name: "Activité de test", category: "toilettage", city: "Lille", bio: "Présentation", species: ["chien"], hours: "", accessibility: "", phone: null, website: null, services: [], latitude: 50.63, longitude: 3.06, active: true, updated_at: "2026-12-07T10:00:00Z" };

describe("copie des horaires d’une journée", () => {
  it("ne propose comme modèle que les journées qui ont des créneaux à venir", () => {
    expect(sourceDays(model)).toEqual(["2030-12-02", "2030-12-03"]);
  });
  it("reprend les mêmes heures locales et durées, y compris d’un créneau réservé, sans rien d’autre", () => {
    const { slots, error } = copyDay(model, "2030-12-02", "2030-12-05", now);
    expect(error).toBeUndefined();
    expect(slots).toEqual([
      { starts: at("2030-12-05", "09:00"), ends: at("2030-12-05", "09:30") },
      { starts: at("2030-12-05", "10:00"), ends: at("2030-12-05", "11:00") },
    ]);
  });
  it("écarte les horaires déjà occupés ou passés, et refuse la même date", () => {
    const taken = copyDay(model, "2030-12-02", "2030-12-03", now);
    expect(taken.slots).toHaveLength(2);
    const busy = copyDay([...model, slot("d", "2030-12-05", "09:15", "09:45")], "2030-12-02", "2030-12-05", now);
    expect(busy.slots).toEqual([{ starts: at("2030-12-05", "10:00"), ends: at("2030-12-05", "11:00") }]);
    expect(busy.skipped.taken).toBe(1);
    const late = copyDay(model, "2030-12-02", "2030-12-01", new Date("2030-12-01T09:45:00").getTime());
    expect(late.slots).toHaveLength(1);
    expect(late.skipped.past).toBe(1);
    expect(copyDay(model, "2030-12-02", "2030-12-02", now).error).toMatch(/autre date/);
  });
});

describe("dans le gestionnaire de créneaux", () => {
  const open = async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(now);
    vi.spyOn(profiles, "ownProfessional").mockResolvedValue(professional);
    vi.spyOn(service, "listSlots").mockResolvedValue(model);
    render(<SlotManager client={createFakeSupabase().client} owner="moi" />);
    await screen.findByRole("button", { name: "Voir l’aperçu" });
    chooseValue("Journée modèle", "2030-12-02");
    pickDate("Nouvelle date", "2030-12-05");
  };

  it("montre l’aperçu sans rien publier ni toucher aux rendez-vous", async () => {
    const publish = vi.spyOn(service, "publishSlot");
    const update = vi.spyOn(service, "updateAppointment");
    await open();
    expect(screen.getByText(/les demandes et les rendez-vous restent sur leur créneau d’origine/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Voir l’aperçu" }));
    const list = screen.getByRole("region", { name: "Créneaux copiés" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(within(list).getAllByText("Prêt")).toHaveLength(2);
    expect(publish).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it("échec partiel : garde les publiés et reprend le créneau incertain avec le même identifiant", async () => {
    const publish = vi.spyOn(service, "publishSlot")
      .mockResolvedValueOnce()
      .mockRejectedValueOnce(new AppError("network", "Réponse perdue"))
      .mockResolvedValue();
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Voir l’aperçu" }));
    fireEvent.click(screen.getByRole("button", { name: "Publier 2 créneaux" }));
    // La relecture qui suit un créneau publié ne fait pas perdre la copie en cours.
    const resume = await screen.findByRole("button", { name: "Reprendre la publication (1)" });
    expect(screen.getByText("1 publié, 1 à vérifier, 0 refusé, 0 non envoyé.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Préparer une nouvelle copie" }) as HTMLButtonElement).disabled).toBe(true);
    const lost = publish.mock.calls[1]![1].p_id;
    fireEvent.click(resume);
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(3));
    expect(publish.mock.calls[2]![1].p_id).toBe(lost);
    expect(await screen.findByText("2 publiés, 0 à vérifier, 0 refusé, 0 non envoyé.")).toBeTruthy();
    await act(async () => {});
  });
});
