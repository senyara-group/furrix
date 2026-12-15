# Paiement des gardes — point d'étape (15 décembre 2026)

Fiche courte pour suivre le sujet. Le détail technique, lot par lot, reste dans [Paiements_Garde.md](Paiements_Garde.md), [Paiements_Refus_Creation.md](Paiements_Refus_Creation.md) et [Paiements_Diagnostics.md](Paiements_Diagnostics.md).

On reste en **mode test Stripe** (sandbox Furrix DEV). La commission (12,5 % utilisée en recette) et le délai de paiement (1 h) sont des **valeurs de test**, pas des choix commerciaux.

## Ce qui fonctionne et a été testé pour de vrai (sandbox, site web)

| Parcours | Résultat | Preuve |
|---|---|---|
| Inscription Stripe du gardien | Compte de test créé et relié, état relu chez Stripe | Recette du 25 novembre |
| Paiement d'une garde | Garde de 40 € payée, confirmation signée reçue ~3 s après, garde `confirmed` | Recette du 1er décembre |
| Retrait avant paiement | Session Stripe expirée, garde `withdrawn`, aucun encaissement | Recette du 1er décembre |
| Refus d'un événement non signé | 400 sans signature ou avec une signature fausse | Contrôle HTTP du 1er décembre |

## Ce qui est prêt mais pas encore utilisé de bout en bout

- **Liste des paiements à vérifier** (`list_sitting_payment_reviews`) : lisible seulement côté serveur.
- **Traitement d'un dossier bloqué** (`sitting-payment-resolution`) : réservé aux opérateurs, sans écran jusqu'ici.
- **Clôture d'une création refusée par Stripe** : procédure SQL manuelle, jamais exécutée.
- **Diagnostics des erreurs Stripe** dans les journaux serveur (branche fusionnée ici, pas encore déployée).

## État relu sur DEV le 15 décembre (lecture seule)

- 3 tentatives : 1 payée, 1 expirée (retrait), 1 « préparée » sans session Stripe (premier essai « Toutou », refusé par Stripe le 1er décembre).
- 2 événements Stripe enregistrés (payé, expiré), 1 retrait terminé, 1 opérateur actif, 0 clôture administrative.
- La liste des dossiers à vérifier contient **1 dossier** : `creation_unknown` (l'essai « Toutou »). Il attend une revue humaine de l'historique Stripe.
- Interrupteurs : création Checkout, annulation et traitement opérateur **fermés** ; réception des événements signés **ouverte**.

## Ce qu'il reste à terminer

Suivi dans les sections suivantes au fil des lots :

1. Écran de suivi des problèmes de paiement, réservé aux opérateurs.
2. Actions de traitement depuis cet écran (raccordées au serveur existant).
3. Écran après le retour de Stripe : confirmé / en vérification.
4. Essais des cas difficiles (coupure, fermeture, confirmation tardive ou en double, actions simultanées).
5. Annulation après paiement et remboursements : parcours préparé, règles à décider.
6. Paiement sur Android et iPhone.
7. Liste de contrôle avant les paiements réels.

## Décisions encore à prendre (non tranchées)

- Pourcentage de commission, et qui paie les frais Stripe.
- Délai laissé pour payer après acceptation.
- Règles d'annulation et de remboursement (voir la section dédiée quand elle sera prête).
- Traitement fiscal de la commission.

## Espace de suivi des paiements (lot du 15 décembre)

**Où :** Mon compte → « Suivi des paiements » (`#/compte?vue=paiements`). L'entrée n'apparaît que pour un compte inscrit et actif dans `sitting_payment_operators`, avec sa session courante. Pour tout autre compte, l'entrée est absente et l'adresse directe affiche « Accès réservé ».

**Ce qu'on y voit :**
- la liste des dossiers à vérifier : motif en clair, garde, montant, état du paiement et de la demande, et « traitement en cours » quand un traitement tient le dossier ;
- le dossier détaillé : explication du problème, montant et commission de test, page Stripe connue ou non, délai, et un historique (préparation, retrait/refus, événements Stripe, interventions de l'équipe, clôture administrative) ;
- aucun identifiant Stripe, nom, message ni coordonnée. Pour retrouver le paiement chez Stripe, on cherche la référence du dossier dans les métadonnées.

**Traitement :** l'écran appelle la route serveur existante `sitting-payment-resolution`.
- Le texte dit ce que l'action fera **pour ce dossier** : « Terminer le retrait / le refus » (Stripe relu, page fermée seulement si rien n'est payé) ou « Vérifier chez Stripe » (lecture consignée, garde inchangée).
- Une confirmation est demandée avant l'envoi.
- Aucune action n'est proposée pour une garde payée, une demande close, ou un dossier sans page Stripe connue. Ce dernier cas relève de la procédure manuelle [Paiements_Refus_Creation.md](Paiements_Refus_Creation.md).
- **Il n'existe aucun bouton pour déclarer un paiement réussi.**
- **Reprise sans doublon :** la référence de l'intervention est gardée sur l'appareil (localStorage, deux identifiants techniques seulement) jusqu'à une réponse définitive. Après une coupure, une fermeture ou un rechargement, « Reprendre l'intervention » renvoie la même référence ; le serveur ne refait pas l'action.

**Serveur, lecture seulement** : migration `20261215091500_sitting_payment_operator_console.sql`, **appliquée uniquement sur la base locale de test, à relire avant tout envoi sur DEV** (jamais `db push`).
- `is_sitting_payment_operator()`, `operator_sitting_payment_reviews(...)` et `operator_sitting_payment_dossier(uuid)` sont exécutables par `authenticated`.
- Chacune revérifie le rôle et la session avec `require_sitting_payment_operator`, la même règle que la résolution.
- Aucune écriture, aucun opérateur ajouté.

**Testé :**
- 7 tests SQL : refus sans rôle, avec un rôle inactif, avec une autre session ou une session expirée, et pour `anon` ; projection sans donnée privée ; registres inchangés. La suite SQL complète passe : 281 tests.
- 22 tests unitaires : entrée cachée ; action prévue selon chaque cas ; confirmation ; un seul appel malgré un double clic ; reprise avec la même référence après une coupure et une fermeture ; traduction des réponses serveur.
- 1 parcours Playwright sur la base locale :
  - un compte ordinaire est refusé ;
  - l'opérateur ouvre le dossier et lit l'explication ;
  - après la confirmation, le service local est fermé : on obtient une reprise proposée avec la même référence, et rien n'est modifié en base.

**Pas testé :** une vraie intervention contre Stripe (`done` / `held`). Elle demande d'ouvrir sur DEV `FURRIX_STRIPE_PAYMENT_RECIPE_ENABLED` et `FURRIX_STRIPE_PAYMENT_RESOLUTION_ENABLED`, après accord.
