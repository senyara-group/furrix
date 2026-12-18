# Recette des paiements Stripe en mode test

Préparée le 17 décembre 2026, à dérouler ensemble sur le site Furrix et l'application Android. **Mode test Stripe uniquement : aucun argent réel.** Chaque opération sensible (migration, déploiement, interrupteur, réglage Stripe, données DEV) est faite seulement après accord explicite, dans l'ordre ci-dessous.

Déjà validé en sandbox, à ne pas refaire en entier : inscription Stripe d'un gardien (25 novembre), paiement de 40 € confirmé par événement signé, retrait avant paiement (1er décembre). Cette recette couvre ce qui n'a jamais été essayé réellement : diagnostics déployés, retour de Stripe (web et téléphone), espace opérateur, cas difficiles, Apple Pay et Google Pay.

## 1. Préalables

### Comptes (déjà présents sur DEV)

| Rôle | Compte | État relu le 17/12 |
|---|---|---|
| Propriétaire | compte propriétaire de la recette du 1er décembre | bêta active, notice acceptée |
| Gardien | compte gardien de la recette du 1er décembre | bêta active, compte Stripe de test relié ; **c'est aussi le seul opérateur actif** |
| Second propriétaire (facultatif) | un autre compte bêta actif | pour le cas « deux personnes en même temps » |

Le gardien doit avoir un service actif pour l'espèce de l'animal, une capacité et des jours disponibles sur les dates choisies. Choisir des dates à **plus de 2 heures** : le paiement exige que la garde commence après la fin du délai de paiement (1 h en recette).

### Supabase DEV : ordre des opérations

1. Appliquer `account_deletion_closed_payments` puis `sitting_payment_operator_console` (voir `docs/Supabase_Alignement_Historique.md`, section du 17 décembre), avec leurs contrôles avant/après.
2. Redéployer depuis `main` les quatre fonctions de paiement, **interrupteurs fermés** :
   - `sitting-checkout`, `sitting-checkout-cancellation`, `sitting-payment-resolution` avec `verify_jwt = true` ;
   - `sitting-payment-events` avec `verify_jwt = false` (signature Stripe obligatoire dans le code).
3. Vérifier sans compte : `POST` sur les trois premières → **401** ; avec la clé publique seule → **503 `unavailable`** ; `POST` non signé sur `sitting-payment-events` → **400**.

Secrets attendus (noms seulement, valeurs jamais affichées) : `STRIPE_FURRIX_TEST_SECRET_KEY` (`sk_test_`), `STRIPE_FURRIX_PAYMENT_EVENTS_SECRET` (`whsec_`), `FURRIX_SITTING_COMMISSION_BPS` (`1250`, valeur de test), `FURRIX_SITTING_PAYMENT_WINDOW_SECONDS` (`3600`), `FURRIX_STRIPE_PAYMENT_EVENTS_ENABLED` (`true`), et les interrupteurs de recette ci-dessous.

| Interrupteur | Hors recette | Pendant la recette |
|---|---|---|
| `FURRIX_STRIPE_PAYMENT_RECIPE_ENABLED` | `false` | `true` |
| `FURRIX_STRIPE_CHECKOUT_ENABLED` | `false` | `true` |
| `FURRIX_STRIPE_CHECKOUT_CANCELLATION_ENABLED` | `false` | `true` |
| `FURRIX_STRIPE_PAYMENT_RESOLUTION_ENABLED` | `false` | `true` seulement pour le scénario 8 |
| `FURRIX_STRIPE_PAYMENT_EVENTS_ENABLED` | `true` | `true` (ne jamais le couper) |

### Stripe (tableau de bord, mode test)

- Destination d'événements existante vers `https://jemikzqgbpaivlujnfgl.supabase.co/functions/v1/sitting-payment-events`, **événements des comptes connectés**, avec `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`. Vérifier qu'elle est active.
- Pour le scénario 10 seulement : Connect, moyens de paiement des comptes connectés, Apple Pay et Google Pay sur « Activé par défaut ».

### Site et application

- Site : `VITE_SITTING_TEST_CHECKOUT=true` sur le projet Vercel servant `furrix.fr` (posée le 1er décembre, à revérifier), puis un déploiement de `main`.
- Android : `VITE_SITTING_TEST_CHECKOUT=true` dans `.env.mobile.local` (fichier local, non versionné), puis nouvelle APK (`npm run android:apk`). Le retour de Stripe se fait vers `furrix.fr` : sur téléphone, fermer le navigateur sécurisé déclenche la vérification dans l'application.
- iPhone : pas de compilation possible ici (macOS requis) ; scénarios iPhone sur le site dans Safari.

### Cartes de test Stripe

Date d'expiration future quelconque, CVC quelconque, code postal quelconque.

| Carte | Effet |
|---|---|
| `4242 4242 4242 4242` | paiement accepté |
| `4000 0025 0000 3155` | authentification 3D Secure demandée, puis acceptée si on valide |
| `4000 0000 0000 9995` | refus : fonds insuffisants |
| `4000 0000 0000 0002` | refus générique |

