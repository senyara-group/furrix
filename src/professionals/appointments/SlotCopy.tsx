import { useState } from "react";
import { Alert, Button, Card, DateField, dayKey, Field, Select, Stack } from "../../design-system";
import type { FurrixClient } from "../../services/supabaseClient";
import { MAX_BATCH, QueueList, usePublishQueue, type Item, type PlannedSlot } from "./SlotBatch";
import { timezone, type Slot } from "./types";

const dayLabel = (day: string) =>
  new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" }).format(new Date(day + "T12:00:00"));
const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const overlaps = (a: PlannedSlot, b: { starts_at: string; ends_at: string }) =>
  new Date(a.starts).getTime() < new Date(b.ends_at).getTime() && new Date(a.ends).getTime() > new Date(b.starts_at).getTime();

/** Jours (heure locale) qui ont au moins un créneau à venir : seuls ceux-là peuvent servir de modèle. */
export const sourceDays = (slots: Slot[]) => [...new Set(slots.map((s) => dayKey(new Date(s.starts_at))))].sort();

/**
 * Horaires d'une journée reportés sur une autre date : mêmes heures locales, même durée.
 * Seuls les horaires sont repris : les demandes et rendez-vous restent sur leur créneau d'origine.
 * Un horaire déjà passé ou qui chevauche un créneau existant n'est pas proposé.
 */
export function copyDay(slots: Slot[], from: string, to: string, now = Date.now()): { slots: PlannedSlot[]; error?: string; skipped: { past: number; taken: number } } {
  const skipped = { past: 0, taken: 0 };
  if (!from || !to) return { slots: [], error: "Choisis la journée modèle et la date où reprendre ses horaires.", skipped };
  if (from === to) return { slots: [], error: "Choisis une autre date que la journée modèle.", skipped };
  const model = slots.filter((s) => dayKey(new Date(s.starts_at)) === from);
  if (!model.length) return { slots: [], error: "Cette journée n’a plus de créneau à venir. Choisis-en une autre.", skipped };
  const copies: PlannedSlot[] = [];
  for (const s of model) {
    const start = new Date(s.starts_at), length = new Date(s.ends_at).getTime() - start.getTime();
    const at = new Date(`${to}T${hhmm(start)}`);
    const copy = { starts: at.toISOString(), ends: new Date(at.getTime() + length).toISOString() };
    if (at.getTime() <= now) skipped.past++;
    else if (slots.some((x) => overlaps(copy, x))) skipped.taken++;
    else copies.push(copy);
  }
  if (!copies.length)
    return { slots: [], error: skipped.taken ? "Tous ces horaires sont déjà occupés à cette date par d’autres créneaux." : "Ces horaires sont déjà passés à cette date : choisis un jour à venir.", skipped };
  if (copies.length > MAX_BATCH) return { slots: [], error: `Cette copie compterait ${copies.length} créneaux : ${MAX_BATCH} au plus.`, skipped };
  return { slots: copies, skipped };
}

/** État de la copie, gardé par le gestionnaire pendant ses relectures (comme le lot). */
export function useSlotCopyState() {
  const [from, setFrom] = useState(""), [to, setTo] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [error, setError] = useState(""), [note, setNote] = useState("");
  return { from, setFrom, to, setTo, items, setItems, error, setError, note, setNote };
}

/** Reprendre les horaires d'une journée sur une autre date, avec un aperçu avant toute publication. */
export function SlotCopy({ client, slots, onPublished, state }: {
  client: FurrixClient; slots: Slot[]; onPublished: () => void; state: ReturnType<typeof useSlotCopyState>;
}) {
  const { from, setFrom, to, setTo, items, setItems, error, setError, note, setNote } = state;
  const queue = usePublishQueue(client, items, setItems, onPublished);
  const days = sourceDays(slots);
  const sent = items.some((i) => i.status !== "ready");
  // Tant qu'un créneau est à vérifier, un nouvel aperçu changerait ses identifiants : il risquerait un doublon.
  const locked = queue.busy || (sent && items.some((i) => i.status === "unknown"));
  const preview = () => {
    const result = copyDay(slots, from, to);
    setError(result.error ?? "");
    const parts = [
      result.skipped.taken && `${result.skipped.taken} horaire${result.skipped.taken > 1 ? "s" : ""} déjà occupé${result.skipped.taken > 1 ? "s" : ""} à cette date`,
      result.skipped.past && `${result.skipped.past} horaire${result.skipped.past > 1 ? "s" : ""} déjà passé${result.skipped.past > 1 ? "s" : ""}`,
    ].filter(Boolean);
    setNote(!result.error && parts.length ? `Non repris : ${parts.join(", ")}.` : "");
    setItems(result.slots.map((s) => ({ ...s, id: crypto.randomUUID(), status: "ready" })));
  };
  return (
    <Card>
      <Stack gap={3}>
        <h2>Reprendre les horaires d’une journée</h2>
        <p>
          Copie les horaires d’une journée sur une autre date. Seuls les horaires sont repris : les demandes et les rendez-vous restent sur
          leur créneau d’origine. Horaires dans ton fuseau : {timezone}.
        </p>
        {days.length ? (
          <fieldset className="app-slot-batch" disabled={locked}>
            <legend className="app-slot-batch__legend">Journée à copier</legend>
            <Field label="Journée modèle">
              <Select value={from} onChange={(e) => setFrom(e.target.value)}>
                <option value="">Choisir…</option>
                {days.map((d) => <option key={d} value={d}>{dayLabel(d)}</option>)}
              </Select>
            </Field>
            <Field label="Nouvelle date">
              <DateField label="Nouvelle date" mode="date" min={dayKey(new Date())} value={to} onChange={setTo} />
            </Field>
          </fieldset>
        ) : (
          <p className="fx-hint">Aucune journée à copier : seules les journées qui ont des créneaux à venir peuvent servir de modèle.</p>
        )}
        {days.length > 0 && (
          <Button variant="out" disabled={locked} onClick={preview}>
            {items.length ? "Préparer une nouvelle copie" : "Voir l’aperçu"}
          </Button>
        )}
        {locked && !queue.busy && <p className="fx-hint">Termine d’abord les créneaux « À vérifier » : une nouvelle copie risquerait un doublon.</p>}
        {error && <Alert tone="err" title={error} />}
        {note && <p className="fx-hint">{note}</p>}
        {items.length > 0 && <QueueList label="Créneaux copiés" items={items} setItems={setItems} queue={queue} />}
      </Stack>
    </Card>
  );
}
