import { DateField, DAY_HOURS, dayKey } from '../design-system';

export { dayKey };
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** « Sam. 22 nov., 10:00 » */
export const longSlot = (iso: string) => cap(new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)));

/* Créneaux : heure locale « AAAA-MM-JJTHH:MM », convertie en ISO à l'envoi. */
const pad = (n: number) => String(n).padStart(2, '0');
const local = (d: Date) => `${dayKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const nextSlotInput = () => `${dayKey(new Date(Date.now() + 2 * 86400_000))}T10:00`;

/** Un créneau à venir (rencontre, garde) : le calendrier Furrix, heures pleines de 8 h à 19 h. */
export function SlotField({ value, onChange, label, min, placeholder = 'Choisir un jour et une heure' }: {
  value: string; onChange: (slot: string) => void; label: string;
  /** Créneau local « AAAA-MM-JJTHH:MM » : seuls les créneaux après lui sont proposés (fin d'une garde). */
  min?: string; placeholder?: string;
}) {
  // Strictement après maintenant (et après `min`) : la première minute suivante est la borne incluse.
  const after = Math.max(Date.now(), min && !Number.isNaN(new Date(min).getTime()) ? new Date(min).getTime() : 0);
  return <DateField label={label} value={value} onChange={onChange} min={local(new Date(after + 60_000))} times={DAY_HOURS} placeholder={placeholder} />;
}
