import type { FurrixClient } from '../services/supabaseClient';
export type CheckoutProblem = 'busy'|'forbidden'|'unauthorized'|'onboarding_required'|'request_unavailable'|'reconciliation_required'|'unavailable'|'network'|'invalid_link'|'browser';
export class SittingCheckoutError extends Error {
 constructor(public readonly problem:CheckoutProblem){super(problem);this.name='SittingCheckoutError';}
}
const known:readonly string[]=['busy','forbidden','unauthorized','onboarding_required','request_unavailable','reconciliation_required','unavailable'];
/** Interrupteur d'affichage uniquement : l'autorisation et le mode test restent contrôlés par le serveur. */
export const checkoutTestUiEnabled=(flag:string|undefined,project:string|undefined)=>flag==='true'&&project==='https://jemikzqgbpaivlujnfgl.supabase.co';
/** Le lien reste une valeur transitoire, jamais un champ du suivi ou une donnée stockée. */
export async function prepareSittingCheckout(client:FurrixClient,id:string):Promise<string>{
 let reply:{data:unknown;error:unknown};
 try{reply=await client.functions.invoke('sitting-checkout',{body:{request_id:id}});}catch{throw new SittingCheckoutError('network');}
 if(reply.error){
  const error=reply.error as {name?:string;context?:Response};
  if(error.name==='FunctionsFetchError')throw new SittingCheckoutError('network');
  if(error.name==='FunctionsHttpError'){
   let status:unknown;try{status=(await error.context?.json())?.status;}catch{/* Réponse de passerelle sans JSON. */}
   if(typeof status==='string'&&known.includes(status))throw new SittingCheckoutError(status as CheckoutProblem);
   if(error.context?.status===401)throw new SittingCheckoutError('unauthorized');
   if(error.context?.status===403)throw new SittingCheckoutError('forbidden');
  }
  throw new SittingCheckoutError('unavailable');
 }
 const data=reply.data as {status?:unknown;url?:unknown}|null;
 if(data?.status!=='checkout_ready'||typeof data.url!=='string')throw new SittingCheckoutError('unavailable');
 let url:URL;try{url=new URL(data.url);}catch{throw new SittingCheckoutError('invalid_link');}
 if(url.protocol!=='https:'||url.hostname!=='checkout.stripe.com'||url.username||url.password||url.port)throw new SittingCheckoutError('invalid_link');
 return url.href;
}
export const checkoutProblems:Record<CheckoutProblem,{title:string;detail:string;retry:boolean}>={
 busy:{title:'Préparation déjà en cours',detail:'Patiente un instant puis actualise le suivi avant de réessayer.',retry:true},
 forbidden:{title:'Paiement non autorisé',detail:'Cette demande ne peut pas être payée avec ce compte. Actualise son suivi.',retry:false},
 unauthorized:{title:'Connexion à renouveler',detail:'Reconnecte-toi puis reviens sur ta demande.',retry:false},
 onboarding_required:{title:'Inscription du gardien à compléter',detail:'Le gardien doit terminer son inscription Stripe avant le paiement. Actualise le suivi plus tard.',retry:true},
 request_unavailable:{title:'Demande à vérifier',detail:'La demande a changé ou son délai de paiement est dépassé. Actualise le suivi.',retry:false},
 reconciliation_required:{title:'Vérification du paiement nécessaire',detail:'Ne recommence pas le paiement. Actualise le suivi ; une intervention de l’équipe Furrix peut être nécessaire.',retry:false},
 unavailable:{title:'Paiement de test indisponible',detail:'Le service ne répond pas ou la recette n’est pas ouverte. La préparation peut avoir commencé : actualise le suivi avant de réessayer.',retry:true},
 network:{title:'Connexion interrompue',detail:'La réponse n’a pas été reçue. Actualise le suivi avant de réessayer ; le serveur conservera la même tentative.',retry:true},
 invalid_link:{title:'Page Stripe non ouverte',detail:'Le lien reçu n’a pas pu être validé. Actualise le suivi et contacte l’équipe Furrix si cela persiste.',retry:false},
 browser:{title:'La page Stripe n’a pas pu s’ouvrir',detail:'Actualise le suivi puis réessaie. Le serveur conservera la même tentative de paiement.',retry:true},
};
