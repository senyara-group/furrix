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

## Après le paiement : retour de Stripe (lot du 15 décembre)

**Le problème :**
- Stripe renvoie vers `#/garde?vue=mes-gardes&paiement=retour` (ou `interrompu`), une adresse fixée côté serveur qui ne dit pas quelle garde a été payée.
- La confirmation, elle, arrive séparément par l'événement signé, en général quelques secondes plus tard.

**Ce qui change :**
- **Repère de retour :** au clic « Ouvrir Stripe », l'onglet retient seulement l'identifiant de la demande et l'heure, pendant 2 h au plus, dans `sessionStorage`.
  - Jamais le lien Stripe, un montant ou une réponse.
  - Ce repère ne prouve rien : seule la garde relue en base fait foi.
- **Relectures espacées :** à 2, 4, 8, 15 puis 30 s (environ 1 min en tout). Une seule lecture à la fois ; arrêt dès « confirmée », à la fermeture de l'écran ou après deux erreurs réseau.
- **Ce que voit la personne :**
  - « Paiement en cours de vérification », sans bouton de paiement ;
  - puis « Paiement confirmé », la garde est réservée ;
  - ou, si rien n'arrive, « la confirmation prend plus de temps que d'habitude. Ce n'est pas un échec… Ne paie pas une deuxième fois ».
  - **Le mot « échec » n'est jamais affiché.**
- **Mobile :** la fermeture du navigateur sécurisé lance les mêmes relectures dans l'écran de paiement. Le bouton de paiement est masqué pendant la vérification. Si la confirmation tarde, il revient en second choix, « Rouvrir la page de paiement » : c'est la même session Stripe, car la clé de rejeu est inchangée.
- **Application fermée puis rouverte** sur l'écran de paiement : la vérification reprend d'elle-même tant que le repère est valide.
- **Retour « interrompu »** : « Paiement non terminé », avec un lien vers la même demande.
- **Retour sans repère** (autre appareil ou autre onglet) : une consigne générale, sans lecture supposée.

**Testé :**
- 12 tests unitaires : repère expiré ou abîmé ; confirmation tardive ; confirmation en retard au-delà d'une minute ; coupure réseau ; confirmation reçue plusieurs fois ; demande close entre-temps ; retour interrompu ; retour sans repère ; arrêt à la fermeture ; fermeture du navigateur mobile ; réouverture de l'application.
- Les 44 tests de l'écran de paiement existant ont été adaptés au repère.
- 2 parcours Playwright sur la base locale :
  - retour → « en cours » → confirmation arrivée en retard → « confirmé » ;
  - retour interrompu.
  - La confirmation y est simulée par une écriture locale qui remplace l'événement Stripe.

**Pas testé :**
- Le vrai retour depuis `checkout.stripe.com` : il demande une fenêtre de recette sur DEV.
- L'écran de paiement de recette en Playwright : il n'est affiché que pour le projet DEV.
