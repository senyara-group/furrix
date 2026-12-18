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

> **Étapes 1 et 2 faites le 18 décembre 2026** (voir `docs/Supabase_Alignement_Historique.md`, « Installation DEV du 18 décembre 2026 » et « Redéploiement des fonctions de paiement »). L'état relu avant ouverture figure dans la section « État relu le 18 décembre 2026 » ci-dessous ; ne pas les refaire.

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

### État relu le 18 décembre 2026 (préparation, recette non ouverte)

Lecture seule, sans écriture, sans appel Stripe, sans lecture de valeur secrète ni de donnée personnelle (compteurs agrégés uniquement). `main` à `63cc8ba`.

| Contrôle | Méthode | Constat |
|---|---|---|
| Projet | connecteur Supabase | `jemikzqgbpaivlujnfgl`, `ACTIVE_HEALTHY` |
| Historique | `list_migrations` | 44 migrations, dernières `20261218142649` et `20261218142801` ; identique aux 44 fichiers du dépôt |
| Fonctions | `list_edge_functions` | `sitting-checkout` v15, `sitting-checkout-cancellation` v14, `sitting-payment-resolution` v14, `sitting-payment-events` v13 ; `verify_jwt` true/true/true/false ; aucun changement de `supabase/functions` depuis `20059f3` |
| Interrupteurs | HTTP non mutatif | trois routes : 401 sans jeton, 503 `unavailable` avec la clé publique ; `sitting-payment-events` : 400 non signé, 405 en GET |
| Secrets (noms) | `secrets list`, empreintes comparées localement, valeurs jamais affichées | les 9 noms attendus présents ; `RECIPE`, `CHECKOUT`, `CHECKOUT_CANCELLATION`, `PAYMENT_RESOLUTION` = `false` ; `PAYMENT_EVENTS` = `true` ; commission `1250`, délai `3600` |
| Mode test | code + réponse 400 | `sitting-payment-events` répond 503 tant que la clé n'est pas `sk_test_…` et le secret `whsec_…` : la réponse 400 prouve un format test, pas la validité des clés |
| Baux actifs | SQL `READ ONLY` | 0 tentative, 0 annulation, 0 résolution, 0 compte Stripe gardien |
| Référence avant recette | SQL `READ ONLY` | tentatives : 1 `paid`, 1 `expired`, 1 `prepared` ; 2 événements ; 1 annulation ; 0 résolution ; 1 dossier `creation_unknown` (préexistant, hors recette) |
| Comptes | SQL `READ ONLY` | 1 gardien relié à Stripe, qui est aussi le seul opérateur actif ; 10 accès bêta actifs, notice acceptée |
| Sauvegarde | `supabase backups list` | physique `COMPLETED` du 18/12 05:48 UTC (quotidienne depuis le 11/12) ; PITR désactivé |
| Journaux | `query_logs` 13:00–14:55 UTC | fonctions : uniquement démarrages et arrêts |
| Site | bundle public de `furrix.fr` | panneau « Paiement de test » compilé, panneau « Paiement bientôt disponible » absent : drapeau compilé à `true` avec l'URL DEV ; contient aussi l'espace opérateur et la mention Apple Pay / Google Pay de `main` |

Non vérifiable sans accès supplémentaire, **à confirmer par le titulaire avant ouverture** :

- Stripe (mode test) : destination d'événements active, URL exacte, « comptes connectés », quatre types d'événements ; capacités du compte gardien ; réglages portefeuille pour le scénario 10.
- Vercel : variable `VITE_SITTING_TEST_CHECKOUT` limitée à l'environnement attendu et commit exact du déploiement servi (le bundle n'est qu'un indicateur).
- Android : `.env.mobile.local` et APK reconstruite.
- Demande de recette : aucune demande acceptée, future et non payée n'a été créée ; le scénario 1 la crée pendant la recette.

### Ouverture réversible (après accord explicite, dans cet ordre)

0. Relire juste avant : baux à zéro (annexe), interrupteurs 401/503/400, sauvegarde du jour `COMPLETED`, référence des compteurs ci-dessus.
1. `FURRIX_STRIPE_CHECKOUT_CANCELLATION_ENABLED=true`, puis `FURRIX_STRIPE_PAYMENT_RECIPE_ENABLED=true`. Contrôle : `sitting-checkout` toujours 503 avec la clé publique.
2. Scénario 1 (demande et acceptation), Checkout encore fermé.
3. `FURRIX_STRIPE_CHECKOUT_ENABLED=true` **en dernier**, récepteur ouvert.
4. `FURRIX_STRIPE_PAYMENT_RESOLUTION_ENABLED=true` seulement le temps du scénario 8, puis `false`.

