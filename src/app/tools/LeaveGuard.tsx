import { useEffect, useRef, useState } from 'react';
import { Button, FurrixScope } from '../../design-system';
import './tools.css';

/** Formulaires ouverts avec des modifications non enregistrées (rien n'est stocké : seulement leur présence). */
const dirty = new Set<symbol>();

/**
 * Prévient avant de quitter un formulaire modifié : changement d'écran dans Furrix (lien, bouton retour,
 * retour Android) ou fermeture de la page. Aucun enregistrement automatique, aucune saisie gardée dans le navigateur.
 */
export function useLeaveGuard(unsaved: boolean) {
  useEffect(() => {
    if (!unsaved) return;
    const key = Symbol('formulaire');
    dirty.add(key);
    return () => { dirty.delete(key); };
  }, [unsaved]);
}
export const hasUnsavedForm = () => dirty.size > 0;

/** À placer une fois dans l'application : intercepte la sortie et demande confirmation. */
export function LeaveGuardHost() {
  const [target, setTarget] = useState<string | null>(null);
  const allowed = useRef<string | null>(null);
  const stay = useRef<HTMLElement>(null);
  const opener = useRef<Element | null>(null);
  useEffect(() => {
    const onHash = (event: HashChangeEvent) => {
      if (allowed.current === event.newURL) { allowed.current = null; return; }
      if (!dirty.size || event.newURL === event.oldURL) return;
      // Écouteur en phase de capture : l'écran ne change pas, la saisie reste en place.
      event.stopImmediatePropagation();
      window.history.replaceState(window.history.state, '', event.oldURL);
      opener.current = document.activeElement;
      setTarget(event.newURL);
    };
    const onUnload = (event: BeforeUnloadEvent) => {
      if (!dirty.size) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('hashchange', onHash, true);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('hashchange', onHash, true);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, []);
  useEffect(() => {
    if (!target) return;
    stay.current?.focus();
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  });
  const close = () => {
    setTarget(null);
    (opener.current as HTMLElement | null)?.focus?.();
  };
  const leave = () => {
    const to = target;
    setTarget(null);
    if (!to) return;
    allowed.current = to;
    window.location.assign(to);
  };
  if (!target) return null;
  return <FurrixScope className="app-leave">
    <div className="app-leave__backdrop" onClick={close} />
    <div className="app-leave__box" role="alertdialog" aria-modal="true" aria-labelledby="app-leave-title" aria-describedby="app-leave-text">
      <h2 id="app-leave-title">Quitter sans enregistrer ?</h2>
      <p id="app-leave-text">Tes modifications ne sont pas enregistrées. Si tu quittes ce formulaire, elles seront perdues.</p>
      <div className="app-leave__actions">
        <Button ref={stay} onClick={close}>Rester sur le formulaire</Button>
        <Button variant="quiet" onClick={leave}>Quitter sans enregistrer</Button>
      </div>
    </div>
  </FurrixScope>;
}
