/** Les surfaces temporaires se ferment avant que le bouton Retour ne change de page. */
const dismissals = new Map<symbol, () => void>();

export function registerOverlayBack(dismiss: () => void): () => void {
  const key = Symbol('surface temporaire');
  dismissals.set(key, dismiss);
  return () => { dismissals.delete(key); };
}

/** Consomme une seule surface, la dernière ouverte ; aucun déplacement dans l'historique. */
export function dismissTopOverlay(): boolean {
  const entries = [...dismissals.entries()];
  const entry = entries[entries.length - 1];
  if (!entry) return false;
  dismissals.delete(entry[0]);
  entry[1]();
  return true;
}
