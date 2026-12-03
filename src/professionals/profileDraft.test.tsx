import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase } from "../test/fakeSupabase";
import ProfessionalProfile from "./ProfessionalProfile";
import * as service from "./service";
import { keepDraft, readDraft } from "./profileDraft";
import { endSessionMemory } from "../app/sessionMemory";
import { LeaveGuardHost } from "../app/tools/LeaveGuard";
import type { OwnProfessional } from "./types";

const owner = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const saved: OwnProfessional = {
  user_id: owner, name: "Cabinet des Tilleuls", category: "veterinaire", city: "Lille", bio: "Consultations pour chiens et chats.",
  species: ["chien", "chat"], hours: "", accessibility: "", phone: null, website: null,
  services: [{ name: "Consultation", unit: "consultation", price_cents: 4500 }], latitude: 50.63, longitude: 3.06, active: true, updated_at: "",
};
const bio = () => screen.getByLabelText("Présentation") as HTMLTextAreaElement;
const open = (who = owner) => render(<><LeaveGuardHost /><ProfessionalProfile client={createFakeSupabase().client} owner={who} /></>);
const longText = "Une longue présentation, rédigée mais pas encore enregistrée.";

beforeEach(() => { vi.spyOn(service, "ownProfessional").mockResolvedValue(saved); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); endSessionMemory(); window.history.replaceState(null, "", "/"); });

describe("brouillon du profil professionnel", () => {
  it("ne montre jamais le brouillon d’un autre compte, et le détruit", () => {
    keepDraft(owner, { bio: "x" });
    expect(readDraft(other)).toBeNull();
    expect(readDraft(owner)).toBeNull();
  });

  it("au retour, distingue le brouillon du profil enregistré, puis le reprend", async () => {
    const first = open();
    await screen.findByLabelText("Présentation");
    fireEvent.change(bio(), { target: { value: longText } });
    first.unmount();
    open();
    expect(await screen.findByText("Brouillon non enregistré")).toBeTruthy();
    expect(screen.getByText(/recharger ou fermer la page le perd/)).toBeTruthy();
    expect(bio().value).toBe(saved.bio);
    fireEvent.click(screen.getByRole("button", { name: "Reprendre le brouillon" }));
    expect(bio().value).toBe(longText);
    expect(screen.queryByText("Brouillon non enregistré")).toBeNull();
  });

  it("abandonner efface le brouillon ; un autre compte ne le voit pas", async () => {
    const first = open();
    await screen.findByLabelText("Présentation");
    fireEvent.change(bio(), { target: { value: longText } });
    first.unmount();
    const second = open(other);
    await screen.findByLabelText("Présentation");
    expect(screen.queryByText("Brouillon non enregistré")).toBeNull();
    second.unmount();
    // Le brouillon du premier compte a été détruit à l'ouverture par l'autre compte.
    const third = open();
    await screen.findByLabelText("Présentation");
    expect(screen.queryByText("Brouillon non enregistré")).toBeNull();
    fireEvent.change(bio(), { target: { value: longText } });
    third.unmount();
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Abandonner le brouillon" }));
    expect(bio().value).toBe(saved.bio);
    cleanup();
    open();
    await screen.findByLabelText("Présentation");
    expect(screen.queryByText("Brouillon non enregistré")).toBeNull();
  });

  it("un enregistrement confirmé efface le brouillon", async () => {
    const save = vi.spyOn(service, "saveProfessional").mockResolvedValue({} as never);
    const first = open();
    await screen.findByLabelText("Présentation");
    fireEvent.change(bio(), { target: { value: longText } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer mon activité" }));
    expect(await screen.findByText("Profil publié dans l’annuaire bêta")).toBeTruthy();
    expect(save).toHaveBeenCalledTimes(1);
    first.unmount();
    open();
    await screen.findByLabelText("Présentation");
    expect(screen.queryByText("Brouillon non enregistré")).toBeNull();
  });

  it("réponse incertaine : relit le profil avant d’annoncer un succès, sans renvoyer", async () => {
    const save = vi.spyOn(service, "saveProfessional").mockRejectedValue(new Error("réseau"));
    open();
    await screen.findByLabelText("Présentation");
    fireEvent.change(bio(), { target: { value: longText } });
    // Le serveur avait bien enregistré : la relecture le montre.
    vi.mocked(service.ownProfessional).mockResolvedValue({ ...saved, bio: longText });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer mon activité" }));
    expect(await screen.findByText("Profil publié dans l’annuaire bêta")).toBeTruthy();
    expect(save).toHaveBeenCalledTimes(1);
    expect(readDraft(owner)).toBeNull();
  });

  it("échec confirmé par la relecture : erreur, saisie et brouillon conservés, aucun renvoi", async () => {
    const save = vi.spyOn(service, "saveProfessional").mockRejectedValue(new Error("refus"));
    open();
    await screen.findByLabelText("Présentation");
    fireEvent.change(bio(), { target: { value: longText } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer mon activité" }));
    expect(await screen.findByText(/n’a pas été enregistrée/)).toBeTruthy();
    expect(screen.queryByText("Profil publié dans l’annuaire bêta")).toBeNull();
    expect(bio().value).toBe(longText);
    expect(readDraft<{ bio: string }>(owner)?.form.bio).toBe(longText);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  });

  it("la sortie du formulaire reste demandée, et la déconnexion détruit le brouillon", async () => {
    open();
    await screen.findByLabelText("Présentation");
    fireEvent.change(bio(), { target: { value: longText } });
    act(() => {
      const oldURL = window.location.href;
      window.history.pushState(null, "", "#/services");
      window.dispatchEvent(new HashChangeEvent("hashchange", { oldURL, newURL: window.location.href }));
    });
    expect(screen.getByRole("alertdialog", { name: "Quitter sans enregistrer ?" })).toBeTruthy();
    endSessionMemory();
    expect(readDraft(owner)).toBeNull();
  });

  it("ne stocke rien dans le navigateur", async () => {
    const local = vi.spyOn(Storage.prototype, "setItem");
    open();
    await screen.findByLabelText("Présentation");
    fireEvent.change(bio(), { target: { value: longText } });
    expect(local).not.toHaveBeenCalled();
  });
});
