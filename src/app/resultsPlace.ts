import { useEffect, useRef, useState } from 'react';
import { onSessionEnd } from './sessionMemory';

/**
 * Place dans une liste de résultats (Garde, Services) quand on ouvre une fiche : au retour, la même fiche
 * est retrouvée et remise sous les yeux. Rien n'est restauré si les critères ont changé, si la place est
 * ancienne ou si la fiche n'est plus dans les résultats rechargés. En mémoire seulement, pour un seul compte.
 */
type Place = { owner: string; list: string; signature: string; anchor: string; at: number };
let place: Place | null = null;
const MAX_AGE = 30 * 60 * 1000;
onSessionEnd(() => { place = null; });

export function rememberPlace(owner: string, list: string, signature: string, anchor: string, now = Date.now()) {
  place = { owner, list, signature, anchor, at: now };
}

/** Lit puis oublie la place de cette liste : `null` si elle ne vaut plus pour ces critères. */
export function takePlace(owner: string, list: string, signature: string, now = Date.now()): string | null {
  if (!place || place.owner !== owner || place.list !== list) return null;
  const p = place;
  place = null;
  return p.signature === signature && now - p.at <= MAX_AGE ? p.anchor : null;
}

/**
 * Au premier affichage des résultats prêts : rend la place gardée (`onRestore`) si la fiche y est encore,
 * sinon le signale (`lost`) au lieu de montrer un résultat devenu inexact.
 */
export function useResultsPlace({ owner, list, signature, ready, ids, onRestore }: {
  owner: string; list: string; signature: string; ready: boolean; ids: string[]; onRestore: (anchor: string) => void;
}) {
  const [lost, setLost] = useState(false);
  const restore = useRef(onRestore);
  restore.current = onRestore;
  const key = ids.join('|');
  useEffect(() => {
    if (!ready) return;
    const anchor = takePlace(owner, list, signature);
    if (!anchor) return;
    if (ids.includes(anchor)) restore.current(anchor);
    else setLost(true);
    // `key` résume `ids`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, owner, list, signature, key]);
  useEffect(() => { setLost(false); }, [signature]);
  return { lost, dismiss: () => setLost(false) };
}

/** Remet une ligne de résultat au centre de l'écran et y place le focus, sans saut visible. */
export function showRow(container: HTMLElement | null, id: string) {
  requestAnimationFrame(() => {
    const row = Array.from(container?.querySelectorAll<HTMLElement>('[data-id]') ?? []).find((el) => el.dataset.id === id);
    if (!row) return;
    row.scrollIntoView?.({ block: 'center' });
    row.focus({ preventScroll: true });
  });
}
