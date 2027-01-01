# Annulation payée : simulation privée (1er janvier 2027)

## Réconciliation du cadrage

Le document projet **Furrix — Décisions produit, prix et conformité**, daté du
25 décembre 2026, prévoit côté client : 100 % à plus de 7 jours, 50 % entre
7 jours et 48 h, 0 % en dessous de 48 h ; 100 % en cas d'annulation par le
prestataire ou de force majeure / animal malade avec justificatif. Entre 7 jours
et 48 h, le document prévoit une commission pleine. Le document technique
plus ancien `Paiements_Annulation_Remboursement.md` (15 décembre) est donc
à réconcilier, pas à utiliser comme preuve d'absence de barème.

Les règles comportent des choix encore à examiner dans le modèle actuel :
- durée exacte : hypothèse de simulation en heures écoulées (168 h, 48 h),
  bornes 7 jours et 48 h incluses dans le palier médian ;
- annulation pendant/après garde et validation du justificatif ;
- commission sur remboursement intégral, arrondi d'une fraction de centime,
  responsabilité et montant des frais Stripe ;
- délai de 48 h après prestation avant versement / gel en cas de litige,
  différent du montage direct charges actuel. Vérifier les capacités réelles
  Stripe Connect et le circuit contractuel avant toute ouverture.

## Code et garde-fous

La RPC `simulate_sitting_paid_cancellation` est réservée à service_role. Elle
n'est raccordée à aucun endpoint et n'est pas un devis contractuel, une
demande d'annulation, une approbation ni une preuve de remboursement.
Elle exige une tentative payée cohérente, un participant, une politique
versionnée fournie par le futur serveur et un identifiant de rejeu. Aucun
paramètre commercial par défaut ; absence de règle = refus. Les paliers sont
`over_7_days`, `7_days_to_48h`, `under_48h`, `during`, `after`. Chaque
règle explicite l'entier `refund_basis_points` et le booléen
`refund_application_fee`. Les valeurs des tests sont fictives, ne constituent
pas une politique activée. Le montant théorique calculé sur le paiement
initial est figé, arrondi au centime le plus proche (demi-centime vers le haut).
Une référence ne peut être réutilisée par un autre participant ou sur une
autre tentative. Les règles exceptions et l'autorisation opérateur sont
volontairement hors de cette simulation standard.

Une future validation devra relire Stripe, vérifier le solde remboursable,
les litiges (y compris les remboursements externes), l'habilitation,
la version de politique et sa validité dans le temps. Aucune réservation,
tentative ni donnée Stripe n'est modifiée. Aucune migration distante ni
activation sur un environnement réel.
