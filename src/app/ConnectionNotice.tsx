import { useEffect, useState } from 'react';
import { Button, FurrixScope } from '../design-system';

type State = 'online' | 'offline' | 'back';

/**
 * Information discrète quand l'appareil signale une perte de connexion.
 * `navigator.onLine` ne prouve pas que les serveurs répondent : au retour, on dit « semble revenue » et on propose
 * une seule actualisation, à la demande. Aucun envoi rejoué, aucune file d'attente, aucune copie locale.
 */
export function ConnectionNotice({ onRefresh }: { onRefresh?: () => void }) {
  const [state, setState] = useState<State>(() => (typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'online'));
  useEffect(() => {
    const offline = () => setState('offline');
    const online = () => setState((s) => (s === 'offline' ? 'back' : s));
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    return () => {
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
    };
  }, []);
  if (state === 'online') return null;
  return <FurrixScope className="app-connection">
    <div className={`app-connection__box app-connection__box--${state}`} role="status" aria-live="polite">
      {state === 'offline' ? <p>
        <b>Connexion perdue.</b> Certaines actions peuvent échouer. Ce que tu as saisi reste sur cet écran tant qu’il est ouvert, mais n’est pas enregistré.
      </p> : <>
        <p><b>La connexion semble revenue.</b> Si une action a échoué, réessaie-la : rien n’est renvoyé automatiquement.</p>
        <div className="app-connection__actions">
          {onRefresh && <Button size="sm" variant="out" onClick={() => { onRefresh(); setState('online'); }}>Actualiser mes informations</Button>}
          <Button size="sm" variant="quiet" onClick={() => setState('online')}>Fermer</Button>
        </div>
      </>}
    </div>
  </FurrixScope>;
}
