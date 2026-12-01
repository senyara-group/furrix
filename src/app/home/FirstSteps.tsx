import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Card,
  FurrixScope,
  Stack,
  StatusBadge,
} from "../../design-system";
import type { FurrixClient } from "../../services/supabaseClient";
import type { PetRow } from "../../types/database";
import {
  journeyPlan,
  NEW_PET_HREF,
  PRO_PROFILE_HREF,
  SITTER_PROFILE_HREF,
  type Journey,
  type JourneyPlan,
} from "./journey";
import { loadJourneyRemote, type JourneyRemote } from "./service";
import "./home.css";

const choices = [
  {
    title: "J’ai un animal",
    text: "Présente-le, puis fais des rencontres, trouve une garde ou un professionnel.",
    href: NEW_PET_HREF,
    action: "Présenter mon animal",
  },
  {
    title: "Je garde des animaux",
    text: "Crée ton profil de gardien : présentation, zone, tarifs et jours proposés.",
    href: SITTER_PROFILE_HREF,
    action: "Proposer des gardes",
  },
  {
    title: "Je suis professionnel",
    text: "Vétérinaire, toiletteur, éducateur… Crée ton activité, tes prestations et tes créneaux.",
    href: PRO_PROFILE_HREF,
    action: "Créer mon activité",
  },
] as const;

function Steps({ journey, next }: { journey: Journey; next: JourneyPlan["next"] }) {
  return (
    <section className="app-journey" aria-label={`Parcours ${journey.title.toLowerCase()}`}>
      <h3>{journey.title}</h3>
      <ol className="app-journey-steps">
        {journey.steps.map((step) => (
          <li key={step.id} className={step.done ? "is-done" : undefined}>
            <StatusBadge status={step.done ? "ok" : step.id === next?.id ? "todo" : "draft"}>
              {step.done === undefined ? "À vérifier" : step.done ? "Fait" : step.id === next?.id ? "Prochaine étape" : "À faire"}
            </StatusBadge>
            <span>{step.label}</span>
            {/* Une étape faite n'est pas redemandée ; la prochaine a déjà son bouton plus haut. */}
            {step.done === false && step.id !== next?.id && (
              <Button as="a" href={step.href} variant="quiet" size="sm">
                {step.action}
              </Button>
            )}
          </li>
        ))}
      </ol>
      {journey.role === "proprietaire" && journey.steps[0]!.done && (
        <p className="app-journey-then">
          Ensuite, avec ton animal : <a href="#/rencontres">Rencontres</a> · <a href="#/garde">Garde</a> ·{" "}
          <a href="#/services">Services</a>
        </p>
      )}
    </section>
  );
}

/**
 * Accueil des nouveaux membres : la prochaine action utile selon ce qui est déjà renseigné
 * (animal, profil de gardien, activité professionnelle), et ce qui manque, avec un accès direct.
 */
