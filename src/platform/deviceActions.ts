import { Capacitor, registerPlugin } from '@capacitor/core';

/**
 * Gestes « hors de Furrix » : ajouter à l'agenda, ouvrir un itinéraire, partager un lien.
 * Aucune donnée n'est envoyée à un service tiers par Furrix : l'appareil ouvre l'application choisie par la personne.
 */

/** Pont Android (MainActivity) : partage et agenda par les applications du téléphone. */
type FurrixDevice = {
  share(options: { title: string; url: string }): Promise<void>;
  openCalendar(options: { ics: string; filename: string; title: string; begin: number; end: number; location?: string }): Promise<{ mode: 'file' | 'insert' }>;
};
let plugin: FurrixDevice | null = null;
const device = () => (plugin ??= registerPlugin<FurrixDevice>('FurrixDevice'));
const androidApp = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
const iosDevice = () =>
  Capacitor.getPlatform() === 'ios' ||
  (typeof navigator !== 'undefined' && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)));

/* ---------- Agenda (.ics) ---------- */

export type CalendarEvent = {
  /** Identifiant stable du fichier ; le comportement d’import dépend de l’agenda. */
  uid: string;
  title: string;
  starts: string;
  /**
   * Fin connue. Absente (durée jamais convenue, comme pour une rencontre) : aucune durée n'est inventée,
   * l'événement n'a pas d'heure de fin (RFC 5545 : il se termine à son début) et l'écran le dit.
   */
  ends?: string | null;
  location?: string | null;
  description?: string | null;
  url?: string | null;
};

const utc = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const escapeText = (v: string) => v.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/([,;])/g, '\\$1');
/** Lignes de 75 octets au plus (RFC 5545), sans couper un caractère. */
function fold(line: string) {
  const out: string[] = [];
  let current = '', size = 0;
  for (const char of line) {
    const bytes = new TextEncoder().encode(char).length;
    if (size + bytes > (out.length ? 74 : 75)) { out.push(current); current = ''; size = 0; }
    current += char; size += bytes;
  }
  out.push(current);
  return out.join('\r\n ');
}

/** Fichier iCalendar d'un seul événement, horaires en UTC : l'agenda les affiche à l'heure locale. */
export function icsFile(event: CalendarEvent, now = new Date()) {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Furrix//Agenda//FR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${event.uid}@furrix.fr`,
    `DTSTAMP:${utc(now.toISOString())}`,
    `DTSTART:${utc(event.starts)}`,
    ...(event.ends ? [`DTEND:${utc(event.ends)}`] : []),
    `SUMMARY:${escapeText(event.title)}`,
    ...(event.location ? [`LOCATION:${escapeText(event.location)}`] : []),
    ...(event.description ? [`DESCRIPTION:${escapeText(event.description)}`] : []),
    ...(event.url ? [`URL:${event.url}`] : []),
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}

export type CalendarResult = 'downloaded' | 'opened' | 'shared' | 'cancelled' | 'unavailable';

/**
 * Web : téléchargement du fichier .ics (l'agenda de l'ordinateur ou du téléphone l'ouvre).
 * Android (application) : ouvre l'agenda du téléphone. iOS (application) : feuille de partage avec le fichier.
 */
export async function addToCalendar(event: CalendarEvent, filename: string): Promise<CalendarResult> {
  const ics = icsFile(event);
  const name = filename.endsWith('.ics') ? filename : filename + '.ics';
  if (androidApp()) {
    await device().openCalendar({ ics, filename: name, title: event.title, begin: Date.parse(event.starts), end: Date.parse(event.ends ?? event.starts), location: event.location ?? undefined });
    return 'opened';
  }
  if (Capacitor.isNativePlatform()) {
    if (typeof File === 'undefined') return 'unavailable';
    const file = new File([ics], name, { type: 'text/calendar' });
    if (typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: event.title }); return 'shared'; }
      catch (e) { if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled'; throw e; }
    }
    return 'unavailable';
  }
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  try {
    const link = document.createElement('a');
    link.href = url; link.download = name; link.rel = 'noopener';
    document.body.appendChild(link); link.click(); link.remove();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
  return 'downloaded';
}

/* ---------- Itinéraire ---------- */

/**
 * Lien d'itinéraire vers un lieu connu par son nom (commune) : l'application de navigation calcule
 * le trajet depuis la position du téléphone, Furrix ne la demande pas.
 */
export function directionsHref(place: string) {
  const q = encodeURIComponent(place.trim());
  if (androidApp()) return `geo:0,0?q=${q}`;
  if (iosDevice()) return `https://maps.apple.com/?daddr=${q}`;
  return `https://www.google.com/maps/dir/?api=1&destination=${q}`;
}
/** Le lien sort-il de l'application (nouvel onglet sur le web) ? */
export const directionsInNewTab = () => !Capacitor.isNativePlatform();

/* ---------- Partage ---------- */

export { furrixLink } from './links';

export type ShareResult = 'shared' | 'cancelled' | 'unavailable';
export const canShareNatively = () => androidApp() || (typeof navigator !== 'undefined' && typeof navigator.share === 'function');

export async function shareLink(title: string, url: string): Promise<ShareResult> {
  if (androidApp()) { await device().share({ title, url }); return 'shared'; }
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return 'unavailable';
  try { await navigator.share({ title, url }); return 'shared'; }
  catch (e) { if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled'; throw e; }
}

export async function copyLink(url: string) {
  if (!navigator.clipboard?.writeText) throw Error('Copie indisponible');
  await navigator.clipboard.writeText(url);
}
