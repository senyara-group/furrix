# Paiement des gardes — cas difficiles et tests qui les couvrent

Relevé du 15 décembre 2026. On reste en mode test Stripe. « PG » désigne les tests de concurrence sur un vrai PostgreSQL (`supabase/tests/concurrency.pg.test.mjs`), relancés ce jour sur la base locale jetable : **47 / 47**.

## Coupure de connexion

| Moment | Ce qui se passe | Couvert par |
|---|---|---|
| Pendant la préparation du paiement | Le serveur garde la même tentative ; un nouvel essai envoie la même demande et retrouve la même session Stripe | `checkout-server.test.ts` (« un résultat perdu conserve la même tentative »), `payment-edge-cases.test.tsx` |
| Après le paiement, au retour | « Vérification en cours », jamais « échec » | `paymentReturn.test.tsx` (« coupure de connexion ») |
| Pendant un retrait ou un refus | L'intention reste en base, le traitement est à reprendre, aucun succès supposé | `checkout-cancellation-server.test.ts`, `cancellations.test.tsx` |
| Pendant une intervention de l'équipe | Même référence renvoyée à la reprise, rien n'est fait deux fois | `operator.test.tsx`, `e2e/paiements-operateur.spec.ts` |

## Fermeture de l'application

| Moment | Ce qui se passe | Couvert par |
|---|---|---|
| Pendant la préparation | La réponse arrivée après la fermeture n'ouvre pas Stripe | `checkout-client.test.tsx` (« réponse arrivée après démontage ») |
| Pendant que Stripe est ouvert | À la réouverture de l'écran de paiement, la vérification reprend d'elle-même | `paymentReturn.test.tsx` (« application fermée puis rouverte ») |
| Pendant une intervention de l'équipe | « Reprendre l'intervention » est proposé avec la même référence | `operator.test.tsx`, `e2e/paiements-operateur.spec.ts` |

## Confirmation qui arrive en retard

| Cas | Ce qui se passe | Couvert par |
|---|---|---|
| Quelques secondes après le retour | « En cours » puis « confirmé », sans action | `paymentReturn.test.tsx`, `e2e/paiement-retour.spec.ts` |
| Plus d'une minute | « Ce n'est pas un échec… ne paie pas une deuxième fois », actualisation possible | `paymentReturn.test.tsx` |
| Avant que la session soit enregistrée par Furrix | Le récepteur répond 503 et Stripe réessaie | `payment-events.test.ts` (« échec record : réponse réessayable ») |
| Après un retrait ou une expiration | Pas de confirmation automatique : le dossier passe « à vérifier » | PG « un paiement arrivé pendant le retrait est mis en vérification », `sitting-payment-events.test.mjs` |
| Arrivées dans le désordre (ancien événement « non payé ») | Une garde payée ne régresse pas | `payment-events.test.ts`, PG « un événement ancien ou incohérent ne dégrade pas une confirmation concurrente » |

## Même confirmation reçue plusieurs fois

| Cas | Couvert par |
|---|---|
| Même événement livré deux fois en même temps : une seule confirmation | PG « deux livraisons du même événement confirment une seule fois » |
| Deux événements du même paiement (`completed` puis `async_payment_succeeded`) | PG « deux événements du même paiement ne refont pas la confirmation » |
| Côté écran : un seul passage à « confirmé », relectures arrêtées | `paymentReturn.test.tsx` |

## Deux actions lancées en même temps

| Cas | Couvert par |
|---|---|
| Double clic sur « Ouvrir Stripe » : une seule préparation | `checkout-client.test.tsx` |
| Deux onglets : le second voit « préparation déjà en cours » | `payment-edge-cases.test.tsx`, PG « deux préparations concurrentes ne créent qu'une tentative et un bail » |
| Payé dans un autre onglet puis réouverture : rapprochement, pas de nouvelle page | `payment-edge-cases.test.tsx`, `checkout-server.test.ts`, `checkout-adapter.test.ts` : une session enregistrée est relue via GET, jamais recréée ; même après un POST idempotent, le lien ne sort qu'après relecture de son état actuel |
| Paiement pendant un retrait, retrait pendant un paiement | PG (5 scénarios « retrait coordonné ») |
| Deux interventions de l'équipe | PG « résolution : deux réservations concurrentes ne prennent qu'un bail », « deux fins concurrentes ne ferment la demande qu'une fois » |
| Intervention en cours, vue dans l'espace de suivi | `sitting-payment-operator-console.test.mjs` (« intervention en cours ») |
| Double clic sur une intervention | `operator.test.tsx` |

## Pas encore testé

- Tous ces cas contre le **vrai** Stripe sandbox : il faut ouvrir une fenêtre de recette sur DEV, après accord.
- Les refus de carte et le 3D Secure.
- Le paiement sur un vrai téléphone (voir la partie Android et iPhone).
