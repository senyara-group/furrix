# Rapprochement post-paiement Stripe Connect — sandbox uniquement

Le code prépare une destination Connect séparée, désactivée dans la
configuration et derrière un commutateur serveur propre. Le même projet
Supabase DEV et le même compte plateforme sandbox que Checkout sont imposés ;
clé `sk_test_` et secret de signature dédié obligatoires. Aucun appel POST
Stripe, aucune réponse à un litige ni aucun remboursement n'est implémenté.
La recette locale utilise des doubles de Stripe et PGlite, pas la sandbox hébergée.

## Familles d'événements

- `refund.created`, `refund.updated`, `refund.failed` ;
- `charge.dispute.created`, `charge.dispute.updated`, `charge.dispute.closed`,
  `charge.dispute.funds_withdrawn`, `charge.dispute.funds_reinstated`.

Signature du corps brut avant relecture. GET de l'objet sur le compte Connect
avec charge et PaymentIntent développés, validation du paiement carte en EUR,
de la charge et du compte, test uniquement. La base associe le PI déjà enregistré
(et le compte) : une simple métadonnée Stripe n'autorise jamais un rattachement.
Si le PI d'une tentative Furrix n'est pas encore lié, réponse réessayable.
L'événement est dédupliqué ; chaque autre livraison crée une observation
historique de l'état relu, pas un état métier ou une confirmation de fonds.

L'interface opérateur présente au plus 50 observations récentes, globalement
ou pour un dossier, et signale une liste partielle. Elle n'expose aucun
identifiant de compte, charge, PI, événement ou objet Stripe, ni texte libre
ou preuve du client. L'habilitation et la session sont vérifiées par la RPC à
chaque lecture. Les montants ne doivent ni être sommés (plusieurs événements
concernent le même objet) ni utilisés comme solde remboursable. Le statut
relatif à une observation n'est pas l'état actuel chez Stripe.

## Avant toute activation DEV

1. Vérifier la stratégie de paiement direct versus le gel des versements
   prévu au cadrage produit du 25 décembre (48 h après fin de prestation).
2. Appliquer et tester la migration sur une base DEV dédiée ; préparer une
   destination d'événements Connect test et son secret distinct.
3. Vérifier les objets et versions réellement renvoyés dans Stripe sandbox,
   ainsi que les événements désordonnés, les litiges et le rejeu réel.
4. Mettre en place une réconciliation du solde remboursable, de la commission,
   des frais et de l'état du litige avant d'autoriser une action.
5. Conserver les protections actuelles sur l'annulation après paiement.
   Pas de déploiement, inscription des événements ni mutation à distance ici.

Références Stripe consultées :
- https://docs.stripe.com/connect/direct-charges
- https://docs.stripe.com/api/refunds/create
- https://docs.stripe.com/api/refunds/object
- https://docs.stripe.com/api/disputes/object
- https://docs.stripe.com/refunds
- https://docs.stripe.com/api/events/types
- https://docs.stripe.com/webhooks
