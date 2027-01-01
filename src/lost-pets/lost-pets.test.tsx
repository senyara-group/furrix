import {
  within,
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase, fakeSession } from "../test/fakeSupabase";
import { pickDate } from "../test/pickers";
import type { PetRow } from "../types/database";
import type { LostAlert, LostForm, LocalNotification, LostSighting } from "./types";
import LostPetsArea from "./LostPetsArea";
import { useLocalAlertUnread } from "./useLocalAlertUnread";
function LocalAlertNotice({ client, owner }: { client: Parameters<typeof useLocalAlertUnread>[0]; owner: string }) {
  return useLocalAlertUnread(client, owner) ? <aside role="status">alerte</aside> : null;
}
import * as api from "./service";
import * as geo from "../meetings/location";
import * as cities from '../places/cities';
const owner = fakeSession().user.id;
const pet: PetRow = {
  id: "22222222-2222-4222-8222-222222222222",
  owner_id: owner,
  name: "Luna",
  species: "chien",
  breed: null,
  age: null,
  gender: null,
  purpose: null,
  city: "Lille",
  bio: null,
  photos: [],
  verified: false,
  created_at: "",
};
const alert: LostAlert = {
  id: "33333333-3333-4333-8333-333333333333",
  reporter_id: owner,
  pet_id: pet.id,
  display_name: "Luna",
  species: "chien",
  city: "Lille",
  latitude: 50.63,
  longitude: 3.06,
  last_seen_at: "2026-11-17T10:00:00Z",
  description: "Collier bleu",
  instructions: null,
  photo_path: null,
  radius_km: 25,
  status: "lost",
  is_mine: false,
};
const form: LostForm = {
  petId: pet.id,
  city: "Lille",
  latitude: "50.632345",
  longitude: "3.061234",
  seenAt: "2026-11-17T10:00",
  description: "Collier bleu",
  instructions: "Ne pas courir",
  radius: "25",
  photo: true,
};
beforeEach(() => {
  window.history.replaceState(null, "", "/#/animaux-perdus");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});
