import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLeaveGuard } from "../app/tools/LeaveGuard";
import { HelpLink } from "../app/tools/HelpLink";
import {
  Alert,
  Button,
  Card,
  Field,
  Input,
  Loading,
  Note,
  OptionGroup,
  PageHeader,
  Segmented,
  Select,
  Stack,
  Textarea,
} from "../design-system";
import type { FurrixClient } from "../services/supabaseClient";
import {
  locateTown,
  approximateLocation,
  LocationError,
  locationMessage,
  type ApproximatePosition,
} from "../meetings/location";
import { ownProfessional, saveProfessional } from "./service";
import { dropDraft, keepDraft, readDraft, type ProfileDraft } from "./profileDraft";
import { ReceivedShortcut } from "./appointments/Received";
import { slotsHref } from "./appointments/types";
import { SetupSteps } from "../app/home/SetupSteps";
import { ErrorSummary, type FieldProblem } from "../validation/ErrorSummary";
import { CityInput } from "../places/CityInput";
import { decimalInput, euroCents, phoneError, phoneInput } from "../validation/numbers";
import {
  categories,
  safeWebsite,
  type Category,
  type OwnProfessional,
  type SaveProfessionalArgs,
} from "./types";
/** `id` : identifiant stable de la prestation, créé dès l'ajout (une copie reçoit le sien). */
export type ServiceDraft = { id: string; name: string; price: string; unit: string };
const newService = (): ServiceDraft => ({ id: crypto.randomUUID(), name: "", price: "", unit: "prestation" });
type Draft = {
  name: string;
  category: Category;
  city: string;
  bio: string;
  species: string[];
  hours: string;
  accessibility: string;
  phone: string;
  website: string;
  active: boolean;
  position: ApproximatePosition | null;
  services: ServiceDraft[];
};
const empty: Draft = {
  name: "",
  category: "veterinaire",
  city: "",
  bio: "",
  species: ["chien", "chat"],
  hours: "",
  accessibility: "",
  phone: "",
  website: "",
  active: false,
  position: null,
  services: [],
};
const emptyDraft = (): Draft => ({ ...empty, services: [newService()] });
const fromProfile = (p: OwnProfessional): Draft => ({
  ...p,
  phone: p.phone ?? "",
  website: p.website ?? "",
  position: { latitude: p.latitude, longitude: p.longitude },
  services: p.services.map((s) => ({
    // Prestation enregistrée avant les identifiants : l'enregistrement suivant lui en attribue un.
    id: s.id ?? crypto.randomUUID(),
    name: s.name,
    unit: s.unit,
    price: s.price_cents === null ? "" : String(s.price_cents / 100),
  })),
});
/** Édition de sa seule activité professionnelle, sans changer son compte personnel. */
/** Nom libre pour une copie : « Toilettage (copie) », puis « (copie 2) »… dans la limite de 100 caractères. */
export function copyName(name: string, taken: string[]) {
  const used = new Set(taken.map((t) => t.trim().toLocaleLowerCase("fr-FR")));
  const base = name.trim() || "Prestation";
  for (let n = 1; n < 100; n++) {
    const suffix = n === 1 ? " (copie)" : ` (copie ${n})`;
    const candidate = base.slice(0, 100 - suffix.length).trimEnd() + suffix;
    if (!used.has(candidate.toLocaleLowerCase("fr-FR"))) return candidate;
  }
  return base.slice(0, 90) + " (copie)";
}
/** Les règles d'enregistrement de l'activité, champ par champ, dans l'ordre du formulaire. */
function problemsOf(form: Draft): FieldProblem[] {
  const list: FieldProblem[] = [];
  if (form.name.trim().length < 2) list.push({ id: "pro-name", label: "Nom", message: "Indique le nom de l’établissement ou de l’activité (2 caractères au moins)." });
  if (form.bio.trim().length < 10) list.push({ id: "pro-bio", label: "Présentation", message: "Présente ton activité en 10 caractères au moins." });
  if (!form.species.length) list.push({ id: "pro-species", label: "Animaux accueillis", message: "Choisis au moins un type d’animal." });
  if (form.city.trim().length < 2) list.push({ id: "pro-city", label: "Ville ou commune", message: "Indique ta ville ou commune." });
  else if (!form.position) list.push({ id: "pro-city", label: "Ville ou commune", message: "Confirme le secteur en recherchant ta ville ou avec ta position." });
  const names = form.services.map((s) => s.name.trim().toLocaleLowerCase("fr-FR"));
  form.services.forEach((s, i) => {
    const n = i + 1;
    if (s.name.trim().length < 2) list.push({ id: `pro-service-${i}-name`, label: `Prestation ${n}`, message: "Donne un nom à la prestation (2 caractères au moins)." });
    // Deux prestations au même nom seraient impossibles à distinguer pour la personne qui réserve (refusé aussi par le serveur).
    else if (names.indexOf(names[i]!) !== i) list.push({ id: `pro-service-${i}-name`, label: `Prestation ${n}`, message: "Ce nom est déjà utilisé par une autre prestation. Donne-lui un nom différent." });
    if (s.price.trim() && (!/^\d{1,5}([,.]\d{1,2})?$/.test(s.price.trim()) || Number(s.price.replace(",", ".")) > 10000))
      list.push({ id: `pro-service-${i}-price`, label: `Tarif ${n}`, message: "Indique un tarif entre 0 et 10 000 €, ou laisse vide." });
    if (!s.unit.trim()) list.push({ id: `pro-service-${i}-unit`, label: `Unité ${n}`, message: "Indique l’unité, par exemple « séance »." });
  });
  const phone = phoneError(form.phone);
  if (phone) list.push({ id: "pro-phone", label: "Téléphone professionnel", message: phone });
  if (form.website.trim() && safeWebsite(form.website.trim()) === null)
    list.push({ id: "pro-website", label: "Site professionnel", message: "Indique une adresse de site en https, sans identifiant ni mot de passe." });
  return list;
}

