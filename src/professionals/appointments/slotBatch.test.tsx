import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase } from "../../test/fakeSupabase";
import { chooseValue, pickDate } from "../../test/pickers";
import { AppError } from "../../services/errors";
import * as service from "./service";
import { MAX_BATCH, planSlots, SlotBatch } from "./SlotBatch";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const now = new Date("2030-12-01T08:00:00").getTime();
const day = "2030-12-02";

describe("préparation d’un lot", () => {
  it("découpe la plage par la durée, sans créneau qui dépasse la fin", () => {
    const { slots } = planSlots({ date: day, start: "09:00", end: "11:45", duration: "30" }, now);
    expect(slots).toHaveLength(5);
    expect(slots[0]!.starts).toBe(new Date(`${day}T09:00`).toISOString());
    expect(slots[4]!.ends).toBe(new Date(`${day}T11:30`).toISOString());
    for (const s of slots) expect(new Date(s.ends).getTime() - new Date(s.starts).getTime()).toBe(30 * 60_000);
  });
  it("refuse les horaires invalides, une durée hors limites et plus de 20 créneaux", () => {
    expect(planSlots({ date: day, start: "12:00", end: "09:00", duration: "30" }, now).error).toMatch(/fin doit suivre/);
    expect(planSlots({ date: day, start: "09:00", end: "10:00", duration: "0" }, now).error).toMatch(/durée/);
    expect(planSlots({ date: day, start: "09:00", end: "09:20", duration: "30" }, now).error).toMatch(/Aucun créneau complet/);
    expect(planSlots({ date: "", start: "09:00", end: "10:00", duration: "30" }, now).error).toMatch(/Choisis une date/);
    const many = planSlots({ date: day, start: "08:00", end: "19:00", duration: "30" }, now);
    expect(many.slots).toEqual([]);
    expect(many.error).toBe(`Ce lot compterait 22 créneaux : ${MAX_BATCH} au plus. Raccourcis la plage ou allonge la durée.`);
    expect(planSlots({ date: day, start: "08:00", end: "18:00", duration: "30" }, now).slots).toHaveLength(20);
  });
  it("écarte les créneaux déjà passés", () => {
    const at = new Date(`${day}T10:10`).getTime();
    const plan = planSlots({ date: day, start: "09:00", end: "12:00", duration: "60" }, at);
    expect(plan.slots).toHaveLength(1);
    expect(plan.skippedPast).toBe(2);
    expect(planSlots({ date: day, start: "09:00", end: "10:00", duration: "60" }, at).error).toMatch(/déjà passés/);
  });
});

describe("publication d’un lot", () => {
  const prepare = () => {
    pickDate("Jour", "2030-12-02");
    chooseValue("Début", "09:00");
    chooseValue("Fin", "11:00");
    fireEvent.click(screen.getByRole("button", { name: "Préparer les créneaux" }));
  };

  it("montre le lot avant publication et permet d’en retirer un créneau", () => {
    const publish = vi.spyOn(service, "publishSlot");
    render(<SlotBatch client={createFakeSupabase().client} onPublished={vi.fn()} />);
    prepare();
    const list = screen.getByRole("region", { name: "Créneaux proposés" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(4);
    expect(screen.getByText(/Horaires dans ton fuseau/)).toBeTruthy();
    fireEvent.click(within(list).getAllByRole("button", { name: /Retirer le créneau/ })[1]!);
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByRole("button", { name: "Publier 3 créneaux" })).toBeTruthy();
    expect(publish).not.toHaveBeenCalled();
  });

  it("échec partiel : distingue publiés, à vérifier et refusés, puis ne reprend que ce qui doit l’être, avec le même identifiant", async () => {
    const done = vi.fn();
    const publish = vi.spyOn(service, "publishSlot")
      .mockResolvedValueOnce()
      .mockRejectedValueOnce(new AppError("network", "Connexion perdue"))
      .mockRejectedValueOnce(new AppError("invalid_data", "chevauchement"))
      .mockResolvedValueOnce()
      // Reprise du créneau « à vérifier » : le serveur reconnaît l'identifiant, sans doublon.
      .mockResolvedValueOnce();
    render(<SlotBatch client={createFakeSupabase().client} onPublished={done} />);
    prepare();
    fireEvent.click(screen.getByRole("button", { name: "Publier 4 créneaux" }));
    expect(await screen.findByText("2 publiés, 1 à vérifier, 1 refusé, 0 non envoyé.")).toBeTruthy();
    expect(publish).toHaveBeenCalledTimes(4);
    expect(done).toHaveBeenCalledTimes(1);
    const lostId = publish.mock.calls[1]![1].p_id;
    // Tant qu'un créneau est à vérifier, pas de nouvelle préparation (elle changerait les identifiants).
    expect((screen.getByRole("button", { name: "Préparer un nouveau lot" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Reprendre la publication (1)" }));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(5));
    expect(publish.mock.calls[4]![1].p_id).toBe(lostId);
    expect(await screen.findByText("3 publiés, 0 à vérifier, 1 refusé, 0 non envoyé.")).toBeTruthy();
    // Le créneau refusé n'est jamais rejoué : il peut seulement être retiré.
    expect(screen.queryByRole("button", { name: /Reprendre/ })).toBeNull();
    expect(screen.getByText(/Refusé : chevauche un créneau existant/)).toBeTruthy();
  });

  it("refuse un lot de plus de 20 créneaux sans rien envoyer", () => {
    const publish = vi.spyOn(service, "publishSlot");
    render(<SlotBatch client={createFakeSupabase().client} onPublished={vi.fn()} />);
    pickDate("Jour", "2030-12-02");
    chooseValue("Début", "08:00");
    chooseValue("Fin", "19:00");
    fireEvent.click(screen.getByRole("button", { name: "Préparer les créneaux" }));
    expect(screen.getByText(/20 au plus/)).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Créneaux proposés" })).toBeNull();
    expect(publish).not.toHaveBeenCalled();
  });
});