function setup() {
  vi.spyOn(api, "listLost").mockResolvedValue([alert]);
  vi.spyOn(api, "listNotifications").mockResolvedValue([]);
  vi.spyOn(api, "listSightings").mockResolvedValue([]);
  return createFakeSupabase();
}
describe("animaux perdus : validation et publication", () => {
  it('une ville choisie remplace une localisation ancienne encore en cours', async () => {
    const fake=setup();let finish!: (p: geo.ApproximatePosition) => void;
    vi.spyOn(geo,'approximateLocation').mockImplementation(()=>new Promise(r=>{finish=r;}));
    vi.spyOn(cities,'searchCities').mockResolvedValue([{name:'Paris',postcode:'75000',department:'75',latitude:48.86,longitude:2.35}]);
    render(<LostPetsArea client={fake.client} owner={owner} pets={[pet]} />);
    fireEvent.click(screen.getByRole('button',{name:'Déclarer une disparition'}));
    fireEvent.click(screen.getByRole('button',{name:'Utiliser ma position actuelle comme dernière zone connue'}));
    const input=screen.getByRole('combobox',{name:'Ville ou commune'});
    fireEvent.focus(input);fireEvent.change(input,{target:{value:'Pa'}});
    fireEvent.click(await screen.findByRole('option',{name:/Paris/}));
    await act(async()=>finish({latitude:50.63,longitude:3.06}));
    expect((screen.getByLabelText('Latitude de la zone') as HTMLInputElement).value).toBe('48.86');
    expect((screen.getByLabelText('Longitude de la zone') as HTMLInputElement).value).toBe('2.35');
  });
  it("arrondit avant envoi et refuse zone absente, future date et texte trop long", () => {
    expect(api.validateLostForm(form)).toMatchObject({
      p_lat: 50.63,
      p_lng: 3.06,
    });
    expect(() => api.validateLostForm({ ...form, latitude: "" })).toThrow();
    expect(() => api.validateLostForm({ ...form, latitude: "91" })).toThrow();
    expect(() =>
      api.validateLostForm({ ...form, seenAt: "2099-01-01T00:00" }),
    ).toThrow();
    expect(() =>
      api.validateLostForm({ ...form, description: "x".repeat(1501) }),
    ).toThrow();
  });
  it("bloque une déclaration incomplète avant toute écriture", async () => {
    const fake = setup(),
      publish = vi.spyOn(api, "publishLost");
    render(<LostPetsArea client={fake.client} owner={owner} pets={[pet]} />);
    fireEvent.click(
      screen.getByRole("button", { name: "Déclarer une disparition" }),
    );
    fireEvent.change(screen.getByLabelText("Consignes d’approche", { exact: false }), { target: { value: "Ne pas courir après lui." } });
    fireEvent.click(
      screen.getByRole("button", { name: "Publier l’alerte locale" }),
    );
    // Résumé avec un lien par champ, focus sur le premier champ en erreur, saisie conservée.
    const summary = (await screen.findByText("Corrige ces informations avant d’enregistrer")).closest("[role=alert]") as HTMLElement;
    const links = within(summary).getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(links).toEqual(["#lost-latitude", "#lost-longitude", "#lost-description"]);
    expect(document.activeElement).toBe(screen.getByLabelText("Latitude de la zone"));
    expect(screen.getByLabelText("Latitude de la zone").getAttribute("aria-invalid")).toBe("true");
    expect((screen.getByLabelText("Consignes d’approche", { exact: false }) as HTMLTextAreaElement).value).toBe("Ne pas courir après lui.");
    // Un lien du résumé amène au champ, sans changer l'adresse de la page.
    const hash = window.location.hash;
    fireEvent.click(within(summary).getByRole("link", { name: /Description et signes distinctifs/ }));
    expect(document.activeElement).toBe(screen.getByLabelText("Description et signes distinctifs"));
    expect(window.location.hash).toBe(hash);
    // La frappe ne déplace pas le focus.
    fireEvent.change(screen.getByLabelText("Description et signes distinctifs"), { target: { value: "Chat roux" } });
    expect(document.activeElement).toBe(screen.getByLabelText("Description et signes distinctifs"));
    expect(publish).not.toHaveBeenCalled();
  });
  it("garde le même identifiant et le formulaire après une réponse perdue", async () => {
    const fake = setup(),
      publish = vi
        .spyOn(api, "publishLost")
        .mockRejectedValue(new Error("réseau"));
    render(<LostPetsArea client={fake.client} owner={owner} pets={[pet]} />);
    fireEvent.click(
      screen.getByRole("button", { name: "Déclarer une disparition" }),
    );
    for (const [label, value] of [
      ["Latitude de la zone", "50.63"],
      ["Longitude de la zone", "3.06"],
      ["Description et signes distinctifs", "Collier bleu"],
    ] as const)
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    pickDate("Vu pour la dernière fois", "2026-11-17", "10:00");
    fireEvent.click(
      screen.getByRole("button", { name: "Publier l’alerte locale" }),
    );
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    await screen.findByRole("alert");
    fireEvent.click(
      screen.getByRole("button", { name: "Publier l’alerte locale" }),
    );
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(2));
    expect(publish.mock.calls[0]![1].p_id).toBe(publish.mock.calls[1]![1].p_id);
    expect(publish.mock.calls[0]![1]).not.toHaveProperty("reporter_id");
  });
});
describe("secteur, notifications et observations", () => {
  it("n’active aucune localisation sans action et laisse le secteur désactivé après refus", async () => {
    const fake = setup();
    vi.spyOn(api, "getSector").mockResolvedValue(null);
    const set = vi.spyOn(api, "setSector");
    const locate = vi
      .spyOn(geo, "approximateLocation")
      .mockRejectedValue(new Error("refus"));
    render(<LostPetsArea client={fake.client} owner={owner} pets={[pet]} />);
    fireEvent.click(screen.getByRole("button", { name: "Mon secteur" }));
    await screen.findByText("Tu ne reçois pas encore les alertes de secteur.");
    expect(locate).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Activer les alertes pour ma zone actuelle",
      }),
    );
    await screen.findByRole("alert");
    expect(set).not.toHaveBeenCalled();
  });
  it("ouvre la notification, marque seulement celle-ci comme lue et affiche l’annonce", async () => {
    const fake = setup();
    const n: LocalNotification = {
      id: "notification",
      user_id: owner,
      alert_id: alert.id,
      kind: "lost_local",
      title: "Luna est recherchée",
      read_at: null,
      created_at: "2026-11-17T10:00:00Z",
    };
    vi.mocked(api.listNotifications).mockResolvedValue([n]);
    const read = vi.spyOn(api, "readNotification").mockResolvedValue();
    render(<LostPetsArea client={fake.client} owner={owner} pets={[pet]} />);
    fireEvent.click(screen.getByRole("button", { name: "Mes notifications" }));
    await screen.findByText(n.title);
    fireEvent.click(screen.getByRole("button", { name: "Consulter l’alerte" }));
    await screen.findByRole("heading", { name: "Luna" });
    expect(read).toHaveBeenCalledWith(fake.client, n.id);
    expect(api.listLost).toHaveBeenCalledWith(
      fake.client,
      "",
      undefined,
      alert.id,
    );
  });
  it("permet une observation sans match et n’affiche pas de coordonnées de contact", async () => {
    const fake = setup(),
      sighting = vi.spyOn(api, "addSighting").mockResolvedValue();
    render(<LostPetsArea client={fake.client} owner={owner} pets={[pet]} />);
    await screen.findByRole("button", { name: "Voir l’alerte" });
    fireEvent.click(screen.getByRole("button", { name: "Voir l’alerte" }));
    await screen.findByRole("heading", { name: "Je l’ai aperçu" });
    fireEvent.change(
      screen.getByLabelText("Observation et précisions utiles"),
      { target: { value: "Au parc près du portail" } },
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Transmettre mon observation" }),
    );
    await screen.findByText("Ton observation a été transmise au propriétaire.");
    expect(sighting).toHaveBeenCalled();
    expect(screen.queryByRole("link", { name: /mailto/ })).toBeNull();
  });
  it("n’affiche pas une alerte après démontage et réponse tardive", async () => {
    const fake = createFakeSupabase();
    let finish!: (n: LocalNotification[]) => void;
    vi.spyOn(api, "listNotifications").mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const view = render(
      <LocalAlertNotice client={fake.client} owner={owner} />,
    );
    view.unmount();
    await act(async () => finish([{ id: "n" } as LocalNotification]));
    expect(screen.queryByRole("status")).toBeNull();
  });
  it("filtre les notifications par propriétaire et ne les écrit pas directement", async () => {
    const fake = createFakeSupabase();
    fake.respond({ data: [], error: null });
    await api.listNotifications(fake.client, owner, true);
    expect(fake.calls).toContainEqual({
      table: "local_notifications",
      op: "eq",
      args: ["user_id", owner],
    });
    expect(fake.calls).toContainEqual({
      table: "local_notifications",
      op: "is",
      args: ["read_at", null],
    });
    expect(fake.calls.some((c) => c.op === "insert")).toBe(false);
  });
});

