import { useSyncExternalStore } from 'react';
import { onSessionEnd } from '../app/sessionMemory';

/**
 * Communes choisies à la main pendant la session (liste ou « Trouver la ville »), pour Garde et Services.
 * En mémoire seulement, pour un seul compte : jamais de position GPS, d'adresse ni de position d'un autre membre ;
 * le centre de commune déjà connu est réutilisé tel quel, sans nouveau géocodage.
 */
export type RecentTown = { label: string; latitude: number; longitude: number };
const MAX = 5;
let state: { owner: string; towns: RecentTown[] } | null = null;
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };
const none: RecentTown[] = [];
onSessionEnd(() => { state = null; emit(); });

const key = (label: string) => label.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

export function addRecentTown(owner: string, town: RecentTown) {
  const label = town.label.trim();
  if (!label || label === 'Autour de ma position' || !Number.isFinite(town.latitude) || !Number.isFinite(town.longitude)) return;
  const kept = state?.owner === owner ? state.towns.filter((t) => key(t.label) !== key(label)) : [];
  state = { owner, towns: [{ label, latitude: town.latitude, longitude: town.longitude }, ...kept].slice(0, MAX) };
  emit();
}
/** Les communes de ce compte ; celles d'un autre compte sont oubliées, jamais montrées. */
export function recentTowns(owner: string): RecentTown[] {
  if (state && state.owner !== owner) { state = null; }
  return state?.towns ?? none;
}
export function clearRecentTowns(owner: string) {
  if (state?.owner === owner) { state = null; emit(); }
}
export function useRecentTowns(owner: string) {
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    () => (state?.owner === owner ? state.towns : none),
  );
}
