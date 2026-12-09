export type AppEntry = 'product' | 'platform-check' | 'home-preview' | 'unavailable';

/** Les aperçus de développement ne sont jamais servis en production ; les anciens modes mènent au produit. */
export function resolveAppEntry(mode: string | undefined, development: boolean): AppEntry {
  if (!mode || mode === 'auth' || mode === 'app') return 'product';
  if (mode === 'legacy' || mode === 'mvp') return 'product';
  if (mode === 'platform-check') return 'platform-check';
  if (mode === 'home-preview') return development ? 'home-preview' : 'unavailable';
  return 'unavailable';
}
