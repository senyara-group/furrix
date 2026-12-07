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
import { ProfessionalCard } from "./ProfessionalCard";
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
export type ServiceDraft = { name: string; price: string; unit: string };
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
  services: [{ name: "", price: "", unit: "prestation" }],
};
const fromProfile = (p: OwnProfessional): Draft => ({
  ...p,
  phone: p.phone ?? "",
  website: p.website ?? "",
  position: { latitude: p.latitude, longitude: p.longitude },
  services: p.services.map((s) => ({
    name: s.name,
    unit: s.unit,
    price: s.price_cents === null ? "" : String(s.price_cents / 100),
  })),
});
/** Édition de sa seule activité professionnelle, sans changer son compte personnel. */
/** Les règles d'enregistrement de l'activité, champ par champ, dans l'ordre du formulaire. */
function problemsOf(form: Draft): FieldProblem[] {
  const list: FieldProblem[] = [];
  if (form.name.trim().length < 2) list.push({ id: "pro-name", label: "Nom", message: "Indique le nom de l’établissement ou de l’activité (2 caractères au moins)." });
  if (form.bio.trim().length < 10) list.push({ id: "pro-bio", label: "Présentation", message: "Présente ton activité en 10 caractères au moins." });
  if (!form.species.length) list.push({ id: "pro-species", label: "Animaux accueillis", message: "Choisis au moins un type d’animal." });
  if (form.city.trim().length < 2) list.push({ id: "pro-city", label: "Ville ou commune", message: "Indique ta ville ou commune." });
  else if (!form.position) list.push({ id: "pro-city", label: "Ville ou commune", message: "Confirme le secteur en recherchant ta ville ou avec ta position." });
  form.services.forEach((s, i) => {
    const n = i + 1;
    if (s.name.trim().length < 2) list.push({ id: `pro-service-${i}-name`, label: `Prestation ${n}`, message: "Donne un nom à la prestation (2 caractères au moins)." });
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
  const services = (list: { name: string; unit: string; price_cents: number | null }[]) =>
    JSON.stringify(list.map((x) => [x.name, x.unit, x.price_cents]));
  return p.name === a.p_name && p.category === a.p_category && p.city === a.p_city && p.bio === a.p_bio &&
    [...p.species].sort().join() === [...a.p_species].sort().join() && p.hours === a.p_hours &&
    p.accessibility === a.p_accessibility && (p.phone ?? "") === a.p_phone && (p.website ?? "") === a.p_website &&
    p.active === a.p_active && services(p.services) === services(a.p_services);
}
/** Aperçu de la fiche telle que l'annuaire l'affichera, à partir de la saisie en cours (rien n'est enregistré). */
function ProfilePreview({
  form,
  existing,
  dirty,
  problems,
  onBack,
}: {
  form: Draft;
  existing: boolean;
  dirty: boolean;
  problems: FieldProblem[];
  onBack: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const status = !existing
    ? "Ton activité n’est pas encore enregistrée : personne ne voit cette fiche."
    : dirty
      ? "Tes modifications ne sont pas enregistrées : l’annuaire montre encore ta version enregistrée."
      : "Aucune modification en cours : c’est la version enregistrée.";
  const name = form.name.trim() || "Nom de l’activité à indiquer";
  const city = form.city.trim() || "Commune à indiquer";
  return (
    <section className="app-pro-preview" aria-labelledby="pro-preview-title">
      <Alert
        tone="info"
        title="Aperçu non enregistré"
        actions={<Button size="sm" variant="out" onClick={onBack}>Revenir au formulaire</Button>}
      >
        {status} {form.active ? "" : "Ton profil est en pause : il n’apparaîtra pas dans l’annuaire. "}
        Cet aperçu ne publie rien et ne permet aucune réservation.
      </Alert>
      {problems.length > 0 && (
        <Note>
          {problems.length === 1 ? "1 point à corriger" : `${problems.length} points à corriger`} avant l’enregistrement :{" "}
          {[...new Set(problems.map((p) => p.label))].join(", ")}.
        </Note>
      )}
      <div className="app-pro-preview__frame">
        <p className="app-pro-preview__tag" aria-hidden="true">Aperçu</p>
        <h2 id="pro-preview-title" ref={heading} tabIndex={-1}>{name}</h2>
        <p className="app-pro-preview__meta">{[categories[form.category], city].join(" · ")}</p>
        <Stack gap={5}>
          <ProfessionalCard
            preview
            profile={{
              bio: form.bio.trim() || "Présentation à rédiger.",
              species: form.species,
              hours: form.hours.trim(),
              accessibility: form.accessibility.trim(),
              phone: form.phone.trim() || null,
              website: form.website.trim() || null,
              services: form.services.map((s) => ({
                name: s.name.trim() || "Prestation sans nom",
                unit: s.unit.trim() || "prestation",
                price_cents: s.price.trim() ? euroCents(s.price) ?? null : null,
              })),
            }}
          />
          <Note>
            Sur la fiche publiée, les propriétaires voient aussi tes créneaux publiés et peuvent demander un rendez-vous.
            Rien ne peut être réservé depuis cet aperçu.
          </Note>
        </Stack>
      </div>
      <Button variant="out" onClick={onBack}>Revenir au formulaire</Button>
    </section>
  );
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
    /** Aperçu de la fiche avant enregistrement ; la saisie reste dans `form`. */
    [preview, setPreview] = useState(false);
  const previewButton = useRef<HTMLButtonElement>(null);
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
        setForm(p ? fromProfile(p) : { ...empty });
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
          name: s.name.trim(),
          unit: s.unit.trim(),
          price_cents: s.price.trim() ? euroCents(s.price) : null,
        })),
        p_active: form.active,
      };
      sent = args;
      await saveProfessional(client, args);
      dropDraft(owner);
      if (alive.current) { setSaved(true); setExisting(true); setDirty(false); }
    } catch {
      // Réponse perdue ou refus : relire le profil avant d'annoncer quoi que ce soit, sans rien renvoyer.
      let confirmed = false;
      if (sent) {
        try { const now = await ownProfessional(client, owner); confirmed = !!now && sameProfile(now, sent); } catch { /* relecture impossible */ }
      }
      if (confirmed) dropDraft(owner);
      if (!alive.current) return;
      if (confirmed) { setSaved(true); setExisting(true); setDirty(false); }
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
      ) : preview ? (
        <ProfilePreview
          form={form}
          existing={existing}
          dirty={dirty}
          problems={problemsOf(form)}
          onBack={() => { setPreview(false); requestAnimationFrame(() => previewButton.current?.focus()); }}
        />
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
                    vide sera affiché « Tarif à demander ».
                  </Note>
                  {form.services.map((service, i) => (
                    <div className="app-pro-service-edit" key={i}>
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
                            { name: "", price: "", unit: "prestation" },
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
          <div className="app-pro-actions">
            <Button type="submit" loading={busy} disabled={locating}>
              Enregistrer mon activité
            </Button>
            <Button ref={previewButton} variant="out" disabled={busy || locating} onClick={() => setPreview(true)}>
              Voir l’aperçu de ma fiche
            </Button>
          </div>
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
