import {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import {
  Alert,
  Button,
  Card,
  EmptyState,
  Field,
  FurrixScope,
  Input,
  Loading,
  Note,
  OptionGroup,
  Page,
  PageHeader,
  ResultList,
  ResultRow,
  SearchLayout,
  Segmented,
  Stack,
  StatusBadge,
  useBreakpoint,
} from "../design-system";
import { ResultsMap, type MapPoint } from "../maps/ResultsMap";
import type { FurrixClient } from "../services/supabaseClient";
import {
  approximateLocation,
  locateTown,
  LocationError,
  locationMessage,
  type ApproximatePosition,
} from "../meetings/location";
import { getProfessional, searchProfessionals } from "./service";
import { matchProfessionals } from "./nameSearch";
import { CityInput } from "../places/CityInput";
import { RecentTowns } from "../places/RecentTowns";
import { addRecentTown } from "../places/recentTownsStore";
import { cityLabel } from "../places/cities";
import {
  categories,
  professionalHref,
  safeWebsite,
  servicePrice,
  type Category,
  type Professional,
} from "./types";
import ProfessionalProfile from "./ProfessionalProfile";
import { HelpLink } from "../app/tools/HelpLink";
import { DirectionsLink, ShareLinks } from "../app/tools/DeviceActions";
import { furrixLink } from "../platform/deviceActions";
import AppointmentsArea from './appointments/AppointmentsArea';
import { AvailableSlots } from './appointments/Slots';
import { appointmentHref } from './appointments/types';
import type { PetRow } from '../types/database';
import "./professionals.css";
type Search = {
  position: ApproximatePosition | null;
  label: string;
  radius: number;
  category: Category | "";
};
/** Affichage des résultats, gardé au retour d'une fiche : liste ou carte (téléphone) et repère sélectionné. */
type Display = { mode: "liste" | "carte"; selected: string | null };
const speciesLabel: Record<string, string> = {
  chien: "Chiens",
  chat: "Chats",
  autre: "Autres animaux",
};
/** Fiche déclarée, sans badge vérifié ni faux créneau ; contact à l’initiative de la personne. */
function ProfessionalDetail({
  client,
  id,
  owner,
}: {
  client: FurrixClient;
  id: string;
  owner: string;
}) {
  const [profile, setProfile] = useState<Professional | null>(),
    [failed, setFailed] = useState(false),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    setProfile(undefined);
    setFailed(false);
    void getProfessional(client, id)
      .then((p) => {
        if (current) setProfile(p);
      })
      .catch(() => {
        if (current) setFailed(true);
      });
    return () => {
      current = false;
    };
  }, [client, id, attempt]);
  const back = {
    label: "Services",
    onClick: () => {
      window.location.hash = professionalHref();
    },
  };
  if (failed)
    return (
      <>
        <PageHeader
          title="Fiche professionnelle"
          back={back}
          showTitleOnPhone
        />
        <Alert
          tone="err"
          title="Cette fiche n’a pas pu être chargée."
          actions={
            <Button variant="out" onClick={() => setAttempt((a) => a + 1)}>
              Réessayer
            </Button>
          }
        />
      </>
    );
  if (profile === undefined)
    return (
      <>
        <PageHeader
          title="Fiche professionnelle"
          back={back}
          showTitleOnPhone
        />
        <Loading label="Chargement de la fiche…" />
      </>
    );
  if (profile === null)
    return (
      <>
        <PageHeader
          title="Fiche professionnelle"
          back={back}
          showTitleOnPhone
        />
        <EmptyState
          icon="search"
          title="Activité indisponible"
          action={
            <Button as="a" href={professionalHref()} variant="out" size="sm">
              Voir l’annuaire
            </Button>
          }
        >
          Cette activité n’est pas publiée ou n’est plus accessible.
        </EmptyState>
      </>
    );
  const site = profile.website ? safeWebsite(profile.website) : null;
  return (
    <>
      <PageHeader
        title={profile.name}
        subtitle={[
          categories[profile.category],
          profile.city,
          profile.distance_km === null ? null : `≈ ${profile.distance_km} km`,
        ]
          .filter(Boolean)
          .join(" · ")}
        back={back}
        showTitleOnPhone
      />
      <Stack gap={5}>
        <Note>
          Activité déclarée par son titulaire. Les qualifications n’ont pas été
          vérifiées par Furrix.
        </Note>
        <div className="app-pro-detail">
          <Card>
            <Stack gap={3}>
              <h2>Présentation</h2>
              <p className="app-pro-text">{profile.bio}</p>
              <p>
                {profile.species.map((s) => speciesLabel[s] ?? s).join(" · ")}
              </p>
              {profile.hours && (
                <>
                  <h3>Horaires</h3>
                  <p className="app-pro-text">{profile.hours}</p>
                </>
              )}
              {profile.accessibility && (
                <>
                  <h3>Accès et accueil</h3>
                  <p className="app-pro-text">{profile.accessibility}</p>
                </>
              )}
            </Stack>
          </Card>
          <Card>
            <Stack gap={3}>
              <h2>Prestations</h2>
              {profile.services.map((s, i) => (
                <div className="app-pro-price" key={i}>
                  <span>{s.name}</span>
                  <strong>{servicePrice(s)}</strong>
                </div>
              ))}
              <Note>
                Tarifs indicatifs déclarés par l’établissement. Confirme la
                prestation et son montant directement avec lui.
              </Note>
            </Stack>
          </Card>
        </div>
        <Card>
          <Stack gap={3}>
            <h2>Contacter l’établissement</h2>
            <p>
              Tu peux aussi contacter directement l’établissement. Un appel ou
              l’ouverture de son site ne réserve aucun rendez-vous dans Furrix.
            </p>
            <div className="app-pro-actions">
              {profile.phone && (
                <Button
                  as="a"
                  variant="out"
                  href={"tel:" + profile.phone.replace(/[^+0-9]/g, "")}
                >
                  Appeler {profile.phone}
                </Button>
              )}
              {site && (
                <Button
                  as="a"
                  variant="out"
                  href={site}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Ouvrir son site
                </Button>
              )}
            </div>
            {!profile.phone && !site && (
              <Note>
                Aucune coordonnée professionnelle n’a encore été renseignée.
              </Note>
            )}
            <DirectionsLink
              city={profile.city}
              detail="l’adresse exacte n’est pas publiée sur Furrix. Confirme-la avec l’établissement avant de partir."
            />
          </Stack>
        </Card>
        <Card>
          <Stack gap={3}>
            <h2>Partager cette fiche</h2>
            <ShareLinks
              title={`${profile.name} sur Furrix`}
              url={furrixLink(professionalHref(profile.professional_id))}
              label="Lien de la fiche"
              what="cette fiche"
            />
          </Stack>
        </Card>
        <AvailableSlots client={client} professional={id} owner={owner} />
        {profile.category === "veterinaire" && (
          <Note>
            Furrix ne gère pas les urgences vétérinaires. Contacte directement
            un vétérinaire ou un service de garde.
          </Note>
        )}
      </Stack>
    </>
  );
}
function Directory({
  client,
  owner,
  search,
  onSearch,
  display,
  onDisplay,
  name,
  onName: setName,
}: {
  client: FurrixClient;
  owner: string;
  search: Search;
  onSearch: Dispatch<SetStateAction<Search>>;
  display: Display;
  onDisplay: Dispatch<SetStateAction<Display>>;
  /** Nom cherché, gardé au retour d'une fiche ; séparé de `search` pour ne relancer aucune requête. */
  name: string;
  onName: (name: string) => void;
}) {
  const { isPhone } = useBreakpoint();
  const rows = useRef<HTMLDivElement>(null);
  const [town, setTown] = useState(search.label),
    [locating, setLocating] = useState(false),
    [locationError, setLocationError] = useState("");
  const [results, setResults] = useState<Professional[]>([]),
    [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">(
      "idle",
    ),
    [attempt, setAttempt] = useState(0);
  // Filtre local sur les résultats déjà chargés : aucune requête, aucune géolocalisation à chaque lettre.
  const typed = useDeferredValue(name);
  const shown = useMemo(() => matchProfessionals(results, typed), [results, typed]);
  const alive = useRef(true),
    request = useRef(0);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      // eslint-disable-next-line react-hooks/exhaustive-deps -- compteur de requêtes incrémenté au démontage exprès (réponses tardives ignorées)
      request.current++;
    };
  }, []);
  useEffect(() => {
    if (!search.position) {
      setStatus("idle");
      return;
    }
    let current = true;
    setStatus("loading");
    setResults([]);
    void searchProfessionals(
      client,
      search.position,
      search.radius,
      search.category || undefined,
    )
      .then((data) => {
        if (current) {
          setResults(data);
          setStatus("ready");
        }
      })
      .catch(() => {
        if (current) setStatus("error");
      });
    return () => {
      current = false;
    };
  }, [client, search, attempt]);
  // Un repère sélectionné qui n'est plus dans les résultats (nouvelle recherche) est oublié.
  useEffect(() => {
    if (status === "ready" && display.selected && !shown.some((p) => p.professional_id === display.selected))
      onDisplay((d) => ({ ...d, selected: null }));
  }, [status, shown, display.selected, onDisplay]);
  const points: MapPoint[] = shown.map((p) => ({
    id: p.professional_id,
    name: p.name,
    short: p.distance_km === null ? undefined : `≈ ${p.distance_km} km`,
    detail: [categories[p.category], p.city, p.distance_km === null ? null : `≈ ${p.distance_km} km`].filter(Boolean).join(" · "),
    distanceKm: p.distance_km,
    position: typeof p.latitude === "number" && typeof p.longitude === "number" ? { latitude: p.latitude, longitude: p.longitude } : null,
  }));
  const locate = async (gps = false) => {
    if (locating) return;
    if (!gps && town === "Autour de ma position" && search.position) return;
    const version = ++request.current;
    setLocating(true);
    setLocationError("");
    try {
      const position = gps
        ? await approximateLocation()
        : await locateTown(town, AbortSignal.timeout(15000));
      if (alive.current && version === request.current) {
        const label = gps ? "Autour de ma position" : "label" in position ? String(position.label) : town;
        if (gps) setTown(label);
        // Seule une commune cherchée à la main rejoint les récentes, jamais la position de l'appareil.
        else addRecentTown(owner, { label, latitude: position.latitude, longitude: position.longitude });
        onSearch((current) => ({
          ...current,
          position,
          label,
        }));
      }
    } catch (e) {
      if (alive.current && version === request.current)
        setLocationError(
          e instanceof LocationError
            ? locationMessage[e.reason]
            : "La recherche du secteur a échoué.",
        );
    } finally {
      if (alive.current) setLocating(false);
    }
  };
  return (
    <>
      <PageHeader
        title="Les bons services, près de toi."
        subtitle="Vétérinaires, toiletteurs et éducateurs, dans ton secteur."
        showTitleOnPhone
      />
      <div className="app-pro-actions app-pro-shortcuts">
        <Button as="a" href={appointmentHref()} variant="out">Mes rendez-vous</Button>
        <Button as="a" href="#/services?vue=profil" variant="out">
          Proposer mes services
        </Button>
        <Button as="a" href="#/garde" variant="quiet">
          Trouver une garde
        </Button>
        <HelpLink topic="rendez-vous">Aide : prendre rendez-vous</HelpLink>
      </div>
      <Card>
        <Stack gap={3}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void locate();
            }}
          >
            <div className="app-pro-search">
              <Field label="Ville ou code postal">
                <CityInput
                  value={town}
                  maxLength={100}
                  placeholder="Ex. Lille ou 59000"
                  onPick={(c) => {
                    request.current++;
                    setLocationError("");
                    addRecentTown(owner, { label: cityLabel(c), latitude: c.latitude, longitude: c.longitude });
                    onSearch((current) => ({ ...current, position: { latitude: c.latitude, longitude: c.longitude }, label: cityLabel(c) }));
                  }}
                  onChange={(value) => {
                    request.current++;
                    setTown(value);
                  }}
                />
              </Field>
              <Button type="submit" variant="out" loading={locating} disabled={town === "Autour de ma position" && !!search.position}>
                Trouver la ville
              </Button>
              <Button
                variant="quiet"
                loading={locating}
                onClick={() => {
                  void locate(true);
                }}
              >
                Utiliser ma position
              </Button>
            </div>
          </form>
          <RecentTowns
            owner={owner}
            disabled={locating}
            onPick={(t) => {
              request.current++;
              setLocationError("");
              setTown(t.label);
              onSearch((current) => ({ ...current, position: { latitude: t.latitude, longitude: t.longitude }, label: t.label }));
            }}
          />
          <Note>
            La recherche par ville fonctionne sans autoriser ta localisation. Le
            nom saisi est envoyé au service public de géocodage.
          </Note>
          {locationError && <Alert tone="err" title={locationError} />}
          <OptionGroup
            aria-label="Catégorie de service"
            value={search.category}
            onChange={(v) =>
              onSearch({ ...search, category: v as Category | "" })
            }
            options={[
              { value: "", label: "Tous" },
              ...Object.entries(categories).map(([value, label]) => ({
                value,
                label,
              })),
            ]}
          />
          <OptionGroup
            aria-label="Rayon de recherche"
            value={String(search.radius)}
            onChange={(v) => onSearch({ ...search, radius: Number(v) })}
            options={[5, 10, 25, 50].map((n) => ({
              value: String(n),
              label: n + " km",
            }))}
          />
          <Field label="Nom de l’établissement ou du service" optional hint="Par exemple : clinique, toilettage chat, vaccin.">
            <Input
              type="search"
              value={name}
              maxLength={80}
              autoComplete="off"
              enterKeyHint="search"
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape" && name) { e.preventDefault(); setName(""); } }}
            />
          </Field>
        </Stack>
      </Card>
      {status === "idle" ? (
        <Note>
          Choisis une ville ou utilise ta position pour voir les activités
          proches.
        </Note>
      ) : (
        <section aria-label="Résultats" className="app-pro-found">
          <h2 className="app-pro-results" aria-live="polite">
            {status === "ready"
              ? typed.trim()
                ? `${shown.length} activité${shown.length > 1 ? "s" : ""} pour « ${typed.trim()} » près de ${search.label}`
                : `${results.length} activité${results.length > 1 ? "s" : ""} près de ${search.label}`
              : status === "loading"
                ? `Recherche près de ${search.label}…`
                : `Activités près de ${search.label}`}
          </h2>
          {status === "error" && (
            <Alert
              tone="err"
              title="Les professionnels n’ont pas pu être chargés."
              actions={
                <Button variant="out" onClick={() => setAttempt((a) => a + 1)}>
                  Réessayer
                </Button>
              }
            >
              Ta ville, la catégorie et le rayon sont conservés.
            </Alert>
          )}
          {isPhone && (
            <Segmented
              fill
              aria-label="Affichage des résultats"
              className="app-pro-mode"
              value={display.mode}
              onChange={(mode) => onDisplay((d) => ({ ...d, mode }))}
              options={[
                { value: "liste", label: "Liste", icon: "cards" },
                { value: "carte", label: "Carte", icon: "map" },
              ]}
            />
          )}
          <SearchLayout
            className={isPhone ? `app-pro-layout app-pro-layout--${display.mode}` : "app-pro-layout"}
            map={
              <ResultsMap
                label={`Carte des activités près de ${search.label}`}
                points={points}
                center={search.position}
                radiusKm={search.radius}
                status={status}
                selected={display.selected}
                onSelect={(id) => {
                  onDisplay((d) => ({ ...d, selected: id }));
                  if (id && !isPhone)
                    Array.from(rows.current?.querySelectorAll<HTMLElement>("[data-id]") ?? [])
                      .find((row) => row.dataset.id === id)
                      ?.scrollIntoView?.({ block: "nearest" });
                }}
                onOpen={(id) => {
                  window.location.hash = professionalHref(id);
                }}
                emptyText={`Aucune activité à moins de ${search.radius} km.`}
                positionNote="Sur la carte, chaque activité est placée au centre de sa commune, pas à son adresse."
              />
            }
            results={
              status === "loading" ? (
                <Loading label="Recherche des professionnels…" />
              ) : status === "error" ? null : shown.length ? (
                <div ref={rows}>
                  <ResultList>
                    {shown.map((p) => (
                      <li key={p.professional_id}>
                        <ResultRow
                          as="a"
                          href={professionalHref(p.professional_id)}
                          data-id={p.professional_id}
                          aria-current={display.selected === p.professional_id ? "true" : undefined}
                          className={display.selected === p.professional_id ? "app-pro-row app-pro-row--hot" : "app-pro-row"}
                          onMouseEnter={() => onDisplay((d) => ({ ...d, selected: p.professional_id }))}
                          onFocus={() => onDisplay((d) => ({ ...d, selected: p.professional_id }))}
                          initials={p.name[0]?.toUpperCase()}
                          name={p.name}
                          tag={
                            <StatusBadge status="wait">Activité déclarée</StatusBadge>
                          }
                          meta={[
                            categories[p.category],
                            p.city,
                            p.distance_km === null ? null : `≈ ${p.distance_km} km`,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        />
                      </li>
                    ))}
                  </ResultList>
                  {results.length === 50 && (
                    <Note>
                      {typed.trim()
                        ? "La recherche par nom porte sur les 50 activités les plus proches. Réduis le rayon ou choisis une catégorie pour chercher plus finement."
                        : "Les 50 activités les plus proches sont affichées. Affine la catégorie ou le rayon."}
                    </Note>
                  )}
                </div>
              ) : typed.trim() && results.length ? (
                <EmptyState
                  icon="search"
                  title={`Aucune activité ne correspond à « ${typed.trim()} »`}
                  action={<Button variant="out" onClick={() => setName("")}>Effacer le nom</Button>}
                >
                  {results.length} activité{results.length > 1 ? "s" : ""} dans ce secteur, mais aucune avec ce nom ou ce service.
                </EmptyState>
              ) : (
                <EmptyState
                  icon="search"
                  title="Aucune activité dans ce secteur"
                  action={
                    search.radius < 50 ? (
                      <Button
                        variant="out"
                        onClick={() =>
                          onSearch({
                            ...search,
                            radius: search.radius < 25 ? 25 : 50,
                          })
                        }
                      >
                        Élargir la recherche
                      </Button>
                    ) : undefined
                  }
                >
                  Essaie une autre catégorie, une commune voisine ou un rayon plus
                  large.
                </EmptyState>
              )
            }
          />
          <Note>
            Activités déclarées par leurs titulaires, sans badge de vérification.
          </Note>
        </section>
      )}
    </>
  );
}
/** Annuaire bêta et activité professionnelle, séparés des profils personnels et du parcours Garde. */
export default function ProfessionalsArea({
  client,
  owner,
  pets = [],
}: {
  client: FurrixClient;
  owner: string;
  pets?: PetRow[];
}) {
  const read = () =>
    new URLSearchParams(window.location.hash.split("?")[1] ?? "");
  const [params, setParams] = useState(read),
    [search, setSearch] = useState<Search>({
      position: null,
      label: "",
      radius: 10,
      category: "",
    }),
    [display, setDisplay] = useState<Display>({ mode: "liste", selected: null }),
    [name, setName] = useState("");
  useEffect(() => {
    const changed = () => setParams(read());
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, []);
  const id = params.get("professionnel"),
    edit = params.get("vue") === "profil";
  return (
    <FurrixScope className="app-pro-root">
      <Page>
        {['rendez-vous', 'creneaux', 'demander', 'conversation', 'demandes', 'agenda'].includes(params.get('vue') ?? '') ? (
          <AppointmentsArea client={client} owner={owner} params={params} pets={pets} />
        ) : edit ? (
          <ProfessionalProfile key={owner} client={client} owner={owner} />
        ) : id ? (
          <ProfessionalDetail key={id} client={client} id={id} owner={owner} />
        ) : (
          <Directory client={client} owner={owner} search={search} onSearch={setSearch} display={display} onDisplay={setDisplay} name={name} onName={setName} />
        )}
      </Page>
    </FurrixScope>
  );
}
