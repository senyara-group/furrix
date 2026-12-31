# Annulation après paiement et remboursements — préparation (15 décembre 2026)

**Rien n'est ouvert.** Aucun remboursement n'est lancé, aucune règle n'est fixée dans le code. Ce document prépare le parcours et liste les décisions à prendre.

## Où on en est

- **Avant paiement**, c'est fait et testé en sandbox : le retrait du propriétaire ou le refus du gardien ferme la page Stripe, puis la demande.
- **Après paiement**, une garde confirmée et payée ne peut plus être modifiée. Le serveur refuse volontairement toute annulation d'une garde ayant une tentative de paiement, en attendant ce lot.
- Avant ce lot, l'écran « Annuler la réservation » proposait quand même « Confirmer l'annulation ». Le serveur refusait, et la personne voyait « Réessaie » en boucle.
- **Changé dans ce lot :** pour une garde payée, l'écran explique que l'annulation n'est pas encore ouverte. Il montre le parcours prévu et le montant payé, avec « remboursable : selon conditions, non fixées », « commission : à décider » et « frais Stripe : à décider ». Il propose « Garder la réservation » ou « Contacter l'équipe Furrix ». Le bouton « Demander l'annulation (bientôt) » est désactivé. Les gardes confirmées sans paiement Stripe gardent l'ancien écran.

## Parcours proposé (à valider)

1. **Demande** : le propriétaire ou le gardien demande l'annulation depuis la garde, avec une raison facultative.
2. **Montant affiché, chiffré**, avant toute confirmation : montant remboursé, part de commission, frais. Il est calculé **côté serveur** à partir des règles décidées et de la date.
3. **Confirmation** par la personne.
4. **Validation**, selon la décision prise : automatique dans les cas simples, ou par l'équipe dans l'espace de suivi des paiements.
5. **Remboursement** demandé à Stripe par le serveur, sur le compte du gardien (paiement direct), avec une clé de rejeu propre à l'annulation.
6. **Confirmation de Stripe** par un événement signé, puis la garde passe « annulée ». Comme pour le paiement, le retour d'écran ne prouve rien.
7. **Suivi** : l'état du remboursement est visible des deux côtés ; les cas incertains vont dans l'espace de suivi des paiements.

## Ce qu'il faudra construire côté serveur

- Un registre privé des annulations payées : auteur, motif, montant calculé figé, état, clé de rejeu, sous les mêmes verrous que paiement et retrait.
- Le calcul du montant remboursable, en centimes, à partir de règles configurées sans valeur par défaut, comme la commission aujourd'hui.
- La création du remboursement Stripe sur le compte connecté, avec relecture avant de conclure. À vérifier dans la documentation Stripe au moment du lot : le remboursement d'une charge directe, l'option qui rembourse ou non la commission plateforme (`refund_application_fee`), et le remboursement partiel.
- La réception d'événements supplémentaires sur la destination signée : remboursement (`charge.refunded`, `refund.updated`) et litiges (`charge.dispute.*`).
- La levée **ciblée** du garde-fou actuel, seulement pour cette transition, puis les tests SQL, de concurrence et du parcours, comme pour le paiement.
- L'espace de suivi des paiements : de nouveaux motifs (remboursement en échec, litige ouvert) et l'action de validation si l'équipe valide.

## Décisions à prendre (aucune n'est tranchée)

| Question | Options à discuter |
|---|---|
| Qui peut demander l'annulation ? | Propriétaire seul / gardien aussi / l'équipe Furrix aussi |
| Qui valide ? | Automatique selon les règles / l'autre partie doit accepter / l'équipe valide toujours / l'équipe seulement en cas de litige |
| Remboursement total ou partiel ? | Total / barème selon le délai avant le début (paliers à fixer) / au cas par cas |
| Le gardien annule | Remboursement total du propriétaire ? Pénalité ou suspension du gardien ? |
| Garde déjà commencée | Plus d'annulation possible / remboursement des jours restants / litige uniquement |
| Commission Furrix | Remboursée en totalité / au prorata / conservée |
| Frais Stripe | Supportés par le gardien (configuration actuelle des comptes de test) / par Furrix / refacturés |
| Délais | Délai de remboursement annoncé ; délai pour contester |
| Litiges et rétrofacturations | Qui traite, quelles preuves conserver, effet sur la garde |
| Textes | Conditions d'annulation visibles avant le paiement, CGU, messages de confirmation |

## Pour la suite

L'écran préparé ne contient aucune valeur commerciale. Une fois les décisions prises, il faudra :
- remplacer « à décider » par le montant calculé par le serveur ;
- activer le bouton seulement quand le serveur et la réception des événements de remboursement seront en place et testés en sandbox.

## Préparation des signalements financiers (31 décembre 2026)

La file « Signalements de paiement » est distincte de la liste des anomalies techniques
Stripe. Elle est réservée aux opérateurs de paiement déjà autorisés (session valide et
habilitation active à chaque lecture). Elle présente uniquement la référence du
signalement, son état, sa date et les états de la garde et de la tentative éventuelle.
Aucun texte libre, nom, identifiant Stripe ni historique de paiement privé n'est exposé.
Même sans tentative de paiement, le signalement reste visible dans la file.

La lecture ne déclenche aucune action, ne bloque aucun versement et ne décide pas
d'un remboursement. Le lien éventuel mène au dossier technique existant, non à
une validation du litige. Les signalements clos sortent de la file sans impliquer
une quelconque décision financière. La migration doit être testée et validée
en DEV avant d'être activée ; jusqu'alors l'interface indique une indisponibilité.
Les décisions commerciales et les modalités de traitement ci-dessus restent ouvertes.