Chaque modification de secret redémarre les fonctions sans redéploiement. Retour à l'état fermé à tout moment : section 3.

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

### Preuves à consigner par scénario

Pour chaque scénario : heure UTC, capture de l'écran final (sans adresse ni identifiant Stripe visible), **écart** des compteurs agrégés par rapport à la référence du 18/12 (requêtes de l'annexe), et constat Stripe en mots (« 1 paiement réussi, frais 12,5 % »), jamais d'identifiant `cs_`, `pi_`, `acct_` ni de lien.

| # | Écart attendu en base | Côté Stripe (mode test) |
|---|---|---|
| 1 | +1 demande `accepted`, aucune tentative | rien |
| 2, 3 | +1 tentative `paid`, demande `confirmed`, +1 événement `checkout.session.completed/paid` | 1 paiement réussi sur le compte du gardien, frais d'application 12,5 % ; 3 : 3D Secure visible dans le paiement |
| 4 | +1 tentative seulement, `paid` ; aucun événement d'échec enregistré comme paiement | 1 paiement refusé puis 1 réussi, sur la même session |
| 5 | tentative inchangée (même identifiant interne), toujours payable | même session rouverte |
| 6 | +1 tentative seulement | 1 seule session |
| 7 | demande `withdrawn` ou `declined`, +1 annulation, +1 événement `expired` | session expirée |
| 8 | +1 résolution terminée, aucune en double ; compte ordinaire : refus | aucune écriture Stripe attendue |
| 9 | comme 2, depuis Android | comme 2 |
| 10 | comme 2 | paiement par portefeuille |
| 11 | tentative `expired`, demande non confirmée | session expirée |
| 12 | aucune | relecture des journaux : aucune clé, montant, lien ou donnée personnelle |

Critère d'arrêt immédiat (fermer selon la section 3) : paiement en double, montant ou commission inattendu, événement `livemode`, journal contenant une donnée sensible, bail qui ne se libère pas, ou toute réponse inattendue d'une route fermée.

## 3. Fermeture après la recette

1. Remettre à `false` : d'abord `FURRIX_STRIPE_CHECKOUT_ENABLED` (plus aucune nouvelle session) ; puis, une fois toutes les tentatives de la recette rapprochées (payées, expirées ou annulées), `FURRIX_STRIPE_CHECKOUT_CANCELLATION_ENABLED`, `FURRIX_STRIPE_PAYMENT_RESOLUTION_ENABLED` et `FURRIX_STRIPE_PAYMENT_RECIPE_ENABLED`. Laisser `FURRIX_STRIPE_PAYMENT_EVENTS_ENABLED=true` pour recevoir les confirmations tardives.
2. Vérifier que les trois routes répondent 503 et que la requête de l’annexe renvoie trois lignes avec chacune zéro bail actif (tentative, annulation et résolution). Si un bail reste actif, attendre la fin du traitement ou l’expiration du bail, puis refaire le contrôle sans modifier les données. Relire la liste des dossiers à vérifier et expliquer chaque dossier avant de déclarer la fenêtre fermée.
3. Site : remettre `VITE_SITTING_TEST_CHECKOUT=false` et redéployer, si l'écran de paiement ne doit plus être visible.
4. Ne supprimer aucune donnée de recette : tentatives, événements et audits restent la trace des essais.
5. Consigner les résultats (sans identifiant Stripe, lien ou coordonnée) dans `docs/Paiements_Point.md`.

### Retour arrière

- **Recette** : revenir à l'état fermé ci-dessus suffit ; aucune donnée n'est supprimée et le dossier `creation_unknown` préexistant n'est pas traité ici.
- **Fonctions** : le code des versions précédentes (`812d7e6`) est conservé hors dépôt ; un redéploiement en arrière demande un accord distinct.
- **Migrations du 18/12** : `supabase/operations/rollback_account_deletion_closed_payments.sql` et suppression des quatre fonctions de l'espace opérateur, chacune sur accord distinct (voir l'alignement d'historique). Non nécessaires pour fermer la recette.
- **Base** : sauvegarde physique quotidienne (PITR désactivé) ; une restauration ramène tout le projet DEV à l'heure de la sauvegarde et n'est envisagée qu'en dernier recours.
- **Stripe** : les paiements de test restent dans le tableau de bord ; aucune action Stripe n'est requise pour fermer.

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
