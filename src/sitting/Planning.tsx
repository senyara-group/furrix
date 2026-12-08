import { useEffect, useState } from 'react';
import { Alert, Button, Card, EmptyState, IconButton, Loading, Note, PageHeader, Segmented, Stack, StatusBadge } from '../design-system';
import type { FurrixClient } from '../services/supabaseClient';
import { dayHeading, dayOf, periodDays, periodLabel, shiftPeriod, startOfDay, addDays, zoneLabel } from '../professionals/appointments/agendaDates';
import { listMySittings } from './service';
import { clock, nameOf, phaseOf, serviceLabel, shortPeriod, statusOf, type Phase } from './format';
import { gardeHref, type PlanningPeriod } from './links';
import type { MySitting } from './types';
import './Planning.css';

/** Les gardes vivantes ; les demandes closes (retirées, refusées, expirées, annulées) ne s'affichent que sur demande. */
const LIVE: Phase[] = ['pending', 'accepted', 'booked', 'ongoing', 'done'];
const LIMIT = 100;
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
type Side = 'toutes' | 'confiees' | 'accueillies';

/** Repère visuel du statut (bordure) : la couleur double toujours un texte. */
const kindOf = (phase: Phase) => phase === 'booked' || phase === 'ongoing' || phase === 'done' ? 'ok' : phase === 'pending' || phase === 'accepted' ? 'wait' : 'stop';

/** Heures d'une garde vues depuis un jour : elle peut commencer avant, finir après, ou couvrir toute la journée. */
export function hoursOn(s: Pick<MySitting, 'starts_at' | 'ends_at'>, day: string) {
  const from = startOfDay(day).getTime(), to = startOfDay(addDays(day, 1)).getTime();
  const start = Date.parse(s.starts_at), end = Date.parse(s.ends_at);
  const begins = start >= from, finishes = end <= to;
  if (begins && finishes) return `${clock(s.starts_at)} → ${clock(s.ends_at)}`;
  if (begins) return `À partir de ${clock(s.starts_at)}`;
  if (finishes) return `Jusqu’à ${clock(s.ends_at)}`;
  return 'Toute la journée';
}
/** Gardes qui occupent une partie du jour local. */
export const sittingsOn = (list: MySitting[], day: string) => {
  const from = startOfDay(day).getTime(), to = startOfDay(addDays(day, 1)).getTime();
  return list.filter((s) => Date.parse(s.starts_at) < to && Date.parse(s.ends_at) > from);
};

function Entry({ s, day, origin }: { s: MySitting; day: string; origin: { periode: PlanningPeriod; date: string } }) {
  const phase = phaseOf(s);
  const other = nameOf(s.other_name, s.role === 'owner' ? 'Le gardien' : 'Le propriétaire');
  const badge = statusOf(phase, s.role, other, s.cancelled_by === (s.role === 'owner' ? s.owner_id : s.sitter_id));
  const side = s.role === 'owner' ? `Confiée à ${other}` : `Accueillie · de ${other}`;
  return (
    <li className={`gd-plan__item gd-plan__item--${kindOf(phase)} gd-plan__item--${s.role}`}>
      <a className="gd-plan__link" href={gardeHref({ vue: 'suivi', demande: s.id, depuis: 'planning', ...origin })}>
        <span className="gd-plan__time">{hoursOn(s, day)}</span>
        <span className="gd-plan__body">
          <span className="gd-plan__what"><b>{s.pet_name}</b> · {serviceLabel[s.service]}</span>
          <span className="gd-plan__side">{side}</span>
          <StatusBadge status={badge.status}>{badge.label}</StatusBadge>
          {phase === 'accepted' && <span className="gd-plan__muted">Pas encore confirmée : le paiement n’est pas fait.</span>}
          <span className="gd-plan__muted">{shortPeriod(s.starts_at, s.ends_at)}</span>
        </span>
      </a>
    </li>
  );
}

/**
 * Planning des gardes, par jour ou par semaine : gardes confiées (je suis le propriétaire) et accueillies (je suis le gardien),
 * avec leur statut réel. Une demande acceptée mais non payée n'est jamais présentée comme confirmée.
 * Une seule lecture ; changer de période ne recharge rien. Chaque garde ouvre son suivi existant.
 */