export default function FirstSteps({
  client,
  owner,
  profile,
  pets,
}: {
  client?: FurrixClient;
  owner: string;
  profile: { name: string | null; city: string | null };
  pets: PetRow[];
}) {
  const key = "furrix:first-steps:v1:" + owner;
  const [hidden, setHidden] = useState({ owner, hidden: false });
  const [remote, setRemote] = useState<{ owner: string; data: JourneyRemote } | null>(
    client ? null : { owner, data: { sitter: null, pro: null } },
  );
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    let value = false;
    try {
      value = localStorage.getItem(key) === "1";
    } catch {}
    setHidden({ owner, hidden: value });
  }, [key, owner]);
  useEffect(() => {
    if (!client) {
      setRemote({ owner, data: { sitter: null, pro: null } });
      return;
    }
    const controller = new AbortController();
    setRemote((previous) => previous?.owner === owner ? previous : null);
    setLoading(true);
    void loadJourneyRemote(client, owner, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setRemote({ owner, data });
      })
      .catch(() => {
        if (!controller.signal.aborted) setRemote({ owner, data: {} });
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [client, owner, reload]);

  // Rien tant que le profil de gardien et l'activité ne sont pas lus : pas de conseil à corriger juste après.
  if (!remote || remote.owner !== owner || (hidden.owner === owner && hidden.hidden)) return null;
  const plan = journeyPlan({ profile, pets, ...remote.data });
  // Ce qu'une étape du parcours propose déjà n'est pas répété dans « Il manque ».
  const offered = new Set(plan.journeys.flatMap((j) => j.steps.filter((s) => !s.done).map((s) => s.href)));
  if (plan.next) offered.add(plan.next.href);
  const missing = plan.missing.filter((m) => !offered.has(m.href));
  if (!plan.unavailable && !plan.undecided && !plan.next && !missing.length) return null;
  const absentSitter = remote.data.sitter === null, absentPro = remote.data.pro === null;

  return (
    <FurrixScope className="app-first-steps">
      <Card>
        <Stack gap={5}>
          {plan.unavailable && <Alert tone="err" title="Ton parcours n’a pas pu être entièrement chargé"
            actions={<Button variant="out" size="sm" loading={loading} onClick={() => setReload((value) => value + 1)}>Réessayer le chargement du parcours</Button>}>
            Les informations déjà chargées restent disponibles. Réessaie pour vérifier les étapes restantes.
          </Alert>}
          {plan.undecided ? (
            <>
              <div>
                <p className="app-eyebrow">Bienvenue sur Furrix</p>
                <h2>Par quoi veux-tu commencer ?</h2>
                <p>Choisis ce qui te ressemble : tu pourras faire le reste plus tard, avec le même compte.</p>
              </div>
              <ul className="app-journey-choices">
                {choices.map((c) => (
                  <li key={c.href}>
                    <h3>{c.title}</h3>
                    <p>{c.text}</p>
                    <Button as="a" href={c.href} variant="out">
                      {c.action}
                    </Button>
                  </li>
                ))}
              </ul>
            </>
          ) : plan.next ? (
            <div className="app-journey-next">
              <p className="app-eyebrow">Ta prochaine étape</p>
              <h2>{plan.next.label}</h2>
              <p>{plan.next.hint}</p>
              <Button as="a" href={plan.next.href}>
                {plan.next.action}
              </Button>
            </div>
          ) : missing.length > 0 ? (
            <div>
              <p className="app-eyebrow">Ton profil</p>
              <h2>Encore quelques informations</h2>
            </div>
          ) : null}

          {plan.journeys.some((j) => !j.complete) && (
            <div className="app-journeys">
              {plan.journeys.filter((j) => !j.complete).map((j) => (
                <Steps key={j.role} journey={j} next={plan.next} />
              ))}
            </div>
          )}

          {missing.length > 0 && (
            <section className="app-journey-missing" aria-label="Informations manquantes">
              <h3>Il manque</h3>
              <ul>
                {missing.map((m) => (
                  <li key={m.id}>
                    <span>{m.label}</span>
                    <Button as="a" href={m.href} variant="quiet" size="sm">
                      {m.action}
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="app-home-actions">
            {!plan.undecided && (absentSitter || absentPro) && (
              <p className="app-small">
                Tu veux aussi proposer une activité ? Pas besoin d’animal :{" "}
                {absentSitter && <a href={SITTER_PROFILE_HREF}>Proposer des gardes</a>}
                {absentSitter && absentPro && " · "}
                {absentPro && <a href={PRO_PROFILE_HREF}>Proposer mes services</a>}
              </p>
            )}
            <Button
              variant="quiet"
              size="sm"
              onClick={() => {
                setHidden({ owner, hidden: true });
                try {
                  localStorage.setItem(key, "1");
                } catch {}
              }}
            >
              Masquer ce guide sur cet appareil
            </Button>
          </div>
        </Stack>
      </Card>
    </FurrixScope>
  );
}
