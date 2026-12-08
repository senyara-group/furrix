import { useEffect, useRef, useState } from "react";
import { AppError } from "../../services/errors";
import {
  Alert,
  Button,
  Card,
  DateField,
  dayKey,
  Field,
  halfHours,
  Input,
  Select,
  Stack,
  StatusBadge,
} from "../../design-system";
import type { FurrixClient } from "../../services/supabaseClient";
import { publishSlot } from "./service";
import { slotLabel, timezone } from "./types";

export const MAX_BATCH = 20;
export type Plan = { date: string; start: string; end: string; duration: string };
export type PlannedSlot = { starts: string; ends: string };

/**
 * Créneaux d'une journée, de `start` à `end` (heure locale de l'appareil), par pas de `duration` minutes.
 * Un créneau qui dépasserait l'heure de fin n'est pas proposé. Rien n'est récurrent ni réservé.
 */
export function planSlots(plan: Plan, now = Date.now()): { slots: PlannedSlot[]; error?: string; skippedPast?: number } {
  const minutes = Number(plan.duration);
  const from = new Date(`${plan.date}T${plan.start}`), to = new Date(`${plan.date}T${plan.end}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(plan.date) || !Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()))
    return { slots: [], error: "Choisis une date, une heure de début et une heure de fin." };
  if (to <= from) return { slots: [], error: "L’heure de fin doit suivre l’heure de début." };
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 1440)
    return { slots: [], error: "Indique une durée entre 5 et 1 440 minutes." };
  const all: PlannedSlot[] = [];
  for (let t = from.getTime(); t + minutes * 60_000 <= to.getTime(); t += minutes * 60_000) {
    all.push({ starts: new Date(t).toISOString(), ends: new Date(t + minutes * 60_000).toISOString() });
    if (all.length > MAX_BATCH + 200) break;
  }
  const future = all.filter((s) => new Date(s.starts).getTime() > now);
  if (!all.length) return { slots: [], error: "Aucun créneau complet ne tient entre ces heures avec cette durée." };
  if (!future.length) return { slots: [], error: "Ces horaires sont déjà passés : choisis une date ou une heure à venir." };
  if (future.length > MAX_BATCH)
    return { slots: [], error: `Ce lot compterait ${future.length} créneaux : ${MAX_BATCH} au plus. Raccourcis la plage ou allonge la durée.` };
  return { slots: future, skippedPast: all.length - future.length };
}

export type Status = "ready" | "sending" | "confirmed" | "unknown" | "refused" | "notSent";
export type Item = PlannedSlot & { id: string; status: Status; reason?: string };
const badge: Record<Status, { status: "ok" | "todo" | "draft" | "wait" | "stop"; label: string }> = {
  ready: { status: "draft", label: "Prêt" },
  sending: { status: "wait", label: "Envoi…" },
  confirmed: { status: "ok", label: "Publié" },
  unknown: { status: "todo", label: "À vérifier" },
  refused: { status: "stop", label: "Refusé" },
  notSent: { status: "draft", label: "Non envoyé" },
};
/** Un refus du serveur (chevauchement, horaire invalide, droits) ne se rejoue pas ; une réponse perdue, si. */
const refusedBy = (e: unknown) => e instanceof AppError && ["invalid_data", "forbidden", "rate_limited"].includes(e.code);
const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

/**
 * Envoi d'une liste de créneaux, un par un, avec la fonction de publication existante.
 * Chaque créneau garde son identifiant : une reprise ne crée pas de doublon.
 */
export function usePublishQueue(client: FurrixClient, items: Item[], setItems: (update: (list: Item[]) => Item[]) => void, onPublished: () => void) {
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const running = useRef(false), alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      // Une relecture peut démonter l'écran pendant un envoi : conserver l'identifiant et vérifier à la reprise.
      if (running.current) setItems((list) => list.map((item) => item.status === "sending"
        ? { ...item, status: "unknown", reason: "Envoi interrompu : reprends pour vérifier ce créneau sans le dupliquer." }
        : item));
    };
  }, [setItems]);
  const update = (id: string, next: Partial<Item>) => setItems((list) => list.map((i) => (i.id === id ? { ...i, ...next } : i)));
  const publish = async () => {
    if (running.current) return;
    // Seuls les créneaux prêts, non envoyés ou à vérifier partent, avec leur identifiant d'origine.
    const queue = items.filter((i) => i.status === "ready" || i.status === "notSent" || i.status === "unknown");
    if (!queue.length) return;
    running.current = true;
    setProgress({ done: 0, total: queue.length });
    let confirmed = 0;
    for (const [n, item] of queue.entries()) {
      if (!alive.current) break;
      update(item.id, { status: "sending", reason: undefined });
      try {
        await publishSlot(client, { p_id: item.id, p_starts: item.starts, p_ends: item.ends });
        confirmed++;
        if (alive.current) update(item.id, { status: "confirmed" });
      } catch (e) {
        if (alive.current)
          update(item.id, refusedBy(e)
            ? { status: "refused", reason: "Refusé : chevauche un créneau existant, ou horaire devenu invalide." }
            : { status: "unknown", reason: "Réponse non reçue : il est peut-être publié. « Reprendre » le vérifie sans créer de doublon." });
      }
      if (alive.current) setProgress({ done: n + 1, total: queue.length });
    }
    running.current = false;
    if (alive.current) setProgress(null);
    if (alive.current && confirmed) onPublished();
  };
  return { publish, progress, busy: progress !== null };
}

/** Liste vérifiable avant envoi, état de chaque créneau, bilan et bouton de publication ou de reprise. */
export function QueueList({ label, items, setItems, queue }: {
  label: string; items: Item[]; setItems: (update: (list: Item[]) => Item[]) => void;
  queue: ReturnType<typeof usePublishQueue>;
}) {
  const { progress, busy } = queue;
  const counts = (s: Status) => items.filter((i) => i.status === s).length;
  const sent = items.some((i) => i.status !== "ready");
  const pendingCount = counts("ready") + counts("notSent") + counts("unknown");
  return (
    <section aria-label={label}>
      <Stack gap={2}>
        <h3>{items.length} créneau{items.length > 1 ? "x" : ""} proposé{items.length > 1 ? "s" : ""}</h3>
        <ul className="app-slot-batch__list">
          {items.map((i) => (
            <li key={i.id}>
              <span>{slotLabel({ starts_at: i.starts, ends_at: i.ends })}</span>
              <StatusBadge status={badge[i.status].status}>{badge[i.status].label}</StatusBadge>
              {(i.status === "ready" || i.status === "refused" || i.status === "notSent") && (
                <Button variant="quiet" size="sm" disabled={busy}
                  aria-label={`Retirer le créneau ${slotLabel({ starts_at: i.starts, ends_at: i.ends })}`}
                  onClick={() => setItems((list) => list.filter((x) => x.id !== i.id))}>
                  Retirer
                </Button>
              )}
              {i.reason && <p className="fx-hint">{i.reason}</p>}
            </li>
          ))}
        </ul>
        <p role="status" aria-live="polite">
          {progress
            ? `Publication ${progress.done} / ${progress.total}…`
            : sent
              ? `${plural(counts("confirmed"), "publié")}, ${counts("unknown")} à vérifier, ${plural(counts("refused"), "refusé")}, ${plural(counts("ready") + counts("notSent"), "non envoyé")}.`
              : ""}
        </p>
        {pendingCount > 0 && (
          <Button variant="main" loading={busy} onClick={() => { void queue.publish(); }}>
            {sent ? `Reprendre la publication (${pendingCount})` : `Publier ${pendingCount} créneau${pendingCount > 1 ? "x" : ""}`}
          </Button>
        )}
      </Stack>
    </section>
  );
}

/** Le gestionnaire garde le lot pendant ses relectures, sans conserver les données d'une ancienne réponse serveur. */
export function useSlotBatchState() {
  const [plan, setPlan] = useState<Plan>({ date: "", start: "09:00", end: "12:00", duration: "30" });
  const [items, setItems] = useState<Item[]>([]);
  const [error, setError] = useState(""), [note, setNote] = useState("");
  return { plan, setPlan, items, setItems, error, setError, note, setNote };
}

/**
 * Préparer plusieurs créneaux sur une journée, les vérifier, puis les publier un par un avec la fonction
 * de publication existante. Chaque créneau garde son identifiant : une reprise ne crée pas de doublon.
 */
export function SlotBatch({ client, onPublished, state }: {
  client: FurrixClient; onPublished: () => void;
  state?: ReturnType<typeof useSlotBatchState>;
}) {
  const local = useSlotBatchState();
  const { plan, setPlan, items, setItems, error, setError, note, setNote } = state ?? local;
  const queue = usePublishQueue(client, items, setItems, onPublished);
  const set = (next: Partial<Plan>) => setPlan((p) => ({ ...p, ...next }));
  const open = items.filter((i) => i.status === "unknown");
  const sent = items.some((i) => i.status !== "ready");

  const prepare = () => {
    const result = planSlots(plan);
    setError(result.error ?? "");
    setNote(result.skippedPast ? `${result.skippedPast} créneau${result.skippedPast > 1 ? "x" : ""} déjà passé${result.skippedPast > 1 ? "s" : ""} ne ${result.skippedPast > 1 ? "sont" : "est"} pas proposé${result.skippedPast > 1 ? "s" : ""}.` : "");
    setItems(result.slots.map((s) => ({ ...s, id: crypto.randomUUID(), status: "ready" })));
  };
  const busy = queue.busy;
  return (
    <Card>
      <Stack gap={3}>
        <h2>Plusieurs créneaux sur une journée</h2>
        <p>
          Prépare une série de créneaux, vérifie-la, puis publie-la. Horaires dans ton fuseau : {timezone}. Rien n’est récurrent : un lot
          compte {MAX_BATCH} créneaux au plus.
        </p>
        <fieldset className="app-slot-batch" disabled={busy || (sent && !!open.length)}>
          <legend className="app-slot-batch__legend">Préparation du lot</legend>
          <Field label="Jour">
            <DateField label="Jour" mode="date" min={dayKey(new Date())} value={plan.date} onChange={(date) => set({ date })} />
          </Field>
          <Field label="Début">
            <Select value={plan.start} onChange={(e) => set({ start: e.target.value })}>
              {halfHours().map((h) => <option key={h} value={h}>{h}</option>)}
            </Select>
          </Field>
          <Field label="Fin">
            <Select value={plan.end} onChange={(e) => set({ end: e.target.value })}>
              {[...halfHours().slice(1), "23:59"].map((h) => <option key={h} value={h}>{h}</option>)}
            </Select>
          </Field>
          <Field label="Durée de chaque créneau (minutes)">
            <Input type="number" inputMode="numeric" min={5} max={1440} step={5} value={plan.duration} onChange={(e) => set({ duration: e.target.value })} />
          </Field>
        </fieldset>
        <Button variant="out" disabled={busy || (sent && !!open.length)} onClick={prepare}>
          {items.length ? "Préparer un nouveau lot" : "Préparer les créneaux"}
        </Button>
        {sent && !!open.length && <p className="fx-hint">Termine d’abord les créneaux « À vérifier » : les préparer à nouveau risquerait un doublon.</p>}
        {error && <Alert tone="err" title={error} />}
        {note && <p className="fx-hint">{note}</p>}

        {items.length > 0 && <QueueList label="Créneaux proposés" items={items} setItems={setItems} queue={queue} />}
      </Stack>
    </Card>
  );
}
