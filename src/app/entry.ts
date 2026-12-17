export type AppEntry = 'product' | 'platform-check' | 'home-preview' | 'unavailable';

/** Choix de l'écran d'entrée ; les anciens prototypes (legacy, mvp) ont été retirés et renvoient au produit. */
export function resolveAppEntry(mode: string | undefined, development: boolean): AppEntry {
  if (!mode || mode === 'auth' || mode === 'app' || mode === 'legacy' || mode === 'mvp') return 'product';
  if (mode === 'platform-check') return 'platform-check';
  if (mode === 'home-preview') return development ? 'home-preview' : 'unavailable';
  return 'unavailable';
}
