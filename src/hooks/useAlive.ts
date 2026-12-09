import { useEffect, useRef } from 'react';

/** Vrai tant que le composant est affiché : une réponse arrivée après sa fermeture ne met rien à jour. */
export function useAlive() {
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  return alive;
}