Apple Pay et Google Pay : une vraie carte enregistrée dans le portefeuille, sans débit en mode test.

## 2. Scénarios

Pour chaque scénario : résultat dans l'application, vérification Supabase (lecture seule, requêtes en annexe), vérification Stripe (Paiements et Événements du compte connecté).

| # | Scénario | Résultat attendu |
|---|---|---|
| 1 | Le propriétaire demande une garde, le gardien accepte | Garde « acceptée », bouton « Payer » pour le propriétaire, notification au propriétaire |
| 2 | Paiement web avec `4242…` | Page Stripe ; retour « Paiement en cours de vérification » puis « Paiement confirmé » ; tentative `paid`, garde `confirmed`, un événement `checkout.session.completed/paid` ; Stripe : un paiement réussi sur le compte du gardien, frais d'application de 12,5 % |
| 3 | Paiement avec `4000 0025 0000 3155` | Écran 3D Secure, puis même résultat que 2 |
| 4 | Refus `9995` puis paiement `4242` sur la même page | Message de refus chez Stripe, aucune confirmation ; puis paiement accepté, **une seule** tentative et un seul paiement |
| 5 | Retour « interrompu » (fermer la page Stripe sans payer) | « Paiement non terminé », lien vers la même demande ; rouvrir donne la même session Stripe (même identifiant) |
| 6 | Double clic sur « Payer », deux onglets | Une seule tentative ; le second onglet rouvre la même page Stripe ou affiche « préparation en cours » quelques secondes |
| 7 | Retrait par le propriétaire avant paiement (ou refus du gardien) | Session Stripe expirée, garde `withdrawn` (ou `declined`), événement `checkout.session.expired` |
| 8 | Espace opérateur (compte gardien) : liste, dossier, intervention confirmée | Entrée visible seulement pour l'opérateur ; dossier sans identifiant Stripe ; intervention reprenable sans doublon ; un compte ordinaire voit « Accès réservé » |
| 9 | Android : paiement dans le navigateur sécurisé, puis fermeture | Vérification automatique dans l'application, puis « confirmé » ; clavier, retour arrière et rotation sans perte |
| 10 | Apple Pay (iPhone, Safari) et Google Pay (Android) | Bouton du portefeuille en haut de la page Stripe ; même suivi qu'une carte |
| 11 | Expiration du délai sans payer (attendre 1 h, ou dossier préparé d'avance) | Session expirée, garde ni payée ni confirmée, aucune relance de paiement possible |
| 12 | Journaux des fonctions | Relus après la recette : aucune clé, montant, lien Checkout ni donnée personnelle ; une éventuelle erreur de l'API Stripe apparaît sous forme de diagnostic limité (opération, statut HTTP, code, référence `req_`) |

Hors champ de cette recette : annulation après paiement (écran préparé, serveur fermé) et remboursements (non développés).

## 3. Fermeture après la recette

1. Remettre à `false` : `FURRIX_STRIPE_CHECKOUT_ENABLED`, `FURRIX_STRIPE_CHECKOUT_CANCELLATION_ENABLED`, `FURRIX_STRIPE_PAYMENT_RESOLUTION_ENABLED`, `FURRIX_STRIPE_PAYMENT_RECIPE_ENABLED`. Laisser `FURRIX_STRIPE_PAYMENT_EVENTS_ENABLED=true` pour recevoir les confirmations tardives.
2. Vérifier que les trois routes répondent 503 et que la requête de l’annexe renvoie trois lignes avec chacune zéro bail actif (tentative, annulation et résolution). Si un bail reste actif, attendre la fin du traitement ou l’expiration du bail, puis refaire le contrôle sans modifier les données. Relire la liste des dossiers à vérifier et expliquer chaque dossier avant de déclarer la fenêtre fermée.
3. Site : remettre `VITE_SITTING_TEST_CHECKOUT=false` et redéployer, si l'écran de paiement ne doit plus être visible.
4. Ne supprimer aucune donnée de recette : tentatives, événements et audits restent la trace des essais.
5. Consigner les résultats (sans identifiant Stripe, lien ou coordonnée) dans `docs/Paiements_Point.md`.

## Annexe : requêtes de vérification (lecture seule)

```sql
-- États agrégés des paiements
select payment_state, count(*) from public.sitting_payment_attempts group by 1;
select event_type, result, count(*) from public.sitting_payment_events group by 1,2;
select status, count(*) from public.sitting_requests group by 1;
-- Dossiers à vérifier et baux actifs
select reason, count(*) from public.list_sitting_payment_reviews(100,null,null) group by 1;
-- Fermeture attendue avec trois compteurs à zéro au même instant.
select 'tentative' as operation, count(*) as baux_actifs
from public.sitting_payment_attempts where lease_until > statement_timestamp()
union all
select 'annulation', count(*)
from public.sitting_checkout_cancellations where lease_until > statement_timestamp()
union all
select 'resolution', count(*)
from public.sitting_payment_resolutions where lease_until > statement_timestamp();
```

Les contrôles `supabase/checks/sitting-payment-reviews.sql` et `supabase/checks/sitting-payment-resolution-history.sql` complètent ces relectures.
