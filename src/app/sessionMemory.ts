/**
 * Données gardées seulement en mémoire, le temps de la session du compte (jamais dans le navigateur ni en base).
 * La déconnexion appelle `endSessionMemory` : chaque module y efface ce qu'il garde.
 */
const cleaners = new Set<() => void>();
export function onSessionEnd(clean: () => void) {
  cleaners.add(clean);
  return () => { cleaners.delete(clean); };
}
export function endSessionMemory() {
  for (const clean of cleaners) clean();
}
