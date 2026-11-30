import { useState } from "react";
import {
  Alert,
  Button,
  Card,
  EmptyState,
  IconButton,
  Loading,
  Note,
  Segmented,
  Stack,
  StatusBadge,
  type Status,
} from "../../design-system";
import type { FurrixClient } from "../../services/supabaseClient";
import { ownProfessional } from "../service";
import {
  buildEntries,
  dayHeading,
  dayOf,
  entriesOn,
  periodDays,
  periodLabel,
  shiftPeriod,
  zoneLabel,
  type AgendaPeriod,
  type DayEntry,
} from "./agendaDates";
import { listAppointments, listSlots } from "./service";
import { useRemote } from "./shared";
import { PublishSlotForm, useCloseSlot } from "./Slots";
import { chatHref, detailHref, receivedHref, timezone, type Appointment, type Origin } from "./types";

const who = (a: Appointment) => a.owner_name?.trim() || "Un membre bêta";
const summary = (a: Appointment) => [a.service_name, who(a), a.pet_name].filter(Boolean).join(" · ");

/** Statut affiché : toujours écrit, jamais la couleur seule. */
function badge(e: DayEntry): { status: Status; label: string } {
  if (e.kind === "confirme") return { status: "ok", label: "Rendez-vous confirmé" };
  if (e.kind === "libre") return { status: "draft", label: "Créneau libre" };
  if (e.kind === "occupe") return { status: "wait", label: "Créneau occupé" };
  const todo = e.requests.filter((r) => r.status === "pending").length;
  return todo
    ? { status: "todo", label: todo > 1 ? `${todo} demandes à traiter` : "Demande à traiter" }
    : { status: "wait", label: "En attente du propriétaire" };
}

function Entry({
  entry,
  origin,
  compact,
  closing,
}: {
  entry: DayEntry;
  origin: Origin;
  compact: boolean;
  closing: ReturnType<typeof useCloseSlot>;
}) {
  const b = badge(entry);
  const ended = Date.parse(entry.ends_at) <= Date.now();
  const links = (a: Appointment) => (
    <div className="app-agenda__links">
      <Button as="a" size="sm" variant="quiet" href={detailHref(a.id, origin)}>
        Voir le détail
      </Button>
      <Button as="a" size="sm" variant="quiet" icon="message" href={chatHref(a.id, origin)}>
        Conversation
      </Button>
    </div>
  );
  return (
    <li className={`app-agenda__item app-agenda__item--${entry.kind}`}>
      <div className="app-agenda__time">
        <strong>{entry.time}</strong>
        {(entry.fromBefore || entry.toAfter) && <span className="app-agenda__muted">Traverse minuit</span>}
      </div>
      <div className="app-agenda__body">
        <StatusBadge status={b.status}>{b.label}</StatusBadge>
        {entry.kind === "occupe" && <p className="app-agenda__muted">Ce créneau est réservé. Son rendez-vous ne figure pas dans les demandes chargées.</p>}
        {entry.appointment && (
          <>
            <p className="app-agenda__what">{summary(entry.appointment)}</p>
            {links(entry.appointment)}
          </>
        )}
        {entry.requests.map((r) => (
          <div key={r.id} className="app-agenda__request">
            <p className="app-agenda__what">
              {summary(r)}
              {r.status === "countered" && <span className="app-agenda__muted"> · créneau proposé par toi</span>}
            </p>
            {links(r)}
          </div>
        ))}
        {!compact && entry.slotId && !ended && (entry.kind === "libre" || entry.kind === "demande") && (
          entry.kind === "libre" ? (
            <Button size="sm" variant="out" disabled={closing.busy} onClick={() => void closing.close(entry.slotId!)}>
              Fermer ce créneau
            </Button>
          ) : (
            <p className="app-agenda__muted">
              Pour fermer ce créneau, traite d’abord ses demandes (accepter, refuser ou proposer un autre créneau).
            </p>
          )
        )}
      </div>
    </li>
  );
}

/**
 * Agenda de l'établissement, par jour ou par semaine : créneaux libres, demandes en attente et rendez-vous confirmés.
 * Une seule lecture des créneaux et rendez-vous ; changer de période ne recharge rien.
 */
