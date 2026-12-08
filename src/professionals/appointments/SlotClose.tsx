import { useRef, useState } from "react";
import { Alert, Button, Card, Stack, StatusBadge } from "../../design-system";
import { AppError } from "../../services/errors";
import type { FurrixClient } from "../../services/supabaseClient";
import { closeSlot } from "./service";
import { slotLabel, type Appointment, type Slot } from "./types";
import "./SlotClose.css";

/** Pourquoi un créneau ne peut pas être fermé ; `null` s'il est libre. */
export function protection(slot: Slot, appointments: Appointment[] | null): string | null {
  if (!slot.available) return "Rendez-vous confirmé : ce créneau reste ouvert.";
  if (appointments?.some((a) => a.slot_id === slot.id && (a.status === "pending" || a.status === "countered")))
    return "Demande en cours : réponds-y avant de fermer ce créneau.";
  return null;
}

type Outcome = { id: string; label: string; status: "closed" | "refused" | "unknown" };
const badge = {
  closed: { status: "ok", label: "Fermé" },
  refused: { status: "stop", label: "Refusé" },
  unknown: { status: "todo", label: "À vérifier" },
} as const;
/** Un refus du serveur (demande ou rendez-vous rattaché, créneau disparu) est certain ; une réponse perdue ne l'est pas. */
const refused = (e: unknown) => e instanceof AppError && ["invalid_data", "forbidden"].includes(e.code);
const count = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** Sélection et bilan gardés par le gestionnaire pendant ses relectures. */
export function useSlotCloseState() {
  const [selected, setSelected] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  return { selected, setSelected, confirming, setConfirming, outcomes, setOutcomes };
}

/**
 * Créneaux à venir, avec sélection des créneaux libres et fermeture groupée après confirmation.
 * Un créneau confirmé ou qui a une demande en cours ne se sélectionne pas, et le serveur refuse de toute façon de le fermer.
 * Fermer un créneau déjà fermé ne change rien : un créneau « à vérifier » peut être refermé sans risque.
 */
export function SlotList({ client, slots, appointments, onClosed, state }: {
  client: FurrixClient; slots: Slot[]; appointments: Appointment[] | null; onClosed: () => void;
  state: ReturnType<typeof useSlotCloseState>;
}) {
  const { selected, setSelected, confirming, setConfirming, outcomes, setOutcomes } = state;
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const free = slots.filter((s) => !protection(s, appointments));
  // Un créneau sélectionné qui n'est plus libre (nouvelle demande, déjà fermé) sort de la sélection.
  const chosen = selected.filter((id) => free.some((s) => s.id === id));
  const toggle = (id: string, on: boolean) => setSelected((list) => on ? [...list.filter((x) => x !== id), id] : list.filter((x) => x !== id));
  const retry = outcomes.filter((o) => o.status === "unknown");

  const run = async (ids: { id: string; label: string }[], again = false) => {
    if (lock.current || !ids.length) return;
    lock.current = true; setBusy(true); setConfirming(false);
    const done: Outcome[] = [];
    for (const item of ids) {
      try {
        await closeSlot(client, item.id);
        done.push({ ...item, status: "closed" });
      } catch (e) {
        done.push({ ...item, status: refused(e) ? "refused" : "unknown" });
      }
    }
    // Une reprise met à jour le bilan en place ; une nouvelle fermeture le remplace.
    setOutcomes((prev) => again ? prev.map((o) => done.find((d) => d.id === o.id) ?? o) : done);
    setSelected([]);
    lock.current = false; setBusy(false);
    if (done.some((o) => o.status === "closed")) onClosed();
  };
  const tally = (s: Outcome["status"]) => outcomes.filter((o) => o.status === s).length;

  return (
    <Stack gap={3}>
      <h2>Mes créneaux à venir</h2>
      {appointments === null && (
        <p className="fx-hint">Les demandes n’ont pas pu être chargées : un créneau qui en a une restera ouvert, le serveur refusera de le fermer.</p>
      )}
      {outcomes.length > 0 && (
        <Card>
          <section aria-label="Bilan de la fermeture">
            <Stack gap={2}>
              <p role="status">
                {count(tally("closed"), "créneau fermé", "créneaux fermés")}, {count(tally("refused"), "refusé", "refusés")}, {tally("unknown")} à vérifier.
              </p>
              <ul className="app-slot-batch__list">
                {outcomes.map((o) => (
                  <li key={o.id}>
                    <span>{o.label}</span>
                    <StatusBadge status={badge[o.status].status}>{badge[o.status].label}</StatusBadge>
                    {o.status !== "closed" && (
                      <p className="fx-hint">
                        {o.status === "refused"
                          ? "Refusé : une demande ou un rendez-vous y est rattaché, ou le créneau n’existe plus. Il reste tel quel."
                          : "Réponse non reçue : il est peut-être déjà fermé. Réessayer ne crée aucun doublon."}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
              <div className="fx-row app-slot-close__acts">
                {retry.length > 0 && (
                  <Button variant="main" size="sm" loading={busy} onClick={() => void run(retry, true)}>
                    Réessayer ({retry.length})
                  </Button>
                )}
                <Button variant="quiet" size="sm" disabled={busy} onClick={() => setOutcomes([])}>Masquer le bilan</Button>
              </div>
            </Stack>
          </section>
        </Card>
      )}
      {slots.length ? (
        <>
          {free.length > 0 && (
            <div className="fx-row app-slot-close__acts">
              <Button variant="out" size="sm" disabled={busy || chosen.length === free.length} onClick={() => setSelected(free.map((s) => s.id))}>
                Tout sélectionner ({free.length} libre{free.length > 1 ? "s" : ""})
              </Button>
              {chosen.length > 0 && (
                <Button variant="quiet" size="sm" disabled={busy} onClick={() => setSelected([])}>Vider la sélection</Button>
              )}
            </div>
          )}
          <ul className="app-slot-close">
            {slots.map((slot) => {
              const why = protection(slot, appointments);
              return (
                <li key={slot.id} className="app-slot-close__item">
                  {why ? (
                    <>
                      <span className="app-slot-close__label">{slotLabel(slot)}</span>
                      <p className="fx-hint">{why}</p>
                    </>
                  ) : (
                    <label className="app-slot-close__label">
                      <input type="checkbox" checked={chosen.includes(slot.id)} disabled={busy}
                        onChange={(e) => { setConfirming(false); toggle(slot.id, e.target.checked); }} />
                      <span>{slotLabel(slot)} · Libre</span>
                    </label>
                  )}
                </li>
              );
            })}
          </ul>
          {chosen.length > 0 && !confirming && (
            <Button variant="out" disabled={busy} onClick={() => setConfirming(true)}>
              Fermer la sélection ({chosen.length})
            </Button>
          )}
          {confirming && chosen.length > 0 && (
            <Alert tone="warn" title={`Fermer ${count(chosen.length, "créneau", "créneaux")} ?`}
              actions={<>
                <Button variant="main" size="sm" loading={busy}
                  onClick={() => void run(slots.filter((s) => chosen.includes(s.id)).map((s) => ({ id: s.id, label: slotLabel(s) })))}>
                  Confirmer la fermeture
                </Button>
                <Button variant="quiet" size="sm" disabled={busy} onClick={() => setConfirming(false)}>Annuler</Button>
              </>}>
              Ils ne seront plus proposés aux propriétaires. Les créneaux avec une demande ou un rendez-vous ne sont pas concernés.
            </Alert>
          )}
        </>
      ) : (
        <p>Aucun créneau publié.</p>
      )}
    </Stack>
  );
}
