import type { FurrixClient } from '../services/supabaseClient';

/** Espace réservé aux opérateurs inscrits en base : toutes les lectures sont refusées aux autres comptes. */
export type ReviewReason = 'review_required' | 'cancellation_interrupted' | 'creation_unknown' | 'checkout_deadline_passed' | 'terminal_payment_unresolved';
export type PaymentReview = {
  attempt_id: string; sitting_id: string; reason: ReviewReason; payment_state: string;
  cancellation_action: 'withdraw' | 'decline' | null; cancellation_state: string | null;
  sitting_status: string; service: string; starts_at: string; amount_cents: number;
  prepared_at: number; expires_at: number; has_session: boolean;
  checkout_busy: boolean; cancellation_busy: boolean; resolution_busy: boolean; last_event_at: string | null;
};
/** Un signalement de paiement n'est pas une décision financière. */
export type PaymentReportItem = {
  report_id: number; attempt_id: string | null; report_status: 'open' | 'reviewing';
  payment_state: string | null; sitting_status: string; created_at: string; amount_cents: number | null;
};
export type PaymentDossier = {
  attempt_id: string; sitting_id: string; reason: ReviewReason | null; payment_state: string;
  amount_cents: number; application_fee_cents: number; commission_basis_points: number; units: number; unit_price_cents: number;
  prepared_at: number; expires_at: number; paid_at: string | null; has_session: boolean; has_payment_intent: boolean; checkout_busy: boolean;
  sitting: { status: string; service: string; starts_at: string; ends_at: string; paid_at: string | null };
  cancellation: { action: 'withdraw' | 'decline'; result: string; by: 'owner' | 'sitter' | 'other'; created_at: string; busy: boolean } | null;
  events: { type: string; result: string; received_at: string }[];
  resolutions: { state: 'pending' | 'done' | 'held'; outcome: string | null; created_at: string; finished_at: string | null; busy: boolean }[];
  closure: { reason: string; action: string; reviewed_at: string } | null;
};
export const PAGE = 50;

export async function isPaymentOperator(client: FurrixClient): Promise<boolean> {
  const { data, error } = await client.rpc('is_sitting_payment_operator');
  // Fonction absente (base non migrée) ou refus : l'entrée reste cachée.
  return !error && data === true;
}

export async function listPaymentReviews(client: FurrixClient, after?: Pick<PaymentReview, 'prepared_at' | 'attempt_id'>): Promise<PaymentReview[]> {
  const { data, error } = await client.rpc('operator_sitting_payment_reviews', {
    p_limit: PAGE,
    ...(after ? { p_after_prepared_at: after.prepared_at, p_after_id: after.attempt_id } : {}),
  });
  if (error) throw new OperatorError(error.code === '42501' ? 'forbidden' : 'unavailable');
  return (data ?? []) as unknown as PaymentReview[];
}

export async function listPaymentReports(client: FurrixClient, after?: number): Promise<PaymentReportItem[]> {
  const { data, error } = await client.rpc('operator_sitting_payment_report_inbox', {
    p_limit: PAGE, ...(after !== undefined ? { p_after_id: after } : {}),
  });
  if (error || !Array.isArray(data)) throw new OperatorError(error?.code === '42501' ? 'forbidden' : 'unavailable');
  return data as unknown as PaymentReportItem[];
}

export async function readPaymentDossier(client: FurrixClient, attempt: string): Promise<PaymentDossier> {
  const { data, error } = await client.rpc('operator_sitting_payment_dossier', { p_attempt: attempt });
  if (error) throw new OperatorError(error.code === '42501' ? 'forbidden' : error.code === '22023' ? 'missing' : 'unavailable');
  return data as unknown as PaymentDossier;
}

export class OperatorError extends Error {
  constructor(public readonly problem: 'forbidden' | 'missing' | 'unavailable') { super(problem); this.name = 'OperatorError'; }
}

/** Réponses de la route serveur existante `sitting-payment-resolution`. */
export type ResolutionAnswer = 'done' | 'held' | 'retry_required' | 'busy' | 'request_unavailable' | 'forbidden' | 'unauthorized' | 'invalid' | 'unavailable' | 'network';
const answers: readonly string[] = ['done', 'held', 'retry_required', 'busy', 'request_unavailable', 'forbidden', 'unauthorized', 'invalid', 'unavailable'];
/** Réponses définitives : la référence d'intervention peut être oubliée. Les autres se reprennent avec la même référence. */
export const finalAnswer = (a: ResolutionAnswer) => a === 'done' || a === 'held' || a === 'request_unavailable' || a === 'forbidden' || a === 'invalid';