export function SittingPlanning({ client, period, date, onPeriod }: {
  client: FurrixClient; period: PlanningPeriod; date: string | null; onPeriod: (period: PlanningPeriod, date?: string) => void;
}) {
  const today = dayOf(new Date());
  const day = date ?? today;
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'error'; list: MySitting[] }>({ status: 'loading', list: [] });
  const [attempt, setAttempt] = useState(0);
  const [side, setSide] = useState<Side>('toutes');
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    let current = true; setState((s) => ({ ...s, status: 'loading' }));
    void listMySittings(client).then((list) => { if (current) setState({ status: 'ready', list }); })
      .catch(() => { if (current) setState({ status: 'error', list: [] }); });
    return () => { current = false; };
  }, [client, attempt]);

  const days = periodDays(period, day);
  const isWeek = period === 'semaine';
  const mine = state.list.filter((s) => side === 'toutes' || (side === 'confiees') === (s.role === 'owner'));
  const shown = mine.filter((s) => closed || LIVE.includes(phaseOf(s)));
  const byDay = days.map((d) => ({ day: d, list: sittingsOn(shown, d).sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at)) }));
  const hidden = days.reduce((n, d) => n + sittingsOn(mine, d).length, 0) - byDay.reduce((n, d) => n + d.list.length, 0);
  const origin = { periode: period, date: day };

  return <section aria-label="Planning des gardes">
    <PageHeader back={{ label: 'Mes gardes', onClick: () => { window.location.hash = gardeHref({ vue: 'mes-gardes' }); } }} title="Planning des gardes"
      subtitle="Les gardes que tu confies et celles que tu accueilles, jour par jour." showTitleOnPhone />
    <Stack gap={4}>
      <div className="gd-plan__bar">
        <Segmented aria-label="Affichage du planning" value={period} onChange={(p) => onPeriod(p, day)}
          options={[{ value: 'jour', label: 'Jour' }, { value: 'semaine', label: 'Semaine' }]} />
        <Button variant="out" size="sm" disabled={days.includes(today)} onClick={() => onPeriod(period)}>Aujourd’hui</Button>
      </div>
      <div className="gd-plan__nav">
        <IconButton icon="chevronLeft" label={isWeek ? 'Semaine précédente' : 'Jour précédent'} onClick={() => onPeriod(period, shiftPeriod(period, day, -1))} />
        <h2 className="gd-plan__period" aria-live="polite">{periodLabel(period, day)}</h2>
        <IconButton icon="chevronLeft" className="gd-plan__next" label={isWeek ? 'Semaine suivante' : 'Jour suivant'} onClick={() => onPeriod(period, shiftPeriod(period, day, 1))} />
      </div>
      <p className="gd-plan__muted">{zoneLabel(period, day, zone)}</p>
      <div className="gd-plan__bar">
        <Segmented aria-label="Gardes affichées" value={side} onChange={setSide}
          options={[{ value: 'toutes', label: 'Toutes' }, { value: 'confiees', label: 'Confiées' }, { value: 'accueillies', label: 'Accueillies' }]} />
        <label className="gd-plan__check">
          <input type="checkbox" checked={closed} onChange={(e) => setClosed(e.target.checked)} />
          Afficher aussi les demandes closes
        </label>
      </div>
      {state.status === 'loading' ? <Loading label="Chargement du planning…" />
        : state.status === 'error' ? <Alert tone="err" title="Le planning n’a pas pu être chargé." actions={<Button variant="out" size="sm" icon="retry" onClick={() => setAttempt((a) => a + 1)}>Réessayer</Button>} />
        : <>
          {byDay.every((d) => !d.list.length)
            ? <EmptyState icon="calendar" title={isWeek ? 'Aucune garde cette semaine' : 'Aucune garde ce jour-là'}>
                {hidden ? `${hidden} demande${hidden > 1 ? 's' : ''} close${hidden > 1 ? 's' : ''} sur cette période : coche « Afficher aussi les demandes closes » pour la voir.` : 'Rien de prévu sur cette période.'}
              </EmptyState>
            : <div className="gd-plan__days">
                {byDay.map(({ day: d, list }) => isWeek
                  ? <Card as="section" key={d} className="gd-plan__weekday" aria-label={dayHeading(d)}>
                      <button type="button" className="gd-plan__dayhead" onClick={() => onPeriod('jour', d)}>
                        <span>{dayHeading(d)}</span>
                        {d === today && <StatusBadge status="todo">Aujourd’hui</StatusBadge>}
                        <span className="gd-plan__muted">{list.length ? `${list.length} garde${list.length > 1 ? 's' : ''}` : 'Rien de prévu'}</span>
                      </button>
                      {list.length > 0 && <ul className="gd-plan__list">{list.map((s) => <Entry key={s.id} s={s} day={d} origin={origin} />)}</ul>}
                    </Card>
                  : <ul key={d} className="gd-plan__list" aria-label={dayHeading(d)}>{list.map((s) => <Entry key={s.id} s={s} day={d} origin={origin} />)}</ul>)}
              </div>}
          {hidden > 0 && !closed && byDay.some((d) => d.list.length) && <p className="gd-plan__muted">{hidden} demande{hidden > 1 ? 's' : ''} close{hidden > 1 ? 's' : ''} masquée{hidden > 1 ? 's' : ''} sur cette période.</p>}
          {state.list.length >= LIMIT && <Note>Seules les {LIMIT} gardes les plus récentes sont chargées : des gardes plus anciennes peuvent manquer au planning.</Note>}
        </>}
    </Stack>
  </section>;
}
