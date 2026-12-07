import { onSessionEnd } from '../app/sessionMemory';

/**
 * Brouillon du profil professionnel, en mémoire seulement : un seul compte à la fois, perdu au rechargement
 * ou à la fermeture, effacé à la déconnexion. Aucun fichier, jeton ni donnée financière : le formulaire n'en contient pas.
 */
export type ProfileDraft<T> = { owner: string; form: T; at: number };
let current: ProfileDraft<unknown> | null = null;
onSessionEnd(() => { current = null; });

export function keepDraft<T>(owner: string, form: T, now = Date.now()) {
  current = { owner, form: JSON.parse(JSON.stringify(form)) as T, at: now };
}
/** Le brouillon de ce compte ; celui d'un autre compte est détruit, jamais montré. */
export function readDraft<T>(owner: string): ProfileDraft<T> | null {
  if (current && current.owner !== owner) current = null;
  return current as ProfileDraft<T> | null;
}
export function dropDraft(owner: string) {
  if (current?.owner === owner) current = null;
}
