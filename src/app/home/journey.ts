import type { PetRow } from "../../types/database";
import { slotsHref } from "../../professionals/appointments/types";

/** Ce que l'accueil sait déjà du compte : rien n'est redemandé quand c'est renseigné. */
export type JourneyFacts = {
  profile: { name: string | null; city: string | null };
  pets: Pick<PetRow, "id" | "name" | "photos">[];
  /** `undefined` : pas encore chargé ou non lisible ; `null` : aucun profil de gardien. */
  sitter?: { active: boolean } | null;
  /** `undefined` : pas encore chargé ou non lisible ; `null` : aucune activité professionnelle. */
  pro?: { active: boolean; services: number; slots: number | undefined } | null;
};

export type JourneyRole = "proprietaire" | "gardien" | "professionnel";

export type JourneyStep = {
  id: string;
  label: string;
  /** Pourquoi cette étape compte, en une phrase. */
  hint: string;
  /** `undefined` : état inconnu, sans conseil de création ou de publication. */
  done: boolean | undefined;
  href: string;
  action: string;
};

export type Journey = {
  role: JourneyRole;
  title: string;
  steps: JourneyStep[];
  /** Le parcours est terminé : plus rien à proposer pour ce rôle. */
  complete: boolean;
};

export type Missing = { id: string; label: string; href: string; action: string };

export type JourneyPlan = {
  /** Rôles commencés, dans l'ordre de priorité. */
  journeys: Journey[];
  /** Aucun rôle commencé : l'accueil propose de choisir. */
  undecided: boolean;
  /** Une lecture manquante ne permet pas de proposer une création. */
  unavailable: boolean;
  /** La prochaine action utile, ou `null` quand tout est prêt. */
  next: (JourneyStep & { role: JourneyRole | "compte" }) | null;
  missing: Missing[];
};

export const SITTER_PROFILE_HREF = "#/garde?vue=profil";
export const PRO_PROFILE_HREF = "#/services?vue=profil";
export const PRO_SLOTS_HREF = slotsHref;
export const NEW_PET_HREF = "#/animaux?nouveau=1";
export const petHref = (id: string) => `#/animaux?animal=${encodeURIComponent(id)}`;

function owner(facts: JourneyFacts): Journey {
  const withoutPhoto = facts.pets.filter((p) => !p.photos?.[0]);
  const steps: JourneyStep[] = [
    {
      id: "animal",
      label: "Présenter mon animal",
      hint: "Son profil est demandé pour une rencontre, une garde ou un rendez-vous.",
      done: facts.pets.length > 0,
      href: NEW_PET_HREF,
      action: "Présenter mon animal",
    },
    {
      id: "portrait",
      label: "Ajouter son portrait",
      hint: "Une photo aide les autres membres et les gardiens à le reconnaître.",
      done: facts.pets.length > 0 && !withoutPhoto.length,
      href: withoutPhoto[0] ? petHref(withoutPhoto[0].id) : "#/animaux",
      action: withoutPhoto[0] ? `Ajouter le portrait de ${withoutPhoto[0].name}` : "Ajouter son portrait",
    },
  ];
  return { role: "proprietaire", title: "Propriétaire", steps, complete: steps.every((s) => s.done) };
}

function sitter(facts: JourneyFacts): Journey {
  const s = facts.sitter;
  const steps: JourneyStep[] = [
    {
      id: "profil-gardien",
      label: "Créer mon profil de gardien",
      hint: "Présentation, zone, animaux accueillis, formules, tarifs et jours proposés.",
      done: !!s,
      href: SITTER_PROFILE_HREF,
      action: "Proposer des gardes",
    },
    {
      id: "visible-gardien",
      label: "Rendre mon profil visible",
      hint: "Visible, ton profil apparaît dans les recherches des propriétaires.",
      done: !!s?.active,
      href: SITTER_PROFILE_HREF,
      action: "Rendre mon profil visible",
    },
  ];
  return { role: "gardien", title: "Gardien", steps, complete: steps.every((x) => x.done) };
}

function professional(facts: JourneyFacts): Journey {
  const p = facts.pro;
  const steps: JourneyStep[] = [
    {
      id: "activite",
      label: "Créer mon activité",
      hint: "Nom, catégorie, ville et présentation de ton établissement.",
      done: !!p,
      href: PRO_PROFILE_HREF,
      action: "Créer mon activité",
    },
    {
      id: "prestations",
      label: "Ajouter mes prestations",
      hint: "Les propriétaires choisissent une prestation quand ils demandent un rendez-vous.",
      done: !!p && p.services > 0,
      href: PRO_PROFILE_HREF,
      action: "Ajouter mes prestations",
    },
    {
      id: "creneau",
      label: "Publier un créneau",
      hint: "Sans créneau à venir, personne ne peut te demander de rendez-vous.",
      done: p?.slots === undefined ? undefined : p.slots > 0,
      href: PRO_SLOTS_HREF,
      action: "Publier mon premier créneau",
    },
  ];
  return { role: "professionnel", title: "Professionnel", steps, complete: steps.every((x) => x.done) };
}

/**
 * Prochaine action utile selon ce qui est déjà renseigné. Un rôle est « commencé » dès qu'il existe
 * quelque chose (un animal, un profil de gardien, une activité) : les étapes faites ne sont jamais redemandées.
 */
export function journeyPlan(facts: JourneyFacts): JourneyPlan {
  const journeys: Journey[] = [];
  // Les activités proposées d'abord : elles ont été commencées volontairement.
  if (facts.pro) journeys.push(professional(facts));
  if (facts.sitter) journeys.push(sitter(facts));
  if (facts.pets.length) journeys.push(owner(facts));
  const unavailable = facts.sitter === undefined || facts.pro === undefined ||
    (!!facts.pro && facts.pro.slots === undefined);
  const undecided = !journeys.length && !unavailable;

  const missing: Missing[] = [];
  if (!facts.profile.name?.trim())
    missing.push({ id: "prenom", label: "Ton prénom", href: "#/compte", action: "Ajouter mon prénom" });
  if (!facts.profile.city?.trim())
    missing.push({ id: "ville", label: "Ta ville", href: "#/compte", action: "Ajouter ma ville" });
  for (const pet of facts.pets)
    if (!pet.photos?.[0])
      missing.push({ id: "photo:" + pet.id, label: `Le portrait de ${pet.name}`, href: petHref(pet.id), action: "Ajouter une photo" });
  if (facts.sitter && !facts.sitter.active)
    missing.push({ id: "gardien-pause", label: "Ton profil de gardien est en pause : les propriétaires ne le voient pas", href: SITTER_PROFILE_HREF, action: "Le rendre visible" });
  if (facts.pro && !facts.pro.active)
    missing.push({ id: "activite-pause", label: "Ton activité professionnelle est en pause : elle n’apparaît pas dans l’annuaire", href: PRO_PROFILE_HREF, action: "La republier" });

  let next: JourneyPlan["next"] = null;
  for (const j of journeys) {
    const step = j.steps.find((s) => s.done === false);
    if (step) {
      next = { ...step, role: j.role };
      break;
    }
  }
  if (!next && !undecided) {
    const account = missing.find((m) => m.id === "prenom" || m.id === "ville");
    if (account)
      next = {
        id: account.id,
        label: "Compléter mon compte",
        hint: "Ton prénom et ta ville rendent les échanges plus simples.",
        done: false,
        href: "#/compte",
        action: account.action,
        role: "compte",
      };
  }
  return { journeys, undecided, unavailable, next, missing };
}
