import { vi } from "vitest";
// Fuseau fixé avant tout import (les formateurs Intl le lisent à leur création) : Paris, avec changement d'heure.
vi.hoisted(() => { (globalThis as unknown as { process: { env: Record<string, string> } }).process.env.TZ = "Europe/Paris"; });
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createFakeSupabase } from "../../test/fakeSupabase";
import * as professionals from "../service";
import * as service from "./service";
import { Agenda } from "./Agenda";
import AppointmentsArea from "./AppointmentsArea";
import {
  addDays,
  buildEntries,
  entriesOn,
  periodDays,
  periodLabel,
  shiftPeriod,
  weekStart,
  zoneLabel,
} from "./agendaDates";
import type { Appointment, Slot } from "./types";

const client = createFakeSupabase().client;
const appt = (over: Partial<Appointment>): Appointment => ({
  id: "a1", role: "professional", owner_id: "owner", professional_id: "pro", professional_name: "Cabinet",
  owner_name: "Camille", category: "veterinaire", city: "Lille", pet_id: null, pet_name: "Luna", pet_species: "Chien",
  pet_breed: null, pet_age: null, share_pet: true, service_name: "Consultation", unit: "consultation", price_cents: 4500,
  slot_id: "s1", starts_at: "2030-12-02T09:00:00Z", ends_at: "2030-12-02T10:00:00Z", status: "confirmed",
  message: null, professional_note: null, cancel_note: null, cancelled_by: null, created_at: "", updated_at: "",
  ...over,
});
const slot = (id: string, starts_at: string, ends_at: string, available = true): Slot => ({ id, starts_at, ends_at, available });

describe("dates de l'agenda", () => {
  it("semaine du lundi au dimanche, à cheval sur deux mois et deux années", () => {
    expect(weekStart("2026-12-31")).toBe("2026-12-28");
    expect(periodDays("semaine", "2027-01-03")).toEqual([
      "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03",
    ]);
    expect(periodLabel("semaine", "2026-12-30")).toBe("28 déc. → 3 janv. 2027");
    expect(periodLabel("jour", "2026-11-30")).toBe("Lundi 30 novembre 2026");
  });

  it("période précédente ou suivante, y compris autour du changement d'heure", () => {
    expect(shiftPeriod("jour", "2026-10-25", 1)).toBe("2026-10-26");
    expect(shiftPeriod("jour", "2026-03-01", -1)).toBe("2026-02-28");
    expect(shiftPeriod("semaine", "2026-10-28", -1)).toBe("2026-10-19");
    expect(shiftPeriod("semaine", "2026-10-21", 1)).toBe("2026-10-26");
    expect(addDays("2026-03-28", 2)).toBe("2026-03-30");
  });

  it("affiche le fuseau et signale le changement d'heure de la période", () => {
    expect(zoneLabel("jour", "2026-12-01", "Europe/Paris")).toBe("Heures affichées dans ton fuseau : Europe/Paris (UTC+1).");
    expect(zoneLabel("jour", "2026-07-01", "Europe/Paris")).toContain("(UTC+2)");
    expect(zoneLabel("semaine", "2026-10-21", "Europe/Paris")).toContain("Changement d’heure sur cette période : UTC+2 puis UTC+1.");
  });

  it("un rendez-vous qui traverse minuit apparaît les deux jours, avec veille et lendemain", () => {
    // 23:30 → 00:30, heure de Paris, la nuit du passage à l'heure d'hiver (journée de 25 heures).
    const entries = buildEntries([], [appt({ starts_at: "2026-10-25T22:30:00Z", ends_at: "2026-10-25T23:30:00Z" })]);
    expect(entriesOn(entries, "2026-10-25")[0]).toMatchObject({ time: "23:30 → 00:30 (lendemain)", toAfter: true, fromBefore: false });
    expect(entriesOn(entries, "2026-10-26")[0]).toMatchObject({ time: "23:30 (veille) → 00:30", fromBefore: true, toAfter: false });
    expect(entriesOn(entries, "2026-10-24")).toEqual([]);
    expect(entriesOn(entries, "2026-10-27")).toEqual([]);
  });

  it("un créneau qui finit à minuit pile reste sur son jour", () => {
    const entries = buildEntries([slot("s", "2026-12-01T22:00:00Z", "2026-12-01T23:00:00Z")], []);
    expect(entriesOn(entries, "2026-12-01")).toHaveLength(1);
    expect(entriesOn(entries, "2026-12-02")).toEqual([]);
  });

  it("regroupe créneaux libres, demandés et confirmés, sans les demandes envoyées ni closes", () => {
    const entries = buildEntries(
      [
        slot("libre", "2030-12-02T08:00:00Z", "2030-12-02T08:30:00Z"),
        slot("demande", "2030-12-02T10:00:00Z", "2030-12-02T10:30:00Z"),
        slot("s1", "2030-12-02T09:00:00Z", "2030-12-02T10:00:00Z", false),
      ],
      [
        appt({}),
        appt({ id: "p", slot_id: "demande", status: "pending" }),
        appt({ id: "c", slot_id: "demande", status: "countered" }),
        appt({ id: "refus", slot_id: "libre", status: "declined" }),
        appt({ id: "envoi", slot_id: "libre", status: "pending", role: "owner" }),
        appt({ id: "passe", slot_id: "ancien", starts_at: "2030-11-01T09:00:00Z", ends_at: "2030-11-01T10:00:00Z" }),
      ],
    );
    expect(entries.map((e) => [e.key, e.kind])).toEqual([
      ["rdv:passe", "confirme"],
      ["slot:libre", "libre"],
      ["slot:s1", "confirme"],
      ["slot:demande", "demande"],
    ]);
    expect(entries[3]!.requests.map((r) => r.id)).toEqual(["p", "c"]);
  });
});

