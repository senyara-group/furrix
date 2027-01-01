import { Capacitor } from '@capacitor/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button } from '../design-system';
import type { FurrixClient } from '../services/supabaseClient';
import { gardeHref } from './links';
import { listMySittings } from './service';
import type { MySitting } from './types';

/**
 * Retour de Stripe. L'adresse de retour (fixée côté serveur) ne dit pas quelle garde a été payée :
 * avant d'ouvrir Stripe, on retient seulement l'identifiant de la demande dans la session de l'onglet.
 * Ni lien, ni montant, ni réponse Stripe. Ce repère ne prouve rien : seule la garde relue en base compte.
 */
const KEY = 'furrix:checkout-return';
const TTL = 2 * 60 * 60 * 1000;
/**
 * Web : l'onglet (sessionStorage) suffit, Stripe revient dans le même onglet.
 * Android et iPhone : le système peut fermer l'application pendant que Stripe est ouvert ; sessionStorage
 * serait alors perdu. On garde le même repère (identifiant et heure seulement) dans localStorage, borné à 2 h.
 */
const store = (): Storage => Capacitor.isNativePlatform() ? localStorage : sessionStorage;
export function markCheckoutStart(id: string, now = Date.now()) {
  try { store().setItem(KEY, JSON.stringify({ id, at: now })); } catch { /* Sans stockage : retour générique. */ }
}
export function readCheckoutStart(now = Date.now()): string | null {
  try {
    const v = JSON.parse(store().getItem(KEY) ?? 'null') as { id?: unknown; at?: unknown } | null;
    if (!v || typeof v.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(v.id) || typeof v.at !== 'number' || now - v.at > TTL || v.at > now + 60_000) return null;
    return v.id;
  } catch { return null; }
}
/** Une autre garde peut avoir ouvert Stripe depuis le début de la relecture. */
export function clearCheckoutStart(id: string) {
  try { if (readCheckoutStart() === id) store().removeItem(KEY); } catch { /* idem */ }
}
export type ReturnKind = 'retour' | 'interrompu';
export const returnKind = (hash: string): ReturnKind | null => {
  const v = new URLSearchParams(hash.split('?')[1] ?? '').get('paiement');
  return v === 'retour' || v === 'interrompu' ? v : null;
};

/** Relectures espacées (~1 min au total). Au-delà, on ne conclut rien : « vérification en cours », jamais « échec ». */
export const SETTLE_DELAYS = [2000, 4000, 8000, 15000, 30000];
export type SettlePhase = 'idle' | 'checking' | 'confirmed' | 'closed' | 'slow' | 'offline';
const closedStates = ['withdrawn', 'declined', 'expired', 'cancelled'];

/** Relit la garde jusqu'à sa confirmation par le serveur. Une seule lecture à la fois, arrêt au démontage. */
export function useCheckoutSettle(client: FurrixClient, id: string | null, onSitting?: (s: MySitting) => void) {
  const [phase, setPhase] = useState<SettlePhase>('idle'), [sitting, setSitting] = useState<MySitting | null>(null);
  const run = useRef(0), timer = useRef<ReturnType<typeof setTimeout> | null>(null), notify = useRef(onSitting);
  notify.current = onSitting;
  const stop = () => { run.current++; if (timer.current) clearTimeout(timer.current); timer.current = null; };
  const start = useCallback(() => {
    if (!id) return;
    stop(); const mine = run.current; let step = 0, failures = 0;
    setPhase('checking');
    const tick = async () => {
      if (mine !== run.current) return;
      try {
        const current = (await listMySittings(client, id)).find((s) => s.id === id) ?? null;
        if (mine !== run.current) return;
        failures = 0;
        if (current) { setSitting(current); notify.current?.(current); }
        if (current?.status === 'confirmed') { setPhase('confirmed'); clearCheckoutStart(id); return; }
        if (!current || closedStates.includes(current.status)) { setPhase('closed'); clearCheckoutStart(id); return; }
      } catch {
        if (mine !== run.current) return;
        if (++failures >= 2) { setPhase('offline'); return; }
      }
      if (step >= SETTLE_DELAYS.length) { setPhase('slow'); return; }
      timer.current = setTimeout(() => { void tick(); }, SETTLE_DELAYS[step++]);
    };
    void tick();
  }, [client, id]);
  useEffect(() => {
    setPhase('idle');
    setSitting(null);
    return stop;
  }, [client, id]);
  useEffect(() => {
    if (!id) return;
    const resume = () => { if (!document.hidden && readCheckoutStart() === id) start(); };
    document.addEventListener('visibilitychange', resume);
    return () => document.removeEventListener('visibilitychange', resume);
  }, [id, start]);
  return { phase, sitting, start };
}

/** Bandeau de « Mes gardes » au retour de Stripe sur le web. */
export function PaymentReturnNotice({ client, kind, onSettled }: { client: FurrixClient; kind: ReturnKind; onSettled?: () => void }) {
  const [id] = useState(readCheckoutStart);
  const { phase, sitting, start } = useCheckoutSettle(client, kind === 'retour' ? id : null);
  const settled = useRef(onSettled); settled.current = onSettled;
  useEffect(() => { if (phase === 'confirmed' || phase === 'closed') settled.current?.(); }, [phase]);
  useEffect(() => { if (kind === 'retour' && id) start(); }, [kind, id, start]);
  const pet = sitting?.pet_name ? ` de ${sitting.pet_name}` : '';
  const follow = id ? <Button as="a" href={gardeHref({ vue: 'suivi', demande: id })} variant="out" size="sm">Voir la demande</Button> : undefined;
  if (kind === 'interrompu') return <Alert tone="info" title="Paiement non terminé" actions={id ? <Button as="a" href={gardeHref({ vue: 'paiement', demande: id })} variant="out" size="sm">Revenir au paiement</Button> : undefined}>
    Tu as quitté la page Stripe avant la fin : la garde n’est pas confirmée. Tu peux reprendre le paiement depuis la demande tant que son délai n’est pas dépassé ; c’est la même page Stripe qui s’ouvrira.</Alert>;
  if (!id) return <Alert tone="info" title="Retour de Stripe">Le statut de chaque garde ci-dessous vient de la confirmation envoyée par Stripe. Si une garde affiche encore « paiement à faire » juste après ton paiement, patiente quelques instants puis actualise : ne paie pas une deuxième fois.</Alert>;
  if (phase === 'confirmed') return <Alert tone="ok" title="Paiement confirmé" actions={follow}>Stripe a confirmé ton paiement : la garde{pet} est réservée.</Alert>;
  if (phase === 'closed') return <Alert tone="info" title="Cette demande n’attend plus de paiement" actions={follow}>Consulte son suivi pour connaître sa situation. Ne relance pas de paiement.</Alert>;
  if (phase === 'slow' || phase === 'offline') return <Alert tone="info" title="Vérification du paiement en cours" actions={<Button variant="out" size="sm" icon="retry" onClick={start}>Actualiser</Button>}>
    {phase === 'offline' ? 'La connexion semble interrompue, nous n’avons pas pu relire ta garde. ' : 'La confirmation de Stripe prend plus de temps que d’habitude. '}
    Ce n’est pas un échec : si tu as terminé le paiement chez Stripe, il sera pris en compte dès réception de sa confirmation. Ne paie pas une deuxième fois ; actualise dans quelques minutes.</Alert>;
  return <Alert tone="info" title="Paiement en cours de vérification">Stripe nous transmet la confirmation, cela prend en général quelques secondes. Ne relance pas le paiement.</Alert>;
}
