import { useRef, useState } from "react";
import {
  Alert,
  Button,
  Card,
  DateField,
  dayKey,
  EmptyState,
  Field,
  halfHours,
  Input,
  Stack,
} from "../../design-system";

/** Maintenant, à l’heure locale (« AAAA-MM-JJTHH:MM ») : borne basse du calendrier. */
const localNow = () => {
  const d = new Date();
  return `${dayKey(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
import type { FurrixClient } from "../../services/supabaseClient";
import { ownProfessional } from "../service";
import { closeSlot, listSlots, publishSlot } from "./service";
import { agendaHref, slotLabel, slotsHref, timezone } from "./types";
import { mutationError, RemoteState, useRemote } from "./shared";
import { SlotBatch, useSlotBatchState } from "./SlotBatch";
import { SlotCopy, useSlotCopyState } from "./SlotCopy";
/** Créneaux publiés par l’établissement, sans horaires fictifs. */
export function AvailableSlots({
  client,
  professional,
  owner,
}: {
  client: FurrixClient;
  professional: string;
  owner: string;
}) {
  const remote = useRemote(
    () => listSlots(client, professional),
    [client, professional],
  );
  return (
    <Card>
      <Stack gap={3}>
        <h2>Demander un rendez-vous</h2>
        {owner === professional ? (
          <Button as="a" href={slotsHref} variant="out">
            Gérer mes créneaux
          </Button>
        ) : remote.data ? (
          remote.data.length ? (
            remote.data.map((slot) => (
              <Button
                key={slot.id}
                as="a"
                variant="out"
                href={
                  "#/services?vue=demander&professionnel=" +
                  encodeURIComponent(professional) +
                  "&creneau=" +
                  encodeURIComponent(slot.id)
                }
              >
                {slotLabel(slot)}
              </Button>
            ))
          ) : (
            <p>
              Aucun créneau proposé pour le moment. Tu peux contacter
              directement l’établissement.
            </p>
          )
        ) : (
          <RemoteState {...remote} />
        )}
        <p>
          Horaires affichés dans ton fuseau : {timezone}. Le rendez-vous sera
          réservé après confirmation.
        </p>
      </Stack>
    </Card>
  );
}
/**
 * Publication d'un créneau (formulaire partagé par « Mes créneaux » et l'agenda).
 * Date future, 1 à 1 440 minutes ; l'identifiant est conservé pour rejouer la même publication après une réponse perdue.
 */
export function PublishSlotForm({
  client,
  initialStart = "",
  onPublished,
}: {
  client: FurrixClient;
  /** Valeur de départ du champ (AAAA-MM-JJTHH:MM, heure locale). */
  initialStart?: string;
  onPublished: () => void;
}) {
  const [start, setStart] = useState(initialStart),
    [duration, setDuration] = useState("30"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const pending = useRef<{ payload: string; id: string }>(),
    lock = useRef(false);
  const publish = async () => {
    if (lock.current) return;
    const date = new Date(start),
      minutes = Number(duration);
    if (
      !Number.isFinite(date.getTime()) ||
      date.getTime() <= Date.now() ||
      !Number.isInteger(minutes) ||
      minutes < 1 ||
      minutes > 1440
    ) {
      setError(
        "Choisis une date future et une durée entre 1 et 1 440 minutes.",
      );
      return;
    }
    const starts = date.toISOString(),
      ends = new Date(date.getTime() + minutes * 60000).toISOString(),
      payload = JSON.stringify([starts, ends]);
    if (pending.current?.payload !== payload)
      pending.current = { payload, id: crypto.randomUUID() };
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await publishSlot(client, {
        p_id: pending.current.id,
        p_starts: starts,
        p_ends: ends,
      });
      pending.current = undefined;
      setStart("");
      onPublished();
    } catch (e) {
      setError(mutationError(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return (
    <Card>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void publish();
        }}
      >
        <Stack gap={3}>
          {error && <Alert tone="err" title={error} />}
          <Field label="Début du créneau">
            <DateField
              label="Début du créneau"
              min={localNow()}
              times={halfHours()}
              allowCustomTime
              value={start}
              disabled={busy}
              onChange={setStart}
            />
          </Field>
          <Field label="Durée en minutes">
            <Input
              type="number"
              required
              min={1}
              max={1440}
              step={1}
              value={duration}
              disabled={busy}
              onChange={(e) => setDuration(e.target.value)}
            />
          </Field>
          <Button variant="main" type="submit" loading={busy}>
            Publier le créneau
          </Button>
        </Stack>
      </form>
    </Card>
  );
}
/**
 * Fermeture d'un créneau : refusée par le serveur tant qu'une demande ouverte ou un rendez-vous confirmé y est rattaché.
 */
export function useCloseSlot(client: FurrixClient, onClosed: () => void) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const lock = useRef(false);
  const close = async (id: string) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await closeSlot(client, id);
      onClosed();
    } catch {
      setError(
        "Le créneau n’a pas pu être fermé. Traite ses demandes et rendez-vous en cours, puis réessaie.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return { close, busy, error };
}
/** Un calendrier par activité ; la publication et la fermeture sont contrôlées sur le serveur. */
export function SlotManager({
  client,
  owner,
}: {
  client: FurrixClient;
  owner: string;
}) {
  return <AccountSlotManager key={owner} client={client} owner={owner} />;
}

/** Le changement de compte détruit le lot ; une simple relecture ne le détruit pas. */
function AccountSlotManager({ client, owner }: { client: FurrixClient; owner: string }) {
  const batch = useSlotBatchState();
  const copy = useSlotCopyState();
  const remote = useRemote(
    async () => ({
      profile: await ownProfessional(client, owner),
      slots: await listSlots(client, owner),
    }),
    [client, owner],
  );
  const closing = useCloseSlot(client, remote.reload);
  if (!remote.data) return <RemoteState {...remote} />;
  if (!remote.data.profile)
    return (
      <EmptyState
        icon="calendar"
        title="Crée d’abord ton activité"
        action={
          <Button as="a" href="#/services?vue=profil" variant="out">
            Mon activité professionnelle
          </Button>
        }
      />
    );
  return (
    <Stack gap={4}>
      <p>
        Un calendrier commun à ton activité. Horaires dans ton fuseau :{" "}
        {timezone}. Les créneaux ne doivent pas se chevaucher.
      </p>
      <Button as="a" href={agendaHref()} variant="out" icon="calendar">
        Voir l’agenda
      </Button>
      {!remote.data.profile.active && (
        <Alert tone="info" title="Ton activité est en pause">
          Les créneaux seront visibles quand tu republieras ton activité.
        </Alert>
      )}
      {closing.error && <Alert tone="err" title={closing.error} />}
      <PublishSlotForm client={client} onPublished={remote.reload} />
      <SlotBatch client={client} onPublished={remote.reload} state={batch} />
      <SlotCopy client={client} slots={remote.data.slots} onPublished={remote.reload} state={copy} />

      <h2>Mes créneaux à venir</h2>
      {remote.data.slots.length ? (
        remote.data.slots.map((slot) => (
          <Card key={slot.id}>
            <Stack gap={3}>
              <p>
                {slotLabel(slot)} ·{" "}
                {slot.available ? "Non confirmé" : "Rendez-vous confirmé"}
              </p>
              <Button
                variant="out"
                disabled={closing.busy || !slot.available}
                onClick={() => void closing.close(slot.id)}
              >
                Fermer ce créneau
              </Button>
            </Stack>
          </Card>
        ))
      ) : (
        <p>Aucun créneau publié.</p>
      )}
    </Stack>
  );
}
