import type { Notification } from "./types";

/** Plus récent d'abord, à date égale par identifiant (même ordre que le serveur). */
const newer = (a: Notification, b: Notification) =>
  b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id);

/**
 * Actualisation de la première page sans perdre les pages déjà chargées :
 * la nouvelle première page fait foi pour ce qu'elle contient (titre, lu ou non),
 * les notifications plus anciennes déjà affichées sont gardées, sans doublon.
 */
export function mergeFirstPage(previous: Notification[], first: Notification[]): Notification[] {
  if (previous.length <= first.length) return first;
  const fresh = new Set(first.map((n) => n.id));
  const oldest = first[first.length - 1];
  const kept = previous.filter((n) => !fresh.has(n.id) && (!oldest || newer(oldest, n) < 0));
  return [...first, ...kept].sort(newer);
}

/** Ajout d'une page plus ancienne, sans doublon. */
export function appendPage(previous: Notification[], page: Notification[]): Notification[] {
  const seen = new Set(previous.map((n) => n.id));
  return [...previous, ...page.filter((n) => !seen.has(n.id))].sort(newer);
}

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/** Groupes « Aujourd’hui », « Hier », puis par date (heure locale de l'appareil), dans l'ordre de la liste. */
export function groupByDay(items: Notification[], now = new Date()) {
  const today = dayKey(now);
  const y = new Date(now); y.setDate(now.getDate() - 1);
  const yesterday = dayKey(y);
  const groups: { key: string; label: string; items: Notification[] }[] = [];
  for (const n of items) {
    const d = new Date(n.created_at);
    const key = dayKey(d);
    let group = groups[groups.length - 1];
    if (!group || group.key !== key) {
      const label = key === today ? "Aujourd’hui" : key === yesterday ? "Hier"
        : new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) }).format(d);
      group = { key, label: label.charAt(0).toUpperCase() + label.slice(1), items: [] };
      groups.push(group);
    }
    group.items.push(n);
  }
  return groups;
}