it('choisit le centre de la commune pour la declaration sans lancer le GPS', async () => {
  const fake = setup();
  const town = vi.spyOn(geo, 'locateTown').mockResolvedValue({latitude:50.63,longitude:3.06,label:'Lille · 59000'});
  const gps = vi.spyOn(geo, 'approximateLocation');
  render(<LostPetsArea client={fake.client} owner={owner} pets={[pet]} />);
  fireEvent.click(screen.getByRole('button',{name:'Déclarer une disparition'}));
  expect(town).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Utiliser le centre de cette commune'}));
  await waitFor(() => expect((screen.getByLabelText('Latitude de la zone') as HTMLInputElement).value).toBe('50.63'));
  expect(gps).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Ville ou commune'),{target:{value:'Roubaix'}});
  expect((screen.getByLabelText('Latitude de la zone') as HTMLInputElement).value).toBe('');
});
it('active volontairement le secteur par commune et peut supprimer sa zone', async () => {
  const fake = setup();
  const sector = {user_id:owner,latitude:50.63,longitude:3.06,radius_km:25,created_at:''};
  vi.spyOn(api,'getSector').mockResolvedValueOnce(null).mockResolvedValueOnce(sector).mockResolvedValueOnce(null);
  const save = vi.spyOn(api,'setSector').mockResolvedValue();
  const gps = vi.spyOn(geo,'approximateLocation');
  vi.spyOn(geo,'locateTown').mockResolvedValue({latitude:50.63,longitude:3.06,label:'Lille'});
  render(<LostPetsArea client={fake.client} owner={owner} pets={[pet]} />);
  fireEvent.click(screen.getByRole('button',{name:'Mon secteur'}));
  await waitFor(() => expect(screen.queryByText('Chargement de ton secteur')).toBeNull());
  fireEvent.change(screen.getByLabelText('Commune de mon secteur'),{target:{value:'Lille'}});
  fireEvent.click(screen.getByRole('button',{name:'Activer les alertes pour cette commune'}));
  await screen.findByText('Ton secteur est enregistré pour les prochaines alertes.');
  expect(save).toHaveBeenCalledWith(fake.client,true,50.63,3.06,25);
  expect(gps).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Désactiver et supprimer ma zone'}));
  await screen.findByText('Ton abonnement est désactivé et ta zone supprimée.');
  expect(save).toHaveBeenLastCalledWith(fake.client,false,undefined,undefined,25);
});
it("confirme le retrait du consentement même si une relecture serait indisponible", async () => {
  const fake = setup();
  const sector = { user_id: owner, latitude: 50.63, longitude: 3.06, radius_km: 25, created_at: "" };
  const get = vi.spyOn(api, "getSector").mockResolvedValueOnce(sector).mockRejectedValue(new Error("réseau"));
  const save = vi.spyOn(api, "setSector").mockResolvedValue();
  render(<LostPetsArea client={fake.client} owner={owner} pets={[pet]} />);
  fireEvent.click(screen.getByRole("button", { name: "Mon secteur" }));
  fireEvent.click(await screen.findByRole("button", { name: "Désactiver et supprimer ma zone" }));
  expect(await screen.findByText("Ton abonnement est désactivé et ta zone supprimée.")).toBeTruthy();
  expect(screen.getByText("Tu ne reçois pas encore les alertes de secteur.")).toBeTruthy();
  expect(screen.queryByText("Secteur non confirmé")).toBeNull();
  expect(save).toHaveBeenCalledTimes(1);
  expect(get).toHaveBeenCalledTimes(1);
});

