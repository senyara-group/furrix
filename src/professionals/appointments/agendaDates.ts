// Calculs de l'agenda professionnel, en heure locale de l'appareil (celle des créneaux saisis).
// Les jours sont des clés AAAA-MM-JJ ; les bornes d'un jour sont recalculées à minuit local,
// ce qui garde des journées de 23 ou 25 heures justes lors des changements d'heure.
import type { AgendaPeriod, Appointment, Slot } from "./types";
export type { AgendaPeriod };

import { dayKey } from "../../design-system";

const pad = (n: number) => String(n).padStart(2, "0");
/** Clé du jour local d'une date (celle des champs de date du design system). */
export const dayOf = dayKey;
/** Minuit local du jour. */
export const startOfDay = (day: string) => {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
};
export const addDays = (day: string, n: number) => {
  const d = startOfDay(day);
  d.setDate(d.getDate() + n);
  return dayOf(d);
};
/** Lundi de la semaine du jour. */
export const weekStart = (day: string) => addDays(day, -((startOfDay(day).getDay() + 6) % 7));
/** Jours affichés : le jour seul, ou les sept jours (lundi → dimanche) de sa semaine. */
export const periodDays = (period: AgendaPeriod, day: string) =>
  period === "jour" ? [day] : Array.from({ length: 7 }, (_, i) => addDays(weekStart(day), i));
/** Période précédente (-1) ou suivante (+1). */
export const shiftPeriod = (period: AgendaPeriod, day: string, dir: -1 | 1) =>
  period === "jour" ? addDays(day, dir) : addDays(weekStart(day), 7 * dir);

const longDay = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const shortDay = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" });
const shortDayYear = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" });
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** « Lundi 30 novembre 2026 » ou « 30 nov. → 6 déc. 2026 ». */
export function periodLabel(period: AgendaPeriod, day: string) {
  if (period === "jour") return capital(longDay.format(startOfDay(day)));
  const days = periodDays("semaine", day);
  return `${shortDay.format(startOfDay(days[0]!))} → ${shortDayYear.format(startOfDay(days[6]!))}`;
}
const dayTitle = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" });
export const dayHeading = (day: string) => capital(dayTitle.format(startOfDay(day)));

const hour = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });
/** Écart à UTC du fuseau de l'appareil à une date (« UTC+1 », « UTC+2 » en été). */
export function utcOffset(date: Date) {
  const minutes = -date.getTimezoneOffset();
  if (!minutes) return "UTC";
  const h = Math.floor(Math.abs(minutes) / 60), m = Math.abs(minutes) % 60;
  return `UTC${minutes > 0 ? "+" : "−"}${h}${m ? ":" + pad(m) : ""}`;
}
/**
 * Fuseau affiché pour la période : nom IANA et écart à UTC ;
 * si l'heure change pendant la période, les deux écarts sont donnés.
 */
export function zoneLabel(period: AgendaPeriod, day: string, zone: string) {
  const days = periodDays(period, day);
  const first = utcOffset(startOfDay(days[0]!));
  const last = utcOffset(startOfDay(addDays(days[days.length - 1]!, 1)));
  return first === last
    ? `Heures affichées dans ton fuseau : ${zone} (${first}).`
    : `Heures affichées dans ton fuseau : ${zone}. Changement d’heure sur cette période : ${first} puis ${last}.`;
}

export type AgendaKind = "libre" | "demande" | "confirme" | "occupe";
export type AgendaEntry = {
  key: string;
  kind: AgendaKind;
  starts_at: string;
  ends_at: string;
  /** Créneau publié encore actif et à venir (fermeture possible s'il est libre). */
  slotId: string | null;
  /** Rendez-vous confirmé sur ce créneau. */
  appointment: Appointment | null;
  /** Demandes ouvertes (en attente de ta réponse ou du propriétaire) rattachées au créneau. */
  requests: Appointment[];
};

const isOpen = (a: Appointment) => a.status === "pending" || a.status === "countered";
/**
 * Regroupe créneaux et rendez-vous reçus : un créneau confirmé devient son rendez-vous,
 * un créneau avec demandes ouvertes reste un créneau « demandé », les autres sont libres.
 * Les rendez-vous confirmés dont le créneau n'est plus listé (commencé, passé) restent affichés.
 */
export function buildEntries(slots: Slot[], appointments: Appointment[]): AgendaEntry[] {
  const received = appointments.filter((a) => a.role === "professional");
  const confirmed = received.filter((a) => a.status === "confirmed");
  const entries: AgendaEntry[] = slots.map((slot) => {
    const appointment = confirmed.find((a) => a.slot_id === slot.id) ?? null;
    const occupied = !slot.available;
    const requests = appointment || occupied ? [] : received.filter((a) => isOpen(a) && a.slot_id === slot.id);
    return {
      key: "slot:" + slot.id,
      kind: appointment ? "confirme" : occupied ? "occupe" : requests.length ? "demande" : "libre",
      starts_at: appointment?.starts_at ?? slot.starts_at,
      ends_at: appointment?.ends_at ?? slot.ends_at,
      slotId: slot.id,
      appointment,
      requests,
    };
  });
  const listed = new Set(slots.map((s) => s.id));
  for (const a of confirmed)
    if (!listed.has(a.slot_id))
      entries.push({ key: "rdv:" + a.id, kind: "confirme", starts_at: a.starts_at, ends_at: a.ends_at, slotId: null, appointment: a, requests: [] });
  return entries.sort((x, y) => Date.parse(x.starts_at) - Date.parse(y.starts_at) || x.key.localeCompare(y.key));
}

export type DayEntry = AgendaEntry & {
  /** Commencé la veille (traverse minuit). */
  fromBefore: boolean;
  /** Se termine le lendemain (traverse minuit). */
  toAfter: boolean;
  /** Heures affichées pour ce jour : « 23:00 → 01:00 (lendemain) », « 23:00 (veille) → 01:00 ». */
  time: string;
};
/** Ce qui occupe une partie du jour local, y compris ce qui traverse minuit (affiché les deux jours). */
export function entriesOn(entries: AgendaEntry[], day: string): DayEntry[] {
  const from = startOfDay(day).getTime(), to = startOfDay(addDays(day, 1)).getTime();
  return entries
    .filter((e) => Date.parse(e.starts_at) < to && Date.parse(e.ends_at) > from)
    .map((e) => {
      const start = Date.parse(e.starts_at), end = Date.parse(e.ends_at);
      const fromBefore = start < from, toAfter = end > to;
      return {
        ...e,
        fromBefore,
        toAfter,
        time: `${hour.format(start)}${fromBefore ? " (veille)" : ""} → ${hour.format(end)}${toAfter ? " (lendemain)" : ""}`,
      };
    });
}