/** Le profil relu correspond-il à ce qui vient d'être envoyé ? (réponse perdue : on relit avant d'annoncer un succès) */
function sameProfile(p: OwnProfessional, a: SaveProfessionalArgs) {
  // Identifiants comparés seulement si le serveur les renvoie (avant la migration, il les retirait).
  const withIds = p.services.every((x) => x.id);
  const services = (list: { id?: string; name: string; unit: string; price_cents: number | null }[]) =>
    JSON.stringify(list.map((x) => [withIds ? x.id : null, x.name, x.unit, x.price_cents]));
  return p.name === a.p_name && p.category === a.p_category && p.city === a.p_city && p.bio === a.p_bio &&
    [...p.species].sort().join() === [...a.p_species].sort().join() && p.hours === a.p_hours &&
    p.accessibility === a.p_accessibility && (p.phone ?? "") === a.p_phone && (p.website ?? "") === a.p_website &&
    p.active === a.p_active && services(p.services) === services(a.p_services);
}
const time = (at: number) => new Intl.DateTimeFormat("fr-FR", { timeStyle: "short" }).format(new Date(at));

export default function ProfessionalProfile({
  client,
  owner,
}: {
  client: FurrixClient;
  owner: string;
}) {
  const [form, setForm] = useState<Draft | null>(null),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false),
    [attempt, setAttempt] = useState(0),
    [busy, setBusy] = useState(false),
    [locating, setLocating] = useState(false),
    [existing, setExisting] = useState(false),
    [dirty, setDirty] = useState(false),
    [problems, setProblems] = useState<FieldProblem[]>([]),
    [tries, setTries] = useState(0),
    /** Brouillon non envoyé retrouvé à l'ouverture : reprendre ou abandonner. */
    [pending, setPending] = useState<ProfileDraft<Draft> | null>(null),
    /** Index de la dernière copie créée, à modifier avant enregistrement. */
    [copied, setCopied] = useState<number | null>(null);
  // La copie reçoit le focus, nom sélectionné, pour être renommée tout de suite.
  useEffect(() => {
    if (copied === null) return;
    const input = document.getElementById(`pro-service-${copied}-name`) as HTMLInputElement | null;
    input?.focus(); input?.select();
  }, [copied]);
  const problem = (id: string) => problems.find((p) => p.id === id)?.message;
  useLeaveGuard(dirty);
  // Chaque modification non enregistrée est gardée en mémoire pour ce compte (pas dans le navigateur).
  useEffect(() => {
    if (dirty && form) { keepDraft(owner, form); setPending(null); }
  }, [dirty, form, owner]);
  const alive = useRef(true),
    operation = useRef(false),
    locVersion = useRef(0);
  useEffect(() => {
    alive.current = true;
    let current = true;
    setError("");
    setForm(null);
    void ownProfessional(client, owner)
      .then((p) => {
        if (!current) return;
        setForm(p ? fromProfile(p) : emptyDraft());
        setDirty(false);
        setPending(readDraft<Draft>(owner));
        setExisting(p !== null);
      })
      .catch(() => {
        if (current) setError("Ton activité n’a pas pu être chargée.");
      });
    return () => {
      current = false;
      alive.current = false;
      // eslint-disable-next-line react-hooks/exhaustive-deps -- compteur de version incrémenté au démontage exprès (réponses tardives ignorées)
      locVersion.current++;
    };
  }, [client, owner, attempt]);
  const change = (next: Partial<Draft>) => {
    setForm((f) => (f ? { ...f, ...next } : f));
    setSaved(false);
    setDirty(true);
  };
  const locate = async (gps = false) => {
    if (!form || locating) return;
    const version = ++locVersion.current;
    setLocating(true);
    setError("");
    try {
      const p = gps
        ? await approximateLocation()
        : await locateTown(form.city, AbortSignal.timeout(15000));
      if (alive.current && version === locVersion.current)
        change({ position: p });
    } catch (e) {
      if (alive.current && version === locVersion.current)
        setError(
          e instanceof LocationError
            ? locationMessage[e.reason]
            : "Le secteur n’a pas pu être trouvé.",
        );
    } finally {
      if (alive.current) setLocating(false);
    }
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form || operation.current) return;
    setError("");
    setSaved(false);
    const website = form.website.trim() ? safeWebsite(form.website.trim()) : "";
    const found = problemsOf(form);
    setProblems(found);
    if (found.length || !form.position || website === null) {
      setTries((n) => n + 1);
      return;
    }
    operation.current = true;
    setBusy(true);
    let sent: SaveProfessionalArgs | null = null;
    try {
      const args: SaveProfessionalArgs = {
        p_name: form.name.trim(),
        p_category: form.category,
        p_city: form.city.trim(),
        p_lat: form.position.latitude,
        p_lng: form.position.longitude,
        p_bio: form.bio.trim(),
        p_species: form.species,
        p_hours: form.hours.trim(),
        p_accessibility: form.accessibility.trim(),
        p_phone: form.phone.trim(),
        p_website: website,
        p_services: form.services.map((s) => ({
          id: s.id,
          name: s.name.trim(),
          unit: s.unit.trim(),
          price_cents: s.price.trim() ? euroCents(s.price) : null,
        })),
        p_active: form.active,
      };
      sent = args;
      await saveProfessional(client, args);
      dropDraft(owner);
      if (alive.current) { setSaved(true); setExisting(true); setDirty(false); setCopied(null); }
    } catch {
      // Réponse perdue ou refus : relire le profil avant d'annoncer quoi que ce soit, sans rien renvoyer.
      let confirmed = false;
      if (sent) {
        try { const now = await ownProfessional(client, owner); confirmed = !!now && sameProfile(now, sent); } catch { /* relecture impossible */ }
      }
      if (confirmed) dropDraft(owner);
      if (!alive.current) return;
      if (confirmed) { setSaved(true); setExisting(true); setDirty(false); setCopied(null); }
      else
        setError(
          "Ton activité n’a pas été enregistrée. Vérifie les informations et réessaie : ta saisie reste sur cet écran.",
        );
    } finally {
      operation.current = false;
      if (alive.current) setBusy(false);
    }
  };
  return (
    <>
      <PageHeader
        title="Mon activité professionnelle"
        subtitle="Le même compte, un profil d’activité distinct."
        back={{
          label: "Services",
          onClick: () => {
            window.location.hash = "#/services";
          },
        }}
        showTitleOnPhone
      />
      <Note>
        Tu veux proposer des gardes ?{" "}
        <a href="#/garde?vue=profil">Ouvrir mon profil de gardien</a>.
      </Note>
      <HelpLink topic="services">Aide : proposer mes services, étape par étape</HelpLink>
      {form && existing && <ReceivedShortcut client={client} />}
      {form && !existing && (
        <SetupSteps
          title="Trois étapes avant ton premier rendez-vous"
          steps={[
            { label: "Créer mon activité", text: "Nom, catégorie, ville et présentation : c’est ce que voient les propriétaires dans l’annuaire." },
            { label: "Ajouter mes prestations", text: "Plus bas dans ce formulaire : chaque prestation a un nom, une unité et un tarif indicatif." },
            { label: "Publier mon premier créneau", text: "Après l’enregistrement, dans « Mes créneaux » : les propriétaires demandent un rendez-vous sur un créneau publié." },
          ]}
        />
      )}
      {!form ? (
        error ? (
          <Alert
            tone="err"
            title={error}
            actions={
              <Button variant="out" onClick={() => setAttempt((a) => a + 1)}>
                Réessayer
              </Button>
            }
          />
        ) : (
          <Loading label="Chargement de ton activité…" />
        )
      ) : (
        <form
          onSubmit={(e) => {
            void submit(e);
          }}
          noValidate
        >
          {pending && (
            <Alert
              tone="info"
              title="Brouillon non enregistré"
              actions={
                <>
                  <Button size="sm" onClick={() => { setForm(pending.form); setDirty(true); setSaved(false); setPending(null); }}>
                    Reprendre le brouillon
                  </Button>
                  <Button size="sm" variant="quiet" onClick={() => { dropDraft(owner); setPending(null); }}>
                    Abandonner le brouillon
                  </Button>
                </>
              }
            >
              Tu avais commencé des modifications à {time(pending.at)} sans les enregistrer. Le formulaire ci-dessous montre
              {existing ? " ton profil enregistré" : " un profil vide"}. Ce brouillon est gardé seulement pendant que Furrix reste
              ouvert : recharger ou fermer la page le perd.
            </Alert>
          )}
          <ErrorSummary problems={problems} attempt={tries} />
          <fieldset disabled={busy || locating} className="app-pro-fieldset">
            <Stack gap={5}>
              <Card>
                <Stack gap={3}>
                  <h2>Présentation</h2>
                  <Field label="Nom de l’établissement ou de l’activité" error={problem("pro-name")}>
                    <Input
                      id="pro-name"
                      value={form.name}
                      maxLength={100}
                      onChange={(e) => change({ name: e.target.value })}
                    />
                  </Field>
                  <Field label="Catégorie">
                    <Select
                      value={form.category}
                      onChange={(e) =>
                        change({ category: e.target.value as Category })
                      }
                    >
                      {Object.entries(categories).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Présentation" error={problem("pro-bio")}>
                    <Textarea
                      id="pro-bio"
                      value={form.bio}
                      maxLength={2000}
                      rows={4}
                      onChange={(e) => change({ bio: e.target.value })}
                    />
                  </Field>
                  <div id="pro-species">
                    <p>Animaux accueillis</p>
                    <OptionGroup
                      multiple
                      aria-label="Animaux accueillis"
                      value={form.species}
                      onChange={(species) => change({ species })}
                      options={[
                        { value: "chien", label: "Chiens" },
                        { value: "chat", label: "Chats" },
                        { value: "autre", label: "Autres" },
                      ]}
                    />
                  </div>
                </Stack>
              </Card>
              <Card>
                <Stack gap={3}>
                  <h2>Ton secteur</h2>
                  <Field label="Ville ou commune" error={problem("pro-city")}>
                    <CityInput
                      id="pro-city"
                      value={form.city}
                      maxLength={80}
                      placeholder="Ex. Lille"
                      onChange={(city) => {
                        locVersion.current++;
                        change({ city, position: null });
                      }}
                      onPick={(c) => {
                        locVersion.current++;
                        setError("");
                        change({ city: c.name, position: { latitude: c.latitude, longitude: c.longitude } });
                      }}
                    />
                  </Field>
                  <Note>
                    Utilise la position actuelle seulement si tu es sur le lieu
                    de ton activité.
                  </Note>
                  <div className="app-pro-actions">
                    <Button
                      variant="out"
                      onClick={() => {
                        void locate();
                      }}
                    >
                      Trouver ma ville
                    </Button>
                    <Button
                      variant="quiet"
                      onClick={() => {
                        void locate(true);
                      }}
                    >
                      Utiliser ma position
                    </Button>
                  </div>
                  {form.position && (
                    <Note>
                      Secteur confirmé. Seuls la ville et une distance
                      approximative figurent dans l’annuaire.
                    </Note>
                  )}
                  <Field label="Horaires" optional>
                    <Textarea
                      value={form.hours}
                      maxLength={500}
                      rows={2}
                      onChange={(e) => change({ hours: e.target.value })}
                    />
                  </Field>
                  <Field label="Accès et accueil" optional>
                    <Textarea
                      value={form.accessibility}
                      maxLength={500}
                      rows={2}
                      onChange={(e) =>
                        change({ accessibility: e.target.value })
                      }
                    />
                  </Field>
                </Stack>
              </Card>
              <Card>
                <Stack gap={3}>
                  <h2>Prestations et tarifs indicatifs</h2>
                  <Note>
                    Les tarifs sont déclarés par ton établissement. Un tarif
                    vide sera affiché « Tarif à demander ». Les rendez-vous déjà
                    demandés gardent le nom et le tarif enregistrés au moment de
                    la demande.
                  </Note>
                  {copied !== null && copied < form.services.length && (
                    <Alert tone="info" title={`Prestation ${copied + 1} ajoutée, pas encore publiée`}>
                      Modifie son nom, son tarif ou son unité, puis enregistre le profil. Rien ne change pour les clients avant l’enregistrement.
                    </Alert>
                  )}
                  {form.services.map((service, i) => (
                    <div className="app-pro-service-edit" key={service.id}>
                      <Field label={"Prestation " + (i + 1)} error={problem(`pro-service-${i}-name`)}>
                        <Input
                          id={`pro-service-${i}-name`}
                          maxLength={100}
                          value={service.name}
                          onChange={(e) =>
                            change({
                              services: form.services.map((s, n) =>
                                n === i ? { ...s, name: e.target.value } : s,
                              ),
                            })
                          }
                        />
                      </Field>
                      <Field label={"Tarif " + (i + 1) + " (€)"} optional error={problem(`pro-service-${i}-price`)}>
                        <Input
                          id={`pro-service-${i}-price`}
                          inputMode="decimal"
                          maxLength={8}
                          value={service.price}
                          onChange={(e) =>
                            change({
                              services: form.services.map((s, n) =>
                                n === i ? { ...s, price: decimalInput(e.target.value) } : s,
                              ),
                            })
                          }
                        />
                      </Field>
                      <Field label={"Unité " + (i + 1)} error={problem(`pro-service-${i}-unit`)}>
                        <Input
                          id={`pro-service-${i}-unit`}
                          value={service.unit}
                          maxLength={30}
                          onChange={(e) =>
                            change({
                              services: form.services.map((s, n) =>
                                n === i ? { ...s, unit: e.target.value } : s,
                              ),
                            })
                          }
                        />
                      </Field>
                      {form.services.length < 20 && (
                        <Button
                          variant="quiet"
                          aria-label={"Dupliquer la prestation " + (i + 1)}
                          onClick={() => {
                            const copy = { ...service, id: crypto.randomUUID(), name: copyName(service.name, form.services.map((s) => s.name)) };
                            change({ services: [...form.services.slice(0, i + 1), copy, ...form.services.slice(i + 1)] });
                            setCopied(i + 1);
                          }}
                        >
                          Dupliquer
                        </Button>
                      )}
                      {form.services.length > 1 && (
                        <Button
                          variant="quiet"
                          aria-label={"Retirer la prestation " + (i + 1)}
                          onClick={() =>
                            change({
                              services: form.services.filter((_, n) => n !== i),
                            })
                          }
                        >
                          Retirer
                        </Button>
                      )}
                    </div>
                  ))}
                  {form.services.length < 20 && (
                    <Button
                      variant="out"
                      onClick={() =>
                        change({
                          services: [
                            ...form.services,
                            newService(),
                          ],
                        })
                      }
                    >
                      Ajouter une prestation
                    </Button>
                  )}
                </Stack>
              </Card>
              <Card>
                <Stack gap={3}>
                  <h2>Contact et visibilité</h2>
                  <Note>
                    Ces coordonnées professionnelles seront visibles des
                    testeurs quand ton profil sera publié. Ton e-mail personnel
                    et les données de tes animaux ne sont pas affichés.
                  </Note>
                  <Field label="Téléphone professionnel" optional error={problem("pro-phone")}>
                    <Input
                      id="pro-phone"
                      type="tel"
                      value={form.phone}
                      maxLength={26}
                      inputMode="tel"
                      autoComplete="tel"
                      placeholder="Ex. 03 20 12 34 56"
                      onChange={(e) => change({ phone: phoneInput(e.target.value) })}
                    />
                  </Field>
                  <Field
                    label="Site professionnel"
                    optional
                    hint="Adresse complète commençant par https://"
                    error={problem("pro-website")}
                  >
                    <Input
                      id="pro-website"
                      type="url"
                      value={form.website}
                      maxLength={300}
                      inputMode="url"
                      autoComplete="url"
                      placeholder="https://"
                      onChange={(e) => change({ website: e.target.value.replace(/\s/g, "") })}
                    />
                  </Field>
                  <Segmented
                    aria-label="Visibilité du profil professionnel"
                    value={form.active ? "active" : "paused"}
                    onChange={(v) => change({ active: v === "active" })}
                    options={[
                      { value: "active", label: "Visible dans l’annuaire" },
                      { value: "paused", label: "En pause" },
                    ]}
                  />
                  <Note>
                    Activité déclarée par son titulaire. Aucun badge de
                    vérification n’est attribué par cette publication.
                  </Note>
                </Stack>
              </Card>
            </Stack>
          </fieldset>
          <Button type="submit" loading={busy} disabled={locating}>
            Enregistrer mon activité
          </Button>
          {locating && <Loading label="Recherche du secteur…" />}
          {error && <Alert tone="err" title={error} />}{" "}
          {saved && (
            <Alert
              tone="ok"
              title={
                form.active
                  ? "Profil publié dans l’annuaire bêta"
                  : "Profil enregistré en pause"
              }
              actions={
                <Button as="a" href={slotsHref} variant="out" size="sm">
                  Publier un créneau
                </Button>
              }
            >
              Prochaine étape : publie tes créneaux pour recevoir des demandes de rendez-vous.
            </Alert>
          )}
        </form>
      )}
    </>
  );
}
