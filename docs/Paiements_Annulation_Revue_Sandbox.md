# Revue privée des annulations payées — préparation sandbox

Dépend de la simulation `20270101000100` (PR #120). Aucun endpoint ou
bouton actif, aucune migration distante ni modification de réservation.

Le serveur futur vérifie chaque session Auth et utilise une politique
versionnée approuvée, jamais une valeur fournie par le client. À la soumission,
le devis de simulation doit dater de moins de 10 minutes, le palier doit
toujours correspondre et le participant doit être celui du devis. Un seul
dossier actif par tentative. Un rejet avant engagement permet une nouvelle
soumission explicite ; autrement aucune seconde commande automatique.

La décision est réservée à un opérateur déjà habilité, non participant à
la garde, avec session encore valide. La validation est exclusivement
`approved_for_sandbox` : pas de changement de garde. L'horodatage de
soumission fixe le palier ; le délai opérateur ne change pas le montant.
Si la garde débute pendant cette attente, il faut une revue manuelle.
Une simulation à 0 € ne crée aucune commande Stripe.

La prise de commande fige une référence durable de remboursement, une date
de première tentative, un bail de deux minutes et une clé de bail distincte.
Le serveur doit relire Stripe, puis revalider ce même bail et l'habilitation
avant le POST. Une reprise conserve la même référence et la première date ;
23 h maximum (marge technique sous la rétention minimale de 24 h des clés
d'idempotence Stripe API v1). Après cette fenêtre ou si la politique a changé,
la commande bascule en revue manuelle. Aucune nouvelle commande automatique.

Le reçu de POST puis relecture du même Refund reste une observation
`stripe_observed`, y compris si le statut Stripe est pending, failed ou
succeeded. Une perte de preuve ne devient jamais une confirmation. Il faut
une réconciliation signée et une décision métier séparée avant de modifier
la réservation. Les frais, le gel/libération des versements, les cas
pendant/après garde et les justificatifs de force majeure restent à valider.

Les durées de 10 min, 2 min et 23 h sont des garde-fous techniques proposés
pour la sandbox, pas de nouvelles conditions commerciales.