it("ne conserve pas une confirmation antérieure après un échec de modification du secteur", async () => {
  const fake = setup();
  const sector = { user_id: owner, latitude: 50.63, longitude: 3.06, radius_km: 25, created_at: "" };
  vi.spyOn(api, "getSector").mockResolvedValueOnce(null).mockResolvedValue(sector);
  vi.spyOn(geo, "approximateLocation").mockResolvedValue({ latitude: 50.63, longitude: 3.06 });
  vi.spyOn(api, "setSector").mockResolvedValueOnce().mockRejectedValueOnce(new Error("réseau"));
  render(<LostPetsArea client={fake.client} owner={owner} pets={[pet]} />);
  fireEvent.click(screen.getByRole("button", { name: "Mon secteur" }));
  await screen.findByText("Tu ne reçois pas encore les alertes de secteur.");
  fireEvent.click(screen.getByRole("button", { name: "Activer les alertes pour ma zone actuelle" }));
  await screen.findByText("Ton secteur est enregistré pour les prochaines alertes.");
  fireEvent.click(screen.getByRole("button", { name: "Désactiver et supprimer ma zone" }));
  expect(await screen.findByText("Secteur non confirmé")).toBeTruthy();
  expect(screen.queryByText("Ton secteur est enregistré pour les prochaines alertes.")).toBeNull();
  expect(screen.getByText(/Abonnement actif : rayon maximal 25 km/)).toBeTruthy();
});

it('demande confirmation avant de retirer une annonce', async () => {
  const fake=setup(); vi.mocked(api.listLost).mockResolvedValue([{...alert,is_mine:true}]);
  const update=vi.spyOn(api,'updateLost').mockResolvedValue();
  render(<LostPetsArea client={fake.client} owner={owner} pets={[pet]} />);
  fireEvent.click(await screen.findByRole('button',{name:'Voir l’alerte de mon animal'}));
  fireEvent.click(await screen.findByRole('button',{name:'Clôturer sans retour'}));
  expect(update).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Confirmer'}));
  await waitFor(()=>expect(update).toHaveBeenCalledWith(fake.client,alert.id,alert.description,'','closed'));
});
it('marque une notification obsolete comme lue sans afficher une annonce retiree', async () => {
  const fake=setup();
  vi.mocked(api.listNotifications).mockResolvedValue([{id:'old',user_id:owner,alert_id:alert.id,kind:'lost_local',title:'Ancienne alerte',read_at:null,created_at:alert.last_seen_at}]);
  vi.mocked(api.listLost).mockImplementation(async (_client,_city,_after,id)=>id?[]:[alert]);
  const read=vi.spyOn(api,'readNotification').mockResolvedValue();
  const refresh=vi.fn();window.addEventListener('furrix:notifications-read',refresh);
  try {
    render(<LostPetsArea client={fake.client} owner={owner} pets={[pet]} />);
    fireEvent.click(screen.getByRole('button',{name:'Mes notifications'}));
    fireEvent.click(await screen.findByRole('button',{name:'Consulter l’alerte'}));
    await screen.findByText('Cette alerte a été retirée ou n’est plus disponible.');
    expect(read).toHaveBeenCalledWith(fake.client,'old');expect(refresh).toHaveBeenCalledTimes(1);
  } finally {window.removeEventListener('furrix:notifications-read',refresh);}
});
it('explique un service non installe et ne propose pas de publication', async () => {
  const fake=setup();vi.mocked(api.listLost).mockRejectedValue({code:'PGRST202'});
  render(<LostPetsArea client={fake.client} owner={owner} pets={[pet]} />);
  await screen.findByText('Les alertes locales se préparent');
  expect((screen.getByRole('button',{name:'Déclarer une disparition'}) as HTMLButtonElement).disabled).toBe(true);
});