describe("écran agenda", () => {
  beforeEach(() => {
    vi.spyOn(professionals, "ownProfessional").mockResolvedValue({ active: true } as never);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.location.hash = "";
  });

  const data = () => {
    vi.spyOn(service, "listSlots").mockResolvedValue([
      slot("libre", "2030-12-02T08:00:00Z", "2030-12-02T08:30:00Z"),
      slot("demande", "2030-12-02T13:00:00Z", "2030-12-02T13:30:00Z"),
      slot("s1", "2030-12-02T09:00:00Z", "2030-12-02T10:00:00Z", false),
    ]);
    vi.spyOn(service, "listAppointments").mockResolvedValue([
      appt({}),
      appt({ id: "p", slot_id: "demande", status: "pending", owner_name: "Jules", service_name: "Vaccin" }),
    ]);
  };

  it("vue jour : statuts distincts, détail et conversation qui ramènent au même jour", async () => {
    data();
    render(<Agenda client={client} owner="pro" period="jour" date="2030-12-02" onPeriod={() => {}} />);
    const list = await screen.findByRole("list", { name: "Lundi 2 décembre" });
    const items = within(list).getAllByRole("listitem");
    expect(items.map((li) => li.querySelector(".fx-status")!.textContent)).toEqual([
      "Créneau libre", "Rendez-vous confirmé", "Demande à traiter",
    ]);
    expect(within(items[1]!).getByText("Consultation · Camille · Luna")).toBeTruthy();
    expect(within(items[1]!).getByRole("link", { name: "Voir le détail" }).getAttribute("href"))
      .toBe("#/services?vue=rendez-vous&rendezvous=a1&depuis=agenda&date=2030-12-02");
    expect(within(items[2]!).getByRole("link", { name: "Conversation" }).getAttribute("href"))
      .toBe("#/services?vue=conversation&rendezvous=p&depuis=agenda&date=2030-12-02");
    expect(within(items[2]!).queryByRole("button", { name: "Fermer ce créneau" })).toBeNull();
    expect(within(items[2]!).getByText(/traite d’abord ses demandes/)).toBeTruthy();
    expect(within(items[1]!).queryByRole("button", { name: "Fermer ce créneau" })).toBeNull();
    expect(screen.getByText("Heures affichées dans ton fuseau : Europe/Paris (UTC+1).")).toBeTruthy();
  });

  it("ferme un créneau libre avec la fonction existante, et affiche le refus du serveur", async () => {
    data();
    const close = vi.spyOn(service, "closeSlot").mockRejectedValueOnce(new Error("Traite d’abord")).mockResolvedValueOnce();
    render(<Agenda client={client} owner="pro" period="jour" date="2030-12-02" onPeriod={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Fermer ce créneau" }));
    expect(await screen.findByText(/Le créneau n’a pas pu être fermé/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Fermer ce créneau" }));
    await waitFor(() => expect(close).toHaveBeenLastCalledWith(client, "libre"));
    expect(await screen.findByText("Créneau fermé.")).toBeTruthy();
  });

  it("vue semaine : sept jours, navigation et retour à aujourd'hui sans recharger", async () => {
    data();
    const onPeriod = vi.fn();
    render(<Agenda client={client} owner="pro" period="semaine" date="2030-12-04" onPeriod={onPeriod} />);
    expect(await screen.findByRole("heading", { name: "2 déc. → 8 déc. 2030" })).toBeTruthy();
    expect(screen.getAllByRole("region")).toHaveLength(7);
    expect(screen.getAllByText("Rien de prévu")).toHaveLength(6);
    fireEvent.click(screen.getByRole("button", { name: "Semaine précédente" }));
    expect(onPeriod).toHaveBeenLastCalledWith("semaine", "2030-11-25");
    fireEvent.click(screen.getByRole("button", { name: "Semaine suivante" }));
    expect(onPeriod).toHaveBeenLastCalledWith("semaine", "2030-12-09");
    fireEvent.click(screen.getByRole("button", { name: "Aujourd’hui" }));
    expect(onPeriod).toHaveBeenLastCalledWith("semaine", undefined);
    fireEvent.click(screen.getByRole("button", { name: /Lundi 2 décembre/ }));
    expect(onPeriod).toHaveBeenLastCalledWith("jour", "2030-12-02");
    fireEvent.click(screen.getByRole("button", { name: "Jour" }));
    expect(onPeriod).toHaveBeenLastCalledWith("jour", "2030-12-04");
    expect(service.listSlots).toHaveBeenCalledTimes(1);
  });

  it("chargement, erreur avec reprise, puis période vide", async () => {
    let fail!: (e: Error) => void;
    vi.spyOn(service, "listSlots")
      .mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }))
      .mockResolvedValue([]);
    vi.spyOn(service, "listAppointments").mockResolvedValue([]);
    render(<Agenda client={client} owner="pro" period="jour" date="2030-12-02" onPeriod={() => {}} />);
    expect(screen.getByText("Chargement de l’agenda…")).toBeTruthy();
    fail(new Error("réseau"));
    fireEvent.click(await screen.findByRole("button", { name: "Réessayer" }));
    expect(await screen.findByText("Rien de prévu ce jour-là")).toBeTruthy();
    expect(screen.getByText("Aucun créneau publié ni rendez-vous sur cette période.")).toBeTruthy();
  });

  it("publie un créneau avec le formulaire existant, prérempli sur le jour affiché", async () => {
    vi.spyOn(service, "listSlots").mockResolvedValue([]);
    vi.spyOn(service, "listAppointments").mockResolvedValue([]);
    const publish = vi.spyOn(service, "publishSlot").mockResolvedValue();
    render(<Agenda client={client} owner="pro" period="jour" date="2030-12-02" onPeriod={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Publier un créneau" }));
    expect(screen.getByRole("button", { name: "Début du créneau" }).textContent).toContain("09:00");
    fireEvent.click(screen.getByRole("button", { name: "Publier le créneau" }));
    await waitFor(() => expect(publish).toHaveBeenCalledWith(client, expect.objectContaining({
      p_starts: "2030-12-02T08:00:00.000Z", p_ends: "2030-12-02T08:30:00.000Z",
    })));
    expect(await screen.findByText("Créneau publié.")).toBeTruthy();
  });
});

describe("retours vers l'écran d'origine", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.location.hash = "";
  });
  const area = (hash: string) => {
    window.location.hash = hash;
    return render(<AppointmentsArea client={client} owner="pro" params={new URLSearchParams(hash.split("?")[1])} pets={[]} />);
  };

  it("détail ouvert depuis l'agenda : retour à la même semaine", async () => {
    vi.spyOn(service, "listAppointments").mockResolvedValue([appt({})]);
    vi.spyOn(service, "listSlots").mockResolvedValue([]);
    area("#/services?vue=rendez-vous&rendezvous=a1&depuis=agenda&periode=semaine&date=2030-12-04");
    expect((await screen.findByRole("link", { name: /Écrire au propriétaire/ })).getAttribute("href"))
      .toBe("#/services?vue=conversation&rendezvous=a1&depuis=agenda&periode=semaine&date=2030-12-04&etape=detail");
    expect(screen.getByRole("button", { name: /Agenda/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Agenda/ }));
    expect(window.location.hash).toBe("#/services?vue=agenda&periode=semaine&date=2030-12-04");
  });

  it("conversation ouverte depuis le détail : retour au détail, qui garde l'onglet des demandes", () => {
    area("#/services?vue=conversation&rendezvous=a1&depuis=demandes&onglet=passees&etape=detail");
    fireEvent.click(screen.getByRole("button", { name: /Retour à la demande/ }));
    expect(window.location.hash).toBe("#/services?vue=rendez-vous&rendezvous=a1&depuis=demandes&onglet=passees");
  });

  it("conversation ouverte depuis la liste : retour direct à l'onglet", () => {
    area("#/services?vue=conversation&rendezvous=a1&depuis=demandes&onglet=a-venir");
    fireEvent.click(screen.getByRole("button", { name: /Demandes reçues/ }));
    expect(window.location.hash).toBe("#/services?vue=demandes&onglet=a-venir");
  });

  it("détail ouvert depuis un onglet des demandes : retour au même onglet", () => {
    vi.spyOn(service, "listAppointments").mockResolvedValue([]);
    area("#/services?vue=rendez-vous&rendezvous=a1&depuis=demandes&onglet=passees");
    fireEvent.click(screen.getByRole("button", { name: /Demandes reçues/ }));
    expect(window.location.hash).toBe("#/services?vue=demandes&onglet=passees");
  });
});