export async function runResolution(client: FurrixClient, attempt: string, request: string): Promise<ResolutionAnswer> {
  let reply: { data: unknown; error: unknown };
  try { reply = await client.functions.invoke('sitting-payment-resolution', { body: { attempt_id: attempt, request_id: request } }); }
  catch { return 'network'; }
  if (reply.error) {
    const error = reply.error as { name?: string; context?: Response };
    if (error.name === 'FunctionsFetchError') return 'network';
    let status: unknown;
    try { status = (await error.context?.json())?.status; } catch { /* Passerelle sans JSON. */ }
    if (typeof status === 'string' && answers.includes(status)) return status as ResolutionAnswer;
    if (error.context?.status === 401) return 'unauthorized';
    if (error.context?.status === 403) return 'forbidden';
    return 'unavailable';
  }
  const status = (reply.data as { status?: unknown } | null)?.status;
  return typeof status === 'string' && answers.includes(status) ? status as ResolutionAnswer : 'unavailable';
}

/**
 * Référence d'intervention gardée sur l'appareil jusqu'à une réponse définitive :
 * après une coupure ou une fermeture, la reprise réutilise la même référence et le serveur ne refait rien deux fois.
 * Seuls deux identifiants techniques sont stockés, aucune donnée personnelle.
 */
const key = (attempt: string) => `furrix:payment-resolution:${attempt}`;
export const pendingResolution = (attempt: string): string | null => {
  try { const v = localStorage.getItem(key(attempt)); return v && /^[0-9a-f-]{36}$/i.test(v) ? v : null; } catch { return null; }
};
export const rememberResolution = (attempt: string, request: string) => { try { localStorage.setItem(key(attempt), request); } catch { /* Stockage indisponible : reprise impossible, rien d'autre. */ } };
export const forgetResolution = (attempt: string) => { try { localStorage.removeItem(key(attempt)); } catch { /* idem */ } };

export const reasonText: Record<ReviewReason, { title: string; detail: string }> = {
  review_required: { title: 'Paiement à vérifier', detail: 'Une incohérence a été relevée : paiement reçu après une annulation, délai dépassé, conditions de la garde changées ou preuve Stripe incomplète. Rien n’est confirmé ni remboursé automatiquement.' },
  cancellation_interrupted: { title: 'Retrait ou refus interrompu', detail: 'Le propriétaire ou le gardien a demandé à arrêter, mais le traitement s’est coupé avant la fin. La page de paiement Stripe est peut-être encore ouverte.' },
  creation_unknown: { title: 'Création du paiement incertaine', detail: 'Furrix a préparé le paiement mais n’a jamais reçu de page Stripe. On ne sait pas si Stripe l’a créée : une revue humaine de l’historique Stripe est nécessaire (procédure « Clôture exceptionnelle d’une création Checkout refusée »).' },
  checkout_deadline_passed: { title: 'Délai de paiement dépassé', detail: 'La page Stripe a dépassé son délai sans qu’une confirmation de paiement soit reçue.' },
  terminal_payment_unresolved: { title: 'Paiement terminé sans suite', detail: 'Le paiement a expiré ou échoué chez Stripe, mais la demande de garde est toujours « acceptée ».' },
};

export const answerText: Record<ResolutionAnswer, { tone: 'ok' | 'info' | 'warn' | 'err'; title: string; detail: string }> = {
  done: { tone: 'ok', title: 'Dossier clos', detail: 'Stripe confirme qu’aucun paiement n’a été encaissé. La page de paiement est fermée et la demande est close comme demandé.' },
  held: { tone: 'info', title: 'Vérification enregistrée', detail: 'L’état lu chez Stripe est consigné dans l’historique. Le dossier n’est pas clos : il reste à analyser si un paiement, un paiement en cours ou une incohérence a été trouvé.' },
  retry_required: { tone: 'warn', title: 'Intervention à reprendre', detail: 'Un autre traitement a pris la main entre-temps. Actualise le dossier puis reprends l’intervention.' },
  busy: { tone: 'warn', title: 'Traitement déjà en cours', detail: 'Un paiement, une annulation ou une autre intervention est en cours sur ce dossier. Patiente deux minutes puis reprends.' },
  request_unavailable: { tone: 'info', title: 'Plus rien à traiter ici', detail: 'Le dossier a changé : garde payée, close ou déjà expirée. Actualise le dossier.' },
  forbidden: { tone: 'err', title: 'Accès refusé', detail: 'Ce compte n’est plus autorisé à intervenir sur les paiements, ou sa session a changé.' },
  unauthorized: { tone: 'err', title: 'Connexion à renouveler', detail: 'Reconnecte-toi puis reprends l’intervention : elle ne sera pas faite deux fois.' },
  invalid: { tone: 'err', title: 'Demande refusée', detail: 'Le serveur n’a pas accepté cette intervention. Actualise le dossier.' },
  unavailable: { tone: 'warn', title: 'Service indisponible', detail: 'Le service de traitement ne répond pas ou n’est pas ouvert. L’intervention a peut-être commencé : reprends-la, elle ne sera pas faite deux fois.' },
  network: { tone: 'warn', title: 'Connexion interrompue', detail: 'La réponse n’a pas été reçue. Reprends l’intervention : la même référence est réutilisée et rien ne sera fait deux fois.' },
};