export function Agenda({
  client,
  owner,
  period,
  date,
  onPeriod,
}: {
  client: FurrixClient;
  owner: string;
  period: AgendaPeriod;
  /** Jour affiché (AAAA-MM-JJ) ; aujourd'hui si absent. */
  date: string | null;
  onPeriod: (period: AgendaPeriod, date?: string) => void;
}) {
  const today = dayOf(new Date());
  const day = date ?? today;
  const remote = useRemote(async () => {
    const [profile, slots, appointments] = await Promise.all([
      ownProfessional(client, owner),
      listSlots(client, owner),
      listAppointments(client),
    ]);
    return { profile, slots, appointments };
  }, [client, owner]);
  const [publishing, setPublishing] = useState(false),
    [done, setDone] = useState("");
  const closing = useCloseSlot(client, () => {
    setDone("Créneau fermé.");
    remote.reload();
  });
  const days = periodDays(period, day);
  const hasToday = days.includes(today);
  const origin: Origin = { from: "agenda", period, date: day };
  const entries = remote.data ? buildEntries(remote.data.slots, remote.data.appointments) : [];
  const byDay = days.map((d) => ({ day: d, entries: entriesOn(entries, d) }));
  const empty = byDay.every((d) => !d.entries.length);
  const go = (nextPeriod: AgendaPeriod, nextDay?: string) => {
    setDone("");
    setPublishing(false);
    onPeriod(nextPeriod, nextDay);
  };
  const defaultStart = (() => {
    const start = `${day}T09:00`;
    return new Date(start).getTime() > Date.now() ? start : "";
  })();
  const isWeek = period === "semaine";
  return (
    <Stack gap={4}>
      <div className="app-agenda__bar">
        <Segmented
          aria-label="Affichage de l’agenda"
          value={period}
          onChange={(p) => go(p, day)}
          options={[
            { value: "jour", label: "Jour" },
            { value: "semaine", label: "Semaine" },
          ]}
        />
        <Button variant="out" size="sm" disabled={hasToday} onClick={() => go(period)}>
          Aujourd’hui
        </Button>
      </div>
      <div className="app-agenda__nav">
        <IconButton icon="chevronLeft" label={isWeek ? "Semaine précédente" : "Jour précédent"} onClick={() => go(period, shiftPeriod(period, day, -1))} />
        <h2 className="app-agenda__period" aria-live="polite">
          {periodLabel(period, day)}
        </h2>
        <IconButton
          icon="chevronLeft"
          className="app-agenda__next"
          label={isWeek ? "Semaine suivante" : "Jour suivant"}
          onClick={() => go(period, shiftPeriod(period, day, 1))}
        />
      </div>
      <p className="app-agenda__muted">{zoneLabel(period, day, timezone)}</p>
      {done && <Alert tone="ok" title={done} />}
      {closing.error && <Alert tone="err" title={closing.error} />}
      {remote.error ? (
        <Alert
          tone="err"
          title="L’agenda n’a pas pu être chargé. Vérifie ta connexion puis réessaie."
          actions={
            <Button variant="out" icon="retry" onClick={remote.reload}>
              Réessayer
            </Button>
          }
        />
      ) : !remote.data ? (
        <Loading label="Chargement de l’agenda…" />
      ) : !remote.data.profile ? (
        <EmptyState
          icon="calendar"
          title="Crée d’abord ton activité"
          action={
            <Button as="a" href="#/services?vue=profil" variant="out">
              Mon activité professionnelle
            </Button>
          }
        />
      ) : (
        <>
          {!remote.data.profile.active && (
            <Alert tone="info" title="Ton activité est en pause">
              Les créneaux seront visibles quand tu republieras ton activité.
            </Alert>
          )}
          <div className="app-pro-actions">
            <Button variant={publishing ? "quiet" : "out"} icon="calendar" onClick={() => setPublishing((p) => !p)}>
              {publishing ? "Annuler la publication" : "Publier un créneau"}
            </Button>
            <Button as="a" href={receivedHref()} variant="quiet">
              Demandes reçues
            </Button>
            <Button variant="quiet" icon="retry" onClick={() => { setDone(""); remote.reload(); }}>
              Actualiser
            </Button>
          </div>
          {publishing && (
            <PublishSlotForm
              key={day}
              client={client}
              initialStart={defaultStart}
              onPublished={() => {
                setPublishing(false);
                setDone("Créneau publié.");
                remote.reload();
              }}
            />
          )}
          {empty ? (
            <EmptyState icon="calendar" title={isWeek ? "Rien de prévu cette semaine" : "Rien de prévu ce jour-là"}>
              {days[days.length - 1]! < today
                ? "Les créneaux passés ne restent pas dans l’agenda : seuls les rendez-vous confirmés y sont conservés."
                : "Aucun créneau publié ni rendez-vous sur cette période."}
            </EmptyState>
          ) : (
            <div className={isWeek ? "app-agenda__week" : "app-agenda__day"}>
              {byDay.map(({ day: d, entries: list }) =>
                isWeek ? (
                  <Card as="section" key={d} className="app-agenda__weekday" aria-label={dayHeading(d)}>
                    <button type="button" className="app-agenda__dayhead" onClick={() => go("jour", d)}>
                      <span>{dayHeading(d)}</span>
                      {d === today && <StatusBadge status="todo">Aujourd’hui</StatusBadge>}
                      <span className="app-agenda__muted">{list.length ? `${list.length} élément${list.length > 1 ? "s" : ""}` : "Rien de prévu"}</span>
                    </button>
                    {list.length > 0 && (
                      <ul className="app-agenda__list">
                        {list.map((e) => <Entry key={e.key} entry={e} origin={origin} compact closing={closing} />)}
                      </ul>
                    )}
                  </Card>
                ) : (
                  <ul key={d} className="app-agenda__list" aria-label={dayHeading(d)}>
                    {list.map((e) => <Entry key={e.key} entry={e} origin={origin} compact={false} closing={closing} />)}
                  </ul>
                ),
              )}
            </div>
          )}
          <Note>
            L’agenda montre les 100 prochains créneaux publiés et les 100 demandes les plus récentes. Les créneaux passés ou fermés n’y figurent plus.
          </Note>
        </>
      )}
    </Stack>
  );
}
