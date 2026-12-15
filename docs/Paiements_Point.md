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

## Suite du 15 décembre : où trouver chaque lot

| Sujet | Branche | Fiche |
|---|---|---|
| Espace de suivi des paiements (opérateur) | `feat/paiements-suivi-operateur` | ce document, section « Espace de suivi des paiements » ; migration à relire avant DEV |
| Retour de Stripe, téléphone compris | `feat/paiement-retour-stripe` | `Paiements_Mobile.md` |
| Cas difficiles et tests | `test/paiements-cas-limites` | `Paiements_Cas_Limites.md` |
| Annulation après paiement (préparée, fermée) | `feat/annulation-apres-paiement` | `Paiements_Annulation_Remboursement.md` |
| Liste de contrôle avant les vrais paiements | `docs/checklist-paiements-reels` | `Paiements_Avant_Reel.md` |
