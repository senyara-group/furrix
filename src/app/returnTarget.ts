import { gardeHref } from '../sitting/links';
import { professionalHref } from '../professionals/types';
import { lostHref } from '../lost-pets/links';

/**
 * Fiche partagée à retrouver après la connexion : seulement les adresses de partage de Furrix
 * (fiche gardien, fiche professionnelle, alerte d'animal perdu), reconstruites à partir d'un identifiant
 * vérifié. Jamais d'adresse externe, de paramètre libre, de jeton ni de lien Stripe.
 *
 * Gardée une heure au plus dans ce navigateur, pour survivre à l'inscription, à l'invitation ou au lien
 * de confirmation ouvert dans un nouvel onglet ; consommée une seule fois, oubliée à la déconnexion.
 */
const KEY = 'furrix:fiche-a-retrouver';
const TTL = 60 * 60 * 1000;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function only(params: URLSearchParams, allowed: string[]) {
  const keys = [...params.keys()];
  return keys.every((k) => allowed.includes(k)) && new Set(keys).size === keys.length;
}

/** Adresse canonique d'une fiche partagée, ou `null` si l'adresse n'en est pas une. */
export function sharedTarget(hash: string): string | null {
  const match = /^#\/([a-z-]+)(?:\?([^#]*))?$/.exec(hash);
  if (!match) return null;
  const [, route, query = ''] = match;
  const params = new URLSearchParams(query);
  if (route === 'garde') {
    const id = params.get('gardien') ?? '';
    const vue = params.get('vue');
    return only(params, ['vue', 'gardien']) && (vue === null || vue === 'fiche') && uuid.test(id) ? gardeHref({ vue: 'fiche', gardien: id }) : null;
  }
  if (route === 'services') {
    const id = params.get('professionnel') ?? '';
    return only(params, ['professionnel']) && uuid.test(id) ? professionalHref(id) : null;
  }
  if (route === 'animaux-perdus') {
    const id = params.get('alerte') ?? '';
    return only(params, ['alerte']) && uuid.test(id) ? lostHref('list', id) : null;
  }
  return null;
}

export function rememberTarget(hash: string, now = Date.now()) {
  const target = sharedTarget(hash);
  if (!target) return;
  try { localStorage.setItem(KEY, JSON.stringify({ hash: target, at: now })); } catch { /* sans stockage : la connexion directe garde l'adresse */ }
}

/** Lit puis efface la cible : elle ne revient jamais une seconde fois. */
export function takeTarget(now = Date.now()): string | null {
  let raw: string | null = null;
  try { raw = localStorage.getItem(KEY); localStorage.removeItem(KEY); } catch { return null; }
  if (!raw) return null;
  try {
    const saved = JSON.parse(raw) as { hash?: unknown; at?: unknown };
    if (typeof saved.hash !== 'string' || typeof saved.at !== 'number' || now - saved.at > TTL || saved.at > now + 60_000) return null;
    return sharedTarget(saved.hash);
  } catch { return null; }
}

export function forgetTarget() {
  try { localStorage.removeItem(KEY); } catch { /* rien à oublier */ }
}

/** À la première ouverture de l'espace connecté (accès bêta vérifié) : remet l'adresse de la fiche avant le premier rendu. */
export function resumeTarget() {
  const target = takeTarget();
  if (target && window.location.hash !== target)
    window.history.replaceState(null, '', window.location.pathname + window.location.search + target);
}
