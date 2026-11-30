import type { FurrixClient } from '../services/supabaseClient';
export type CancellationProblem = 'review' | 'busy' | 'retry_required' | 'request_unavailable' | 'forbidden' | 'unauthorized' | 'network' | 'unavailable' | 'unconfirmed';
export class SittingCancellationError extends Error {
  constructor(public readonly problem: CancellationProblem) { super(problem); this.name='SittingCancellationError'; }
}
const serverProblems = ['review','busy','retry_required','request_unavailable','forbidden','unauthorized','unavailable'] as const;
/** Le client ne transmet jamais de preuve Stripe, de montant, d'auteur ou de jeton de bail. */
export async function coordinateSittingCancellation(client: FurrixClient, requestId: string, action: 'withdraw'|'decline'): Promise<void> {
  let reply: { data: unknown; error: unknown };
  try { reply=await client.functions.invoke('sitting-checkout-cancellation',{body:{request_id:requestId,action}}); }
  catch { throw new SittingCancellationError('network'); }
  if(reply.error){
    const error=reply.error as {name?:string;context?:Response};
    if(error.name==='FunctionsFetchError')throw new SittingCancellationError('network');
    if(error.name==='FunctionsHttpError'){
      let status: unknown;
      try { status=(await error.context?.json())?.status; } catch { /* Réponse de passerelle non JSON. */ }
      if(typeof status==='string'&&(serverProblems as readonly string[]).includes(status))throw new SittingCancellationError(status as CancellationProblem);
      if(error.context?.status===401)throw new SittingCancellationError('unauthorized');
      if(error.context?.status===403)throw new SittingCancellationError('forbidden');
    }
    throw new SittingCancellationError('unavailable');
  }
  if((reply.data as {status?:unknown}|null)?.status!=='done')throw new SittingCancellationError('unavailable');
}
export const cancellationMessages: Record<CancellationProblem,{title:string;detail:string}>={
  review:{title:'Vérification nécessaire',detail:'La situation du paiement doit être vérifiée avant de clore cette demande. Le retrait ou le refus n’est pas confirmé. Actualise le suivi ; une intervention de l’équipe peut être nécessaire.'},
  busy:{title:'Traitement déjà en cours',detail:'Le retrait ou le refus n’est pas encore confirmé. Attends un instant, puis actualise le suivi.'},
  retry_required:{title:'Le suivi a changé',detail:'Le retrait ou le refus n’est pas confirmé. Actualise le suivi avant de réessayer.'},
  request_unavailable:{title:'La demande a changé',detail:'Le retrait ou le refus n’a pas pu être confirmé. Actualise pour connaître sa situation actuelle.'},
  forbidden:{title:'Action non autorisée',detail:'Tu ne peux pas effectuer cette action sur cette demande. Actualise le suivi.'},
  unauthorized:{title:'Connexion à renouveler',detail:'Reconnecte-toi, puis actualise le suivi. Le retrait ou le refus n’est pas confirmé.'},
  network:{title:'Connexion interrompue',detail:'La réponse n’a pas été reçue. Le traitement peut avoir commencé : actualise le suivi avant de réessayer.'},
  unavailable:{title:'Service temporairement indisponible',detail:'Le retrait ou le refus n’est pas confirmé. Actualise le suivi ou réessaie plus tard.'},
  unconfirmed:{title:'Résultat à vérifier',detail:'Le suivi n’a pas pu confirmer la fermeture de la demande. Actualise avant toute nouvelle action.'},
};
