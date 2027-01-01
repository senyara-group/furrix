# Furrix — gel métier des versements et recette intégrée

## État du chantier (1er janvier 2027)

Consolidation en branche de revue à partir de main `b5a7d6d1` : PR #114 à #125,
sans merge. Une seule copie de l'adaptateur #123 ; les routes #124 et les
interfaces #125 sont reprises. Les contextes JSX de Garde et du suivi des
paiements ont été réconciliés, sans écarter les signalements ni l'historique.

Le document produit du 25 décembre stipule 48 heures après la prestation,
puis transfert si aucun signalement, gel si problème ; il prévoit des frais
Stripe supportés par Furrix et l'absence de transit des fonds prestataires sur
le compte Furrix. Ces exigences divergent du choix technique du 25 novembre
(direct charges, dashboard full, frais du compte connecté, pertes Stripe).
Le changement du modèle financier est une décision stratégique distincte.

## Règles à distinguer

- **Gel métier interne** : aucun versement autorisé par le code. Projection
  calculée côté serveur à partir du paiement, de la fenêtre fin planifiée +
  48 heures écoulées, des signalements de toutes catégories, des dossiers
  d'annulation et des observations Stripe. Un historique clôturé est encore
  un motif de rapprochement financier. La date de fin planifiée n'atteste
  jamais l'exécution effective du service. Un délai écoulé n'est pas une
  autorisation de versement.
- **Gel financier chez le PSP** : NON démontré. Sur un compte avec Dashboard
  complet, les contrôles de calendrier n'interdisent pas nécessairement les
  payouts manuels. Les fonds des direct charges sont déjà sur le compte du
  gardien. Un réglage de délai après paiement ne correspond pas au délai
  variable après fin de garde. Ne pas appeler `payouts`, `transfers`, ni modifier
  les paramètres de compte pour essayer de fermer cette faille.
- **Libération bancaire réelle** : pas d'API, de job, de bouton ni d'automatisme
  dans ce lot. Le futur flux doit garantir le contrôle des fonds, vérifier
  l'absence de contestation en temps réel et posséder une décision métier,
  un registre financier, les protections contre concurrence/rejeu, et une
  preuve PSP. Toute inconnu reste bloquant.

Le suivi opérateur est lazy, privé, paginé et visible seulement lorsque le
flag interface annulations est vrai et l'URL DEV correspond. Le serveur
renvoie toujours `provider_control: unverified` et `release_permitted: false`.
Aucune mutation sur la garde, Stripe, les signalements, les remboursements ou
les comptes. Le contrôle métier est un diagnostic, PAS un verrou transactionnel
pour une future commande Stripe : la future commande devra revalider sous verrou.

## Options à valider avec Headquarters et Stripe

1. Maintenir les direct charges : demander à Stripe la confirmation écrite
   d'un contrôle exclusif des retraits, du calendrier maximal applicable,
   de la compatibilité des frais et de la séparation des fonds. Une restriction
   du calendrier ne suffit pas. Le mode manual permet des payouts différés
   sous réserve de limites de détention par pays ; ce n'est pas un séquestre.
2. Paiements et transferts séparés : transfert sur instruction après délai,
   mais les paiements entrent dans le solde de plateforme et celle-ci supporte
   les frais, remboursements et chargebacks. Cette solution ne satisfait pas
   automatiquement la décision de séparation des fonds du 25 décembre.
   Ne pas la choisir sans validation PSP, juridique et commerciale ; la
   ségrégation des fonds est annoncée en préversion privée par Stripe.
3. Si aucun montage n'est compatible : discuter d'un prestataire marketplace
   alternatif avant ouverture des paiements réels.

Sources officielles consultées le 1er janvier 2027 :
- https://docs.stripe.com/connect/platform-controls-for-stripe-dashboard-accounts#control-payout-timing
- https://docs.stripe.com/connect/manage-payout-schedule
- https://docs.stripe.com/connect/manual-payouts
- https://docs.stripe.com/connect/separate-charges-and-transfers?platform=web&integration=checkout&ui=stripe-hosted
- https://docs.stripe.com/connect/accounts-v2/connected-account-configuration

## Recette automatisée locale

```sh
npm run typecheck
npm test
npm run build
npm run test:sql
```

Sous Node 26, le test `sitting-sandbox-end-to-end.test.mjs` emploie les
migrations PGlite, le câblage réel des routes RPC, les lecteurs Stripe et
l'adaptateur de remboursement. Les transports Auth, Stripe et la signature
de fixture sont simulés (HMAC de test) ; le SDK de signature Deno et le réseau
Stripe ne sont pas exécutés. Checkout : préparation/attachement SQL puis
confirmation signée fictive, devis et revue, POST simulé puis relecture du
Refund, événement post-paiement, litige, et gel métier. Une perte de réponse
après création doit finir en revue sans second POST. Aucune garde n'est
annulée lors de la recette ; aucun montant réel.

## Checklist sandbox Stripe hébergée (non exécutée)

- Identifier explicitement la sandbox Stripe, pas le compte en mode réel,
  et le projet Supabase véritablement isolé des données réelles ; la liaison
  DEV exacte actuelle est une condition nécessaire mais non preuve d'isolation.
- Appliquer les migrations dans l'ordre uniquement à l'environnement de
  recette approuvé ; créer des profils fictifs et comptes opérateur de test.
- Déployer les Edge Functions uniquement en DEV, vérifier les config Deno
  compilées, les clés test et le compte plateforme attendus ; rester fermé.
- Configurer les deux destinations Connect sandbox avec secrets distincts ;
  vérifier une livraison authentifiée (Checkout et post-paiement) avant
  d'armer l'exécution. Ne jamais copier d'identifiants ni secrets en Git.
- Exécuter un paiement de test, réservation confirmée exclusivement par le
  webhook, puis devis et revue fictifs pour chaque rôle. Test nominal,
  double clic, réponse perdue, mauvais compte/mode, signature invalide,
  livraison en désordre, remboursement pending/failed/succeeded, litige ouvert
  et clôturé. Vérifier les projections, journaux et statut Stripe au Dashboard.
- Le gel financier réel et le passage au modèle de frais/commission produit
  restent exclus tant que le PSP n'a pas confirmé la solution retenue.

Aucune modification distante, clé, dépense ou mise en production dans ce lot.

### Verrou supplémentaire avant remboursement de test

Le serveur exige les deux drapeaux de réception actifs (`FURRIX_STRIPE_PAYMENT_EVENTS_ENABLED` et `FURRIX_STRIPE_POST_PAYMENT_EVENTS_ENABLED`) et deux secrets de signature valides et distincts. Un secret manquant, invalide ou partagé laisse la simulation et la revue disponibles mais interdit le POST de remboursement. La recette locale vérifie le rejet des signatures croisées et l'absence de POST si le verrou est fermé. Ce contrôle de configuration ne prouve pas une livraison Stripe hébergée ; la checklist ci-dessus demeure obligatoire.
