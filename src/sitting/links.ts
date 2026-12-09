/** Adresses de l'espace garde : `#/garde?…`. Module léger, partagé sans charger la page (Messages, accueil). */
export type GardeView = 'recherche' | 'fiche' | 'demander' | 'suivi' | 'paiement' | 'annuler' | 'probleme' | 'conversation' | 'mes-gardes' | 'profil' | 'planning';
export type PlanningPeriod = 'jour' | 'semaine';
/**
 * `depuis: 'messages'` : la conversation a été ouverte depuis Messages, le retour y ramène.
 * `depuis: 'planning'` : le suivi a été ouvert depuis le planning ; `periode` et `date` (AAAA-MM-JJ) y ramènent.
 */
export type GardeParams = { vue?: GardeView; gardien?: string; demande?: string; proprio?: string; depuis?: 'messages' | 'planning'; periode?: PlanningPeriod; date?: string };
export function gardeHref(p: GardeParams = {}) {
  const q = new URLSearchParams();
  if (p.vue && p.vue !== 'recherche') q.set('vue', p.vue);
  if (p.gardien) q.set('gardien', p.gardien);
  if (p.demande) q.set('demande', p.demande);
  if (p.proprio) q.set('proprio', p.proprio);
  if (p.depuis) q.set('depuis', p.depuis);
  if (p.periode === 'semaine') q.set('periode', p.periode);
  if (p.date) q.set('date', p.date);
  const s = q.toString();
  return `#/garde${s ? `?${s}` : ''}`;
}
/** Conversation entre un propriétaire et un gardien, vue par l'un ou l'autre. */
export const chatHref = (owner: string, sitter: string, fromMessages = false) =>
  gardeHref({ vue: 'conversation', proprio: owner, gardien: sitter, ...(fromMessages ? { depuis: 'messages' as const } : {}) });
export const views: readonly GardeView[] = ['recherche', 'fiche', 'demander', 'suivi', 'paiement', 'annuler', 'probleme', 'conversation', 'mes-gardes', 'profil', 'planning'];
