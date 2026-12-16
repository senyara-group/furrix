# Avant les vrais paiements — liste de contrôle (préparée le 15 décembre 2026, rien d'activé)

**Rien n'est activé par ce document.** Le code refuse aujourd'hui tout mode réel, et ces protections sont volontaires :
- clés `sk_test_` exigées ;
- `livemode` refusé à chaque relecture Stripe ;
- projet Supabase DEV et sandbox `FURRIX_STRIPE_SANDBOX` imposés.

Passer en réel sera un **lot de code à part**, revu, après les décisions ci-dessous.

Légende : ✅ prêt en test · ⬜ à faire · ❓ décision à prendre (personne responsable : Furrix).

## 1. Décisions commerciales et juridiques (bloquantes)

- ❓ **Commission Furrix.** Elle est lue sans valeur par défaut dans `FURRIX_SITTING_COMMISSION_BPS` ; le paiement refuse de démarrer sans elle. Il faut fixer le taux et son affichage avant paiement.
- ❓ **Délai pour payer** (`FURRIX_SITTING_PAYMENT_WINDOW_SECONDS`, entre 30 min et 24 h) : quelle durée ?
- ❓ **Annulation et remboursement** : voir `docs/Paiements_Annulation_Remboursement.md`. Il faut décider qui demande, qui valide, le barème, les frais, la commission et les délais.
- ❓ **Frais Stripe** : la configuration actuelle des comptes gardiens fait payer les frais Stripe au gardien (`fees_collector: stripe`), et Stripe répond des soldes négatifs (`losses_collector: stripe`). Ces choix sont définitifs pour chaque compte, et les comptes de test ne serviront pas en réel. À confirmer.
- ❓ **Statut juridique de Furrix pour l'encaissement pour compte de tiers** : place de marché et paiements directs, obligations éventuelles (DAC7, déclaration des revenus des gardiens). À valider avec un conseil.
- ⬜ **CGU et CGV** : conditions de paiement, d'annulation et de remboursement, rôle de Stripe, mentions sur la page de paiement et dans l'application.
- ⬜ **Page d'aide** à mettre à jour : aujourd'hui elle annonce volontairement qu'aucun paiement n'est actif.

## 2. Stripe

- ✅ Compte plateforme de test et sandbox Connect (comptes v2, tableau de bord complet).
- ⬜ **Activation du compte plateforme en réel** : identité, IBAN, informations d'entreprise. C'est à faire par Furrix dans le tableau de bord Stripe, jamais par l'assistant.
- ⬜ **Clés réelles** : une clé restreinte (`rk_live_`) limitée aux ressources utilisées, rangée seulement dans les secrets Supabase. Elle n'apparaît jamais dans le dépôt, les tickets ou les messages.
- ⬜ **Destination d'événements réelle**, avec son secret de signature propre, sur les événements déjà reçus en test : `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.expired`. Il faudra y ajouter les remboursements et les litiges quand ce lot existera.
- ⬜ **Lot de code** pour lever les verrous du mode test : clé, `livemode`, projet et compte imposés. Les tests doivent prouver qu'un mélange test/réel reste refusé.
- ⬜ **Moyens de paiement** activés pour les comptes connectés : carte, **Apple Pay et Google Pay** (« Activé par défaut » dans la configuration Connect ; pas de domaine à enregistrer avec Checkout hébergé), et 3D Secure. Détails et recette dans `docs/Paiements_Mobile.md`.
- ⬜ **Libellé sur le relevé bancaire** (`statement_descriptor`) et **reçus Stripe** : à définir.
- ⬜ **Radar et règles anti-fraude** : garder les règles par défaut ou en ajouter.

## 3. Comptes des gardiens

- ✅ Inscription hébergée par Stripe ; état relu côté serveur (`card_payments` et `stripe_balance.payouts` actifs) ; aucune donnée d'identité ne passe par Furrix.
- ⬜ **Réinscription en réel** de chaque gardien : les comptes de test ne sont pas convertibles. Il faut prévoir un message et un parcours de reprise.
- ⬜ **Point encore non vérifié** : `stripe_balance.payouts` n'est pas demandé explicitement à la création (voir `docs/Paiements_Garde.md`). Il faut le confirmer en test sur un compte complet avant le réel.
- ❓ **Gardiens particuliers et professionnels** : faut-il des règles différentes (SIRET, plafond, déclaration) ?
- ⬜ **Que faire si un gardien perd ses versements** (`ready` → `pending`) alors qu'une garde est acceptée ? Aujourd'hui, le paiement est simplement refusé. Il faut un message au propriétaire.

## 4. Suivi des problèmes

- ✅ **Espace de suivi des paiements** (réservé à l'opérateur) : liste des cas à vérifier, dossier, intervention confirmée et reprise sans doublon. Le lot est sur la branche `feat/paiements-suivi-operateur`. Sa migration doit être relue avant DEV.
- ✅ **Diagnostics serveur** sans donnée personnelle (`docs/Paiements_Diagnostics.md`).
- ⬜ **Alertes** : qui est prévenu, et comment, quand un cas « à vérifier » apparaît ? Aujourd'hui il faut ouvrir l'espace pour le voir.
- ⬜ **Rapprochement** régulier entre les paiements Stripe et les gardes confirmées : fréquence et responsable.
- ⬜ **Litiges et rétrofacturations** : procédure, preuves à conserver, délai de réponse.
- ⬜ Le cas « Toutou » sur DEV (tentative préparée sans session) est à examiner par une personne avant tout nettoyage.

## 5. Application

- ✅ Retour de Stripe compréhensible : vérification en cours, puis confirmé, sans faux échec ni second paiement (branche `feat/paiement-retour-stripe`).
- ✅ Cas difficiles couverts par des tests : coupure, fermeture, confirmation en retard ou en double, actions simultanées (`docs/Paiements_Cas_Limites.md`).
- ⬜ **Recette sur un vrai téléphone Android** et sur **iPhone** (`docs/Paiements_Mobile.md`).
- ❓ **Retour direct dans l'application après Stripe** (liens d'application) : à décider avant le réel, voir `docs/Paiements_Mobile.md`.
- ⬜ **Affichage du montant** : total, commission et frais visibles avant paiement, une fois la commission décidée.
- ⬜ **Annulation après paiement** : écran préparé, bouton désactivé (branche `feat/annulation-apres-paiement`).

## 6. Bascule (le jour J, dans cet ordre, avec accord explicite)

1. Faire relire et fusionner le lot « mode réel », puis passer les tests (unitaires, SQL, concurrence, e2e).
2. Créer les secrets réels dans Supabase : clé restreinte, secret de signature, commission, délai.
3. Ouvrir la destination d'événements réelle ; vérifier qu'un événement signé est reçu et rangé.
4. Ouvrir la préparation des paiements pour un **petit groupe** ; faire un premier paiement réel de faible montant, puis vérifier la confirmation, le versement au gardien et la commission.
5. Surveiller l'espace de suivi chaque jour pendant la première semaine.
6. Garder un plan de retour arrière : couper les interrupteurs `FURRIX_STRIPE_*_ENABLED`. Les paiements déjà faits restent rapprochés par les événements signés.