it('ajoute la page suivante sans effacer les alertes deja consultees', async () => {
  const fake=setup();const first=Array.from({length:30},(_,i)=>({...alert,id:'a'+i,display_name:'Animal '+i}));
  vi.mocked(api.listLost).mockImplementation(async (_client,_city,after)=>after?[{...alert,id:'next',display_name:'Dernier animal'}]:first);
  render(<LostPetsArea client={fake.client} owner={owner} pets={[pet]} />);
  fireEvent.click(await screen.findByRole('button',{name:'Voir la suite'}));
  await screen.findByRole('heading',{name:'Dernier animal'});
  expect(screen.getByRole('heading',{name:'Animal 0'})).toBeTruthy();
  expect(screen.queryByRole('button',{name:'Voir la suite'})).toBeNull();
});


it("attend la première page d’une nouvelle commune avant d’autoriser sa pagination", async () => {
  const fake = setup();
  const first = Array.from({ length: 30 }, (_, i) => ({ ...alert, id: `old-${i}`, display_name: `Ancien ${i}` }));
  let finish!: (rows: LostAlert[]) => void;
  vi.mocked(api.listLost).mockImplementation(async (_client, city, after) => {
    if (after) return [{ ...alert, id: "wrong", display_name: "Page incorrecte" }];
    if (city === "Paris") return new Promise((resolve) => { finish = resolve; });
    return first;
  });
  render(<LostPetsArea client={fake.client} owner={owner} pets={[pet]} />);
  await screen.findByRole("button", { name: "Voir la suite" });
  fireEvent.change(screen.getByRole("combobox", { name: "Filtrer par commune exacte" }), { target: { value: "Paris" } });
  fireEvent.click(screen.getByRole("button", { name: "Filtrer" }));
  await waitFor(() => expect(finish).toBeTypeOf("function"));
  expect(screen.queryByRole("button", { name: "Voir la suite" })).toBeNull();
  await act(async () => finish([{ ...alert, id: "paris", display_name: "Parisienne" }]));
  expect(await screen.findByRole("heading", { name: "Parisienne" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Ancien 0" })).toBeNull();
  expect(vi.mocked(api.listLost).mock.calls.some(([, , after]) => !!after)).toBe(false);
});

it("réessaie une page suivante avec son curseur sans effacer les alertes déjà chargées", async () => {
  const fake = setup();
  const first = Array.from({ length: 30 }, (_, i) => ({ ...alert, id: `alert-${i}`, display_name: `Animal ${i}` }));
  vi.mocked(api.listLost)
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(new Error("réseau"))
    .mockResolvedValueOnce([{ ...alert, id: "last", display_name: "Dernier animal" }]);
  render(<LostPetsArea client={fake.client} owner={owner} pets={[pet]} />);
  fireEvent.click(await screen.findByRole("button", { name: "Voir la suite" }));
  expect(await screen.findByText("La suite des alertes n’a pas pu être chargée.")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Animal 0" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Réessayer la page suivante" }));
  expect(await screen.findByRole("heading", { name: "Dernier animal" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Animal 0" })).toBeTruthy();
  expect(vi.mocked(api.listLost).mock.calls.slice(1).map((args) => args[2])).toEqual(["alert-29", "alert-29"]);
  expect(screen.queryByText("La suite des alertes n’a pas pu être chargée.")).toBeNull();
});

it("confirme l’observation sans attendre sa relecture et ignore une ancienne lecture tardive", async () => {
  const fake = setup();
  let initial!: (rows: LostSighting[]) => void;
  let fresh!: (rows: LostSighting[]) => void;
  vi.mocked(api.listSightings)
    .mockImplementationOnce(() => new Promise((resolve) => { initial = resolve; }))
    .mockImplementationOnce(() => new Promise((resolve) => { fresh = resolve; }));
  const add = vi.spyOn(api,"addSighting").mockResolvedValue();
  render(<LostPetsArea client={fake.client} owner={owner} pets={[pet]} />);
  fireEvent.click(await screen.findByRole("button", { name: "Voir l’alerte" }));
  await screen.findByRole("heading", { name: "Je l’ai aperçu" });
  expect(screen.queryByText("Aucune observation pour le moment.")).toBeNull();
  fireEvent.change(screen.getByLabelText("Observation et précisions utiles"), { target: { value: "Au parc" } });
  fireEvent.click(screen.getByRole("button", { name: "Transmettre mon observation" }));
  expect(await screen.findByText("Ton observation a été transmise au propriétaire.")).toBeTruthy();
  await waitFor(() => expect(fresh).toBeTypeOf("function"));
  const row: LostSighting = { id: "sighting", alert_id: alert.id, observer_id: owner, seen_at: alert.last_seen_at, city: "Lille", message: "Au parc", created_at: alert.last_seen_at };
  await act(async () => fresh([row]));
  expect(await screen.findByText("Au parc")).toBeTruthy();
  await act(async () => initial([]));
  expect(screen.getByText("Au parc")).toBeTruthy();
  expect(screen.queryByText("Aucune observation pour le moment.")).toBeNull();
  expect(add).toHaveBeenCalledTimes(1);
});

it("distingue l’échec de lecture des observations d’une liste vide et permet une reprise sans nouvel envoi", async () => {
  const fake = setup();
  vi.mocked(api.listSightings)
    .mockRejectedValueOnce(new Error("réseau"))
    .mockResolvedValueOnce([]);
  const add = vi.spyOn(api, "addSighting").mockResolvedValue();
  render(<LostPetsArea client={fake.client} owner={owner} pets={[pet]} />);
  fireEvent.click(await screen.findByRole("button", { name: "Voir l’alerte" }));
  expect(await screen.findByText("Les observations n’ont pas pu être chargées.")).toBeTruthy();
  expect(screen.queryByText("Aucune observation pour le moment.")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Réessayer les observations" }));
  expect(await screen.findByText("Aucune observation pour le moment.")).toBeTruthy();
  expect(add).not.toHaveBeenCalled();
});


it("permet la pagination d’une nouvelle sélection sans attendre une ancienne page en vol", async () => {
  const fake = setup();
  const rows = (prefix: string) => Array.from({ length: 30 }, (_, i) => ({ ...alert, id: `${prefix}-${i}`, display_name: `${prefix} ${i}` }));
  let oldPage!: (items: LostAlert[]) => void;
  let newPage!: (items: LostAlert[]) => void;
  vi.mocked(api.listLost).mockImplementation(async (_client, city, after) => {
    if (!after) return rows(city === "Paris" ? "Paris" : "Lille");
    return new Promise((resolve) => {
      if (city === "Paris") newPage = resolve;
      else oldPage = resolve;
    });
  });
  render(<LostPetsArea client={fake.client} owner={owner} pets={[pet]} />);
  fireEvent.click(await screen.findByRole("button", { name: "Voir la suite" }));
  await waitFor(() => expect(oldPage).toBeTypeOf("function"));
  fireEvent.change(screen.getByRole("combobox", { name: "Filtrer par commune exacte" }), { target: { value: "Paris" } });
  fireEvent.click(screen.getByRole("button", { name: "Filtrer" }));
  await screen.findByRole("heading", { name: "Paris 0" });
  fireEvent.click(screen.getByRole("button", { name: "Voir la suite" }));
  await waitFor(() => expect(newPage).toBeTypeOf("function"));
  await act(async () => oldPage([{ ...alert, id: "old", display_name: "Ancienne page" }]));
  expect(screen.queryByRole("heading", { name: "Ancienne page" })).toBeNull();
  const pending = screen.getByRole("button", { name: /Voir la suite/ });
  expect(pending.getAttribute("aria-busy")).toBe("true");
  fireEvent.click(pending);
  expect(vi.mocked(api.listLost).mock.calls.filter(([, city, after]) => city === "Paris" && !!after)).toHaveLength(1);
  await act(async () => newPage([{ ...alert, id: "new", display_name: "Nouvelle page" }]));
  expect(await screen.findByRole("heading", { name: "Nouvelle page" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Paris 0" })).toBeTruthy();
});
