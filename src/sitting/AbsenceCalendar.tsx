import { useEffect, useState } from 'react';
import { Button, DateField, Field, Icon, IconButton, StatusBadge, Text } from '../design-system';
import type { FurrixClient } from '../services/supabaseClient';
import { dayLong, dayShort, nameOf } from './format';
import { listMySittings } from './service';
import type { MySitting, SitterAbsence } from './types';
import './AbsenceCalendar.css';

const pad = (n: number) => String(n).padStart(2, '0');
const keyOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayKey = () => keyOf(new Date());
const addDays = (day: string, n: number) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + n); return keyOf(d); };
/** 1 = lundi … 7 = dimanche, comme la base. */
const weekdayOf = (day: string) => ((new Date(`${day}T12:00:00`).getDay() + 6) % 7) + 1;
const sameAbsence = (a: SitterAbsence, b: SitterAbsence) => a.starts_on === b.starts_on && a.ends_on === b.ends_on;
const covers = (list: SitterAbsence[], day: string) => list.some((a) => a.starts_on <= day && day <= a.ends_on);
const dayFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const absenceLabel = (a: SitterAbsence) => { const from = dayFmt.format(new Date(`${a.starts_on}T12:00:00`)); return a.starts_on === a.ends_on ? from : `${from} → ${dayFmt.format(new Date(`${a.ends_on}T12:00:00`))}`; };
const monthFmt = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });
const longFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const MAX_ABSENCES = 30;
/** Mois affichables : celui en cours et les douze suivants (une absence dure un an au plus). */
const MONTHS = 13;

export type DayState = 'past' | 'off' | 'absent' | 'free';
export type DayInfo = { day: string; state: DayState; pending: boolean; sittings: MySitting[] };

/**
 * État d'un jour pour le gardien : passé, absence, jour non proposé ou disponible.
 * `pending` : l'état diffère de ce qui est enregistré (ajout ou retrait non enregistré, jours proposés modifiés).
 */
export function dayInfo(day: string, now: { weekdays: number[]; absences: SitterAbsence[] }, saved: { weekdays: number[]; absences: SitterAbsence[] }, sittings: MySitting[] = [], today = todayKey()): DayInfo {
  const stateOf = (v: typeof now): DayState => covers(v.absences, day) ? 'absent' : v.weekdays.includes(weekdayOf(day)) ? 'free' : 'off';
  const from = new Date(`${day}T00:00:00`).getTime(), to = new Date(`${addDays(day, 1)}T00:00:00`).getTime();
  const here = sittings.filter((s) => Date.parse(s.starts_at) < to && Date.parse(s.ends_at) > from);
  if (day < today) return { day, state: 'past', pending: false, sittings: here };
  const state = stateOf(now);
  return { day, state, pending: state !== stateOf(saved), sittings: here };
}
const stateText: Record<DayState, string> = { past: 'Passé', off: 'Jour non proposé', absent: 'Absent', free: 'Disponible' };
const describe = (i: DayInfo) => [
  stateText[i.state] + (i.pending ? ', non enregistré' : ''),
  ...i.sittings.map((s) => `garde de ${s.pet_name} (${s.status === 'confirmed' ? 'confirmée' : 'acceptée, paiement attendu'})`),
].join(' ; ');

/** Grille du mois : lignes de lundi à dimanche, jours des mois voisins laissés vides. */
function monthDays(month: string) {
  const first = `${month}-01`;
  const lead = weekdayOf(first) - 1;
  const days: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = first; d.startsWith(month); d = addDays(d, 1)) days.push(d);
  while (days.length % 7) days.push(null);
  return Array.from({ length: days.length / 7 }, (_, i) => days.slice(i * 7, i * 7 + 7));
}
const shiftMonth = (month: string, n: number) => { const d = new Date(`${month}-15T12:00:00`); d.setMonth(d.getMonth() + n); return keyOf(d).slice(0, 7); };

/**
 * Périodes indisponibles du gardien, avec un calendrier mensuel : jours proposés, absences, gardes déjà prévues.
 * Ajout et retrait passent par les commandes habituelles ; rien n'est enregistré avant « Enregistrer » du profil.
 * Une absence n'annule jamais une garde : elle évite seulement de nouvelles demandes sur ces dates.
 */
