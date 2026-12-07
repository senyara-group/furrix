import { useEffect, useRef, useState } from 'react';
import { Button, Field, Input, Note } from '../../design-system';
import {
  addToCalendar, canShareNatively, copyLink, directionsHref, directionsInNewTab, shareLink, type CalendarEvent,
} from '../../platform/deviceActions';
import './tools.css';

function useAlive() {
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  return alive;
}

/** « Ajouter à mon agenda » : un fichier .ics avec seulement ce que l'écran affiche déjà. */
export function CalendarButton({ event, filename, note, unavailable }: {
  event: CalendarEvent; filename: string;
  /** Précision toujours affichée (ex. durée non convenue). */
  note?: string;
  /** Ce que la personne peut faire si l'appareil ne permet pas l'ajout (ex. la date à noter). */
  unavailable?: string;
}) {
  const [state, setState] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const alive = useAlive();
  const run = async () => {
    setBusy(true); setState(null);
    try {
      const result = await addToCalendar(event, filename);
      if (!alive.current) return;
      setState(result === 'unavailable' ? { ok:false,text: unavailable ?? 'L’ajout à l’agenda n’est pas disponible dans cette version sur ton appareil. Note les horaires affichés.' } : result === 'cancelled' ? { ok: true, text: 'Ajout à l’agenda annulé.' }
        : result === 'downloaded' ? { ok: true, text: 'Fichier d’agenda téléchargé : ouvre-le pour ajouter l’événement à ton agenda.' }
        : result === 'opened' ? { ok: true, text: 'Choisis ton agenda pour enregistrer l’événement.' }
        : { ok: true, text: 'Choisis ton agenda dans le partage pour enregistrer l’événement.' });
    } catch {
      if (alive.current) setState({ ok: false, text: 'L’agenda n’a pas pu être ouvert sur cet appareil. Note la date affichée ci-dessus.' });
    } finally { if (alive.current) setBusy(false); }
  };
  return <div className="app-tool">
    <Button variant="out" icon="calendar" loading={busy} onClick={() => { void run(); }}>Ajouter à mon agenda</Button>
    {note && <p className="fx-hint">{note}</p>}
    {state && <p role="status" className={state.ok ? 'fx-hint' : 'fx-field__error'}>{state.text}</p>}
  </div>;
}

/**
 * Itinéraire vers un lieu connu seulement par sa commune : on le dit, et l'adresse exacte se convient entre vous.
 * Aucune position n'est demandée dans Furrix : l'application de navigation s'en charge.
 */
export function DirectionsLink({ city, detail }: { city: string; detail: string }) {
  if (!city.trim()) return null;
  const external = directionsInNewTab();
  return <div className="app-tool">
    <Button as="a" variant="out" icon="pin" href={directionsHref(city)} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
      Itinéraire vers {city}
    </Button>
    <p className="fx-hint">Seule la commune est connue : {detail}</p>
  </div>;
}

/** « Partager » et « Copier le lien » d'une fiche publiée ; le lien garde la connexion et la bêta privée. */
export function ShareLinks({ title, url, label, what }: {
  title: string; url: string;
  /** Nom du champ de copie manuelle, ex. « Lien de la fiche ». */
  label: string;
  /** Ce qui est partagé, ex. « la fiche » : repris dans les messages. */
  what: string;
}) {
  const [notice, setNotice] = useState<{ ok: boolean; text: string; manual?: boolean } | null>(null);
  const alive = useAlive();
  const share = async () => {
    setNotice(null);
    try {
      const result = await shareLink(title, url);
      if (!alive.current) return;
      if (result === 'cancelled') setNotice({ ok: true, text: 'Partage annulé : rien n’a été envoyé.' });
      else if (result === 'unavailable') setNotice({ ok: false, text: `Le partage n’est pas disponible ici. Copie le lien ci-dessous pour partager ${what}.`, manual: true });
    } catch {
      if (alive.current) setNotice({ ok: false, text: `Le partage n’a pas abouti. Copie le lien ci-dessous pour partager ${what}.`, manual: true });
    }
  };
  const copy = async () => {
    setNotice(null);
    try { await copyLink(url); if (alive.current) setNotice({ ok: true, text: 'Lien copié.' }); }
    catch { if (alive.current) setNotice({ ok: false, text: `Copie le lien ci-dessous pour partager ${what}.`, manual: true }); }
  };
  return <div className="app-tool app-share">
    <div className="app-tool__row">
      {canShareNatively() && <Button variant="out" icon="share" onClick={() => { void share(); }}>Partager</Button>}
      <Button variant="out" icon="link" onClick={() => { void copy(); }}>Copier le lien</Button>
    </div>
    <Note>Le lien s’ouvre seulement pour les membres connectés autorisés à la bêta Furrix.</Note>
    {notice && <p role="status" className={notice.ok ? 'fx-hint' : 'fx-field__error'}>{notice.text}</p>}
    {notice?.manual && <Field label={label}><Input readOnly value={url} onFocus={(e) => e.target.select()} /></Field>}
  </div>;
}