const paymentStates: Record<string, string> = { prepared: 'Préparé', paid: 'Payé', expired: 'Expiré', failed: 'Échoué', review: 'À vérifier' };
const sittingStates: Record<string, string> = { pending: 'En attente', accepted: 'Acceptée, non payée', confirmed: 'Confirmée', withdrawn: 'Retirée', declined: 'Refusée', expired: 'Expirée', cancelled: 'Annulée' };
export const paymentLabel = (s: string) => paymentStates[s] ?? s;
export const sittingLabel = (s: string) => sittingStates[s] ?? s;
export const eventLabel = (type: string, result: string) => {
  const what: Record<string, string> = { 'checkout.session.completed': 'Paiement terminé chez Stripe', 'checkout.session.async_payment_succeeded': 'Paiement différé réussi', 'checkout.session.expired': 'Page de paiement expirée', 'checkout.session.async_payment_failed': 'Paiement différé échoué' };
  const outcome: Record<string, string> = { paid: 'garde confirmée', expired: 'sans paiement', failed: 'échec', pending: 'en attente', review: 'mis à vérifier', duplicate: 'déjà reçu' };
  return `${what[type] ?? type} · ${outcome[result] ?? result}`;
};
export const outcomeLabel = (o: string | null) => ({ open: 'page de paiement encore ouverte', expired: 'expirée sans paiement', payment_detected: 'paiement détecté', in_progress: 'paiement en cours', reconciliation_required: 'preuves insuffisantes', interrupted: 'interrompue' } as Record<string, string>)[o ?? ''] ?? 'en cours';

/** Ce que l'action serveur fera vraiment pour ce dossier, ou pourquoi elle n'est pas proposée. */
export function plannedAction(d: PaymentDossier): { kind: 'close' | 'inspect'; label: string; detail: string } | { kind: 'none'; detail: string } {
  if (d.payment_state === 'paid') return { kind: 'none', detail: 'Le paiement est confirmé par Stripe. Une annulation après paiement ou un remboursement ne se traite pas ici.' };
  if (d.sitting.status !== 'accepted') return { kind: 'none', detail: 'La demande n’est plus « acceptée » : il n’y a plus de paiement à arrêter depuis cet espace.' };
  if (!d.has_session) return { kind: 'none', detail: 'Aucune page Stripe n’est connue pour ce paiement. Furrix ne cherche jamais une page au hasard : suis la procédure de revue manuelle de l’historique Stripe.' };
  if (d.cancellation && d.cancellation.result === 'expired') return { kind: 'none', detail: 'Le retrait ou le refus est déjà terminé.' };
  if (d.cancellation && (d.cancellation.result === 'pending' || d.cancellation.result === 'review')) {
    const who = d.cancellation.by === 'sitter' ? 'le refus demandé par le gardien' : 'le retrait demandé par le propriétaire';
    return { kind: 'close', label: 'Terminer ' + (d.cancellation.by === 'sitter' ? 'le refus' : 'le retrait'), detail: `Furrix relit la page de paiement chez Stripe. Si rien n’a été payé, il la ferme puis termine ${who}. Si un paiement est détecté, en cours ou incertain, rien n’est clos et le dossier reste à vérifier. Aucun remboursement n’est fait.` };
  }
  return { kind: 'inspect', label: 'Vérifier chez Stripe', detail: 'Furrix relit l’état de la page de paiement chez Stripe et l’ajoute à l’historique. La garde n’est pas modifiée et la page n’est pas fermée. Si une anomalie est trouvée, le dossier passe ou reste « à vérifier ».' };
}