export function AbsenceCalendar({ client, weekdays, absences, saved, onChange }: {
  client: FurrixClient; weekdays: number[]; absences: SitterAbsence[];
  /** Ce qui est enregistré sur le serveur (au chargement, puis après chaque enregistrement réussi). */
  saved: { weekdays: number[]; absences: SitterAbsence[] };
  onChange: (absences: SitterAbsence[]) => void;
}) {
  const [draft, setDraft] = useState({ from: '', to: '' });
  const [problem, setProblem] = useState('');
  const [month, setMonth] = useState(() => todayKey().slice(0, 7));
  const [sittings, setSittings] = useState<MySitting[] | null | undefined>();
  useEffect(() => {
    let current = true;
    // Gardes accueillies encore à venir : affichées pour mémoire, jamais modifiées ici.
    void listMySittings(client).then((list) => { if (current) setSittings(list.filter((s) => s.role === 'sitter' && (s.status === 'confirmed' || s.status === 'accepted') && Date.parse(s.ends_at) > Date.now())); })
      .catch(() => { if (current) setSittings(null); });
    return () => { current = false; };
  }, [client]);

  const today = todayKey();
  const first = today.slice(0, 7), last = shiftMonth(first, MONTHS - 1);
  const removed = saved.absences.filter((a) => a.ends_on >= today && !absences.some((b) => sameAbsence(a, b)));
  const overlapping = (a: SitterAbsence) => (sittings ?? []).filter((s) => keyOf(new Date(s.starts_at)) <= a.ends_on && keyOf(new Date(s.ends_at)) >= a.starts_on);

  const add = () => {
    const from = draft.from, to = draft.to || draft.from;
    if (!from) { setProblem('Choisis le premier jour de ton absence.'); return; }
    if (to < from) { setProblem('La fin de l’absence doit venir après son début.'); return; }
    if (to < today) { setProblem('Cette période est déjà passée.'); return; }
    if (to > addDays(from, 366)) { setProblem('Une absence dure un an au plus.'); return; }
    if (absences.some((a) => sameAbsence(a, { starts_on: from, ends_on: to }))) { setProblem('Cette période est déjà dans la liste.'); return; }
    if (absences.length >= MAX_ABSENCES) { setProblem(`${MAX_ABSENCES} périodes au plus : retire une période passée ou inutile.`); return; }
    setProblem(''); setDraft({ from: '', to: '' });
    onChange([...absences, { starts_on: from, ends_on: to }].sort((a, b) => a.starts_on.localeCompare(b.starts_on)));
  };
  /** Un jour touché dans le calendrier remplit « Du », puis « Au » : l'ajout reste la commande habituelle. */
  const pick = (day: string) => {
    setProblem('');
    setDraft((d) => !d.from || d.to || day < d.from ? { from: day, to: '' } : { ...d, to: day });
  };
  const changes = removed.length + absences.filter((a) => !saved.absences.some((b) => sameAbsence(a, b))).length;
  const weekdaysChanged = weekdays.join() !== saved.weekdays.join();

  return <div className="gd-cal-wrap">
    <Text variant="label" as="p">Périodes indisponibles</Text>
    <Text variant="body-sm">Vacances, déplacements : tu n’apparais pas dans la recherche sur ces dates. Tu es la seule personne à les voir. Une absence n’annule jamais une garde déjà prévue.</Text>
    {changes || weekdaysChanged ? <p className="gd-cal__pending" role="status"><Icon name="warning" size={16} />
      Modifications en cours, pas encore enregistrées : elles s’appliqueront avec « Enregistrer ».</p> : null}

    <section className="gd-cal" aria-label="Calendrier des disponibilités">
      <div className="gd-cal__nav">
        <IconButton icon="chevronLeft" label="Mois précédent" disabled={month <= first} onClick={() => setMonth((m) => shiftMonth(m, -1))} />
        <h3 className="gd-cal__month" aria-live="polite">{monthFmt.format(new Date(`${month}-15T12:00:00`))}</h3>
        <IconButton icon="chevronLeft" className="gd-cal__next" label="Mois suivant" disabled={month >= last} onClick={() => setMonth((m) => shiftMonth(m, 1))} />
      </div>
      <table className="gd-cal__grid">
        <thead><tr>{dayShort.map((d, i) => <th key={d} scope="col" abbr={dayLong[i]}>{d.charAt(0)}<span className="gd-cal__sr">{dayLong[i]!.slice(1)}</span></th>)}</tr></thead>
        <tbody>{monthDays(month).map((week, w) => <tr key={w}>{week.map((day, i) => {
          if (!day) return <td key={i} />;
          const info = dayInfo(day, { weekdays, absences }, saved, sittings ?? [], today);
          const label = `${longFmt.format(new Date(`${day}T12:00:00`))} : ${describe(info)}`;
          return <td key={day}>
            <button type="button" className={`gd-cal__day gd-cal__day--${info.state}${info.pending ? ' gd-cal__day--pending' : ''}${day === today ? ' gd-cal__day--today' : ''}${draft.from === day || draft.to === day ? ' gd-cal__day--picked' : ''}`}
              aria-label={label} title={describe(info)} disabled={info.state === 'past'} onClick={() => pick(day)}>
              <span aria-hidden>{Number(day.slice(8))}</span>
              {info.sittings.length ? <span className="gd-cal__dot" aria-hidden /> : null}
            </button>
          </td>;
        })}</tr>)}</tbody>
      </table>
      <ul className="gd-cal__legend" aria-label="Légende">
        <li><span className="gd-cal__swatch gd-cal__day--free" aria-hidden />Disponible</li>
        <li><span className="gd-cal__swatch gd-cal__day--off" aria-hidden />Jour non proposé</li>
        <li><span className="gd-cal__swatch gd-cal__day--absent" aria-hidden />Absent</li>
        <li><span className="gd-cal__swatch gd-cal__day--free gd-cal__day--pending" aria-hidden />Changement non enregistré</li>
        <li><span className="gd-cal__swatch gd-cal__swatch--dot" aria-hidden><span className="gd-cal__dot" /></span>Garde prévue</li>
      </ul>
      {sittings === null ? <Text variant="body-sm">Tes gardes n’ont pas pu être chargées ici : elles restent dans « Mes gardes ».</Text> : null}
      <Text variant="body-sm">Touche un jour pour remplir « Du », puis un second pour « Au ».</Text>
    </section>

    {absences.length || removed.length ? <ul className="gd-absences">
      {absences.map((a, i) => {
        const isSaved = saved.absences.some((b) => sameAbsence(a, b));
        const busy = overlapping(a);
        return <li key={`${a.starts_on}-${a.ends_on}-${i}`}>
          <span className="gd-absences__what">
            <span className="fx-num">{absenceLabel(a)}</span>
            <StatusBadge status={isSaved ? 'ok' : 'draft'}>{isSaved ? 'Enregistrée' : 'Ajoutée, non enregistrée'}</StatusBadge>
            {busy.length ? <span className="fx-hint">{busy.map((s) => `La garde de ${s.pet_name} (${nameOf(s.other_name, 'propriétaire')}) reste prévue`).join(' ; ')} : l’absence ne l’annule pas.</span> : null}
          </span>
          <Button variant="quiet" size="sm" icon="close" aria-label={`Retirer la période ${absenceLabel(a)}`} onClick={() => onChange(absences.filter((_, j) => j !== i))}>Retirer</Button>
        </li>;
      })}
      {removed.map((a) => <li key={`retiree-${a.starts_on}-${a.ends_on}`} className="gd-absences__removed">
        <span className="gd-absences__what">
          <span className="fx-num"><del>{absenceLabel(a)}</del></span>
          <StatusBadge status="draft">Retirée, non enregistrée</StatusBadge>
        </span>
        <Button variant="quiet" size="sm" icon="retry" aria-label={`Garder la période ${absenceLabel(a)}`}
          onClick={() => onChange([...absences, a].sort((x, y) => x.starts_on.localeCompare(y.starts_on)))}>Garder</Button>
      </li>)}
    </ul> : <Text variant="body-sm">Aucune période pour l’instant.</Text>}
    <div className="gd-absence-add">
      <Field label="Du"><DateField mode="date" label="Du" value={draft.from} min={today} onChange={(from) => { setProblem(''); setDraft((d) => ({ from, to: d.to && d.to < from ? '' : d.to })); }} /></Field>
      <Field label="Au" optional><DateField mode="date" label="Au" clearable value={draft.to} min={draft.from || today} onChange={(to) => { setProblem(''); setDraft((d) => ({ ...d, to })); }} /></Field>
      <Button variant="out" size="sm" icon="calendar" onClick={add}>Ajouter la période</Button>
    </div>
    {problem ? <p className="fx-field__error" role="alert"><Icon name="warning" size={16} />{problem}</p> : null}
  </div>;
}