it('un créneau réservé hors des demandes chargées reste occupé et ne peut pas être fermé',async()=>{
 vi.spyOn(professionals,'ownProfessional').mockResolvedValue({active:true} as never);
 vi.spyOn(service,'listSlots').mockResolvedValue([slot('reserved','2030-12-02T08:00:00Z','2030-12-02T09:00:00Z',false)]);
 vi.spyOn(service,'listAppointments').mockResolvedValue([]);
 const entries=buildEntries([slot('reserved','2030-12-02T08:00:00Z','2030-12-02T09:00:00Z',false)],[]);
 expect(entries[0]?.kind).toBe('occupe');
 try {
  render(<Agenda client={client} owner="pro" period="jour" date="2030-12-02" onPeriod={()=>{}}/>);
  expect(await screen.findByText('Créneau occupé')).toBeTruthy();
  expect(screen.queryByText('Créneau libre')).toBeNull();
  expect(screen.queryByRole('button',{name:'Fermer ce créneau'})).toBeNull();
 }finally{cleanup();vi.restoreAllMocks();}
});

it.each(['09:15','22:00'])('publie depuis le calendrier à %s sans restriction aux demi-heures',async time=>{
 const publish=vi.spyOn(service,'publishSlot').mockResolvedValue('slot' as never);
 const done=vi.fn();
 try {
  const {PublishSlotForm}=await import('./Slots');
  render(<PublishSlotForm client={client} initialStart="2030-12-02T09:00" onPublished={done}/>);
  fireEvent.click(screen.getByRole('button',{name:'Début du créneau'}));
  fireEvent.click(screen.getByRole('button',{name:'lundi 2 décembre'}));
  const [h,m]=time.split(':');
  fireEvent.change(screen.getByLabelText('Heures'),{target:{value:h}});
  fireEvent.change(screen.getByLabelText('Minutes'),{target:{value:m}});
  fireEvent.click(screen.getByRole('button',{name:'Choisir cette heure'}));
  fireEvent.click(screen.getByRole('button',{name:'Publier le créneau'}));
  await waitFor(()=>expect(publish).toHaveBeenCalledWith(client,expect.objectContaining({p_starts:new Date(`2030-12-02T${time}`).toISOString()})));
  expect(done).toHaveBeenCalledTimes(1);
 }finally{cleanup();vi.restoreAllMocks();}
});
