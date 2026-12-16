# Paiement sur Android et iPhone — parcours et points à vérifier (15 décembre 2026)

## Comment ça marche aujourd'hui

1. Dans l'application, « Ouvrir Stripe en mode test » prépare la page côté serveur, puis l'ouvre dans le **navigateur sécurisé** du téléphone : Chrome Custom Tabs sur Android, SFSafariViewController sur iPhone, via le plugin `@capacitor/browser`. Avant l'ouverture, l'application retient seulement l'identifiant de la demande et l'heure.
2. Après paiement, Stripe renvoie vers `https://furrix.fr/#/garde?vue=mes-gardes&paiement=retour`. Cette adresse est fixée par le serveur. **Elle s'ouvre dans le navigateur sécurisé, pas dans l'application** : il n'existe ni lien d'application Android ni lien universel iOS pour `furrix.fr`.
3. La personne ferme le navigateur sécurisé et revient dans l'application. La fermeture déclenche la vérification : « Paiement en cours de vérification », puis « Paiement confirmé » dès que l'événement signé de Stripe est enregistré.
4. Si le système a fermé l'application pendant le paiement, l'écran de paiement reprend la vérification à la réouverture. Sur téléphone, le repère est gardé dans `localStorage` (identifiant et heure, au plus 2 h) pour survivre à cette fermeture.

## Ce qui a été réellement vérifié

| Où | Quoi | Résultat |
|---|---|---|
| Navigateur (Playwright, base locale) | Retour → « vérification en cours » → confirmation tardive → « confirmé » ; retour interrompu | OK |
| Tests unitaires (jsdom) | Fermeture du navigateur sécurisé, application rouverte, repère conservé sur téléphone, coupure réseau | OK |
| **Émulateur Android** (Medium Phone, Chrome) | Adresse de retour Stripe ouverte dans Chrome : le site furrix.fr affiche **la page de connexion**, car la session de l'application n'est pas partagée avec le navigateur | Constaté. Une consigne a été ajoutée sur cette page : « Si tu as payé depuis l'application, ferme simplement cette page… Ne paie pas une deuxième fois. » |
| Émulateur Android, paiement réel Stripe sandbox | Pas fait : l'écran de paiement n'apparaît qu'avec le projet DEV, qui demande une connexion à un compte DEV et une fenêtre de recette ouverte | À faire avec accord |
| Vrai téléphone Android | Pas fait | À faire |
| iPhone (simulateur ou appareil) | Pas fait : pas de Mac ni d'iPhone disponibles | Voir ci-dessous |

## Différences entre navigateur, émulateur et vrai téléphone

- **Navigateur (site) :** Stripe s'ouvre dans le même onglet et revient dans le même onglet. Le repère de l'onglet suffit et la vérification démarre seule.
- **Émulateur Android :** même code que le téléphone. Le navigateur sécurisé est Chrome Custom Tabs, et le retour Stripe ouvre le site dans l'onglet sécurisé. L'émulateur ne reproduit ni la mise en veille agressive des fabricants, ni le manque de mémoire, ni les vraies applications bancaires du 3D Secure.
- **Vrai téléphone Android :** à vérifier :
  - l'application tuée en arrière-plan pendant le paiement (fréquent chez Samsung et Xiaomi) ;
  - un 3D Secure qui ouvre l'application de la banque puis revient ;
  - Chrome absent ou désactivé (repli sur un autre navigateur).

## iPhone : points en attente (pas de matériel)

- Construire et signer l'application iOS : Mac, Xcode et compte Apple Developer nécessaires.
- SFSafariViewController : vérifier que la fermeture (« OK ») déclenche bien `browserFinished` et la vérification.
- Retour Stripe : comme sur Android, l'adresse `furrix.fr` reste dans SFSafariViewController ; vérifier que la consigne s'affiche.
- Apple Pay sur Stripe Checkout : il demande l'enregistrement du domaine chez Stripe ; non prévu en test.
- Application suspendue pendant le paiement : vérifier la reprise et le `localStorage` conservé.
- Rejet App Store : vérifier les règles d'Apple sur les paiements de services entre personnes. Une garde réelle est un service physique, donc a priori hors achats intégrés ; à confirmer avant publication.

## Décisions et améliorations possibles (non faites)

- **Revenir directement dans l'application après Stripe.** Deux voies, toutes deux hors de ce lot :
  - **Liens d'application :** `assetlinks.json` (Android) et `apple-app-site-association` (iOS) publiés sur `furrix.fr`, plus un filtre d'intention dans l'application. C'est un changement d'hébergement et de configuration native.
  - **Adresse de retour propre au téléphone** (`fr.furrix.app://…`) : c'est un changement du serveur Checkout. Attention : une adresse différente pour la même tentative casse la clé de rejeu Stripe. À concevoir avec le module de paiement, pas en retouche.
- En attendant, la consigne affichée et la vérification à la fermeture évitent l'erreur la plus coûteuse, payer deux fois.

## Apple Pay (iPhone) et Google Pay (Android) — 16 décembre 2026

**Côté code, c'est déjà possible.** La page de paiement est celle de Stripe (Checkout hébergé). Le serveur la crée avec `allowed_payment_method_types = card`, qui *filtre* les moyens éligibles sans les imposer. Apple Pay et Google Pay sont des portefeuilles rattachés au type « carte » : ils passent ce filtre. Aucun paramètre ne les retire (`excluded_payment_method_types`, `wallet_options`…), et un test le garantit désormais (`checkout-adapter.test.ts`). L'écran de paiement le dit à la personne.

Le corps de la requête Checkout **n'a pas été modifié**. Un changement casserait la clé de rejeu Stripe des tentatives en cours.

**Ce qui décide de l'affichage : un réglage Stripe, à faire par Furrix (non fait par l'assistant).**
- Le paiement est une charge directe sur le compte du gardien. C'est donc la configuration des moyens de paiement **des comptes connectés** qui s'applique : configuration « parente » de la plateforme, configuration « enfant » par gardien.
- Tableau de bord Stripe (mode test), réglages Connect, moyens de paiement des comptes connectés : mettre **Apple Pay** et **Google Pay** sur « Activé par défaut », et ne pas les « Bloquer ».
- Les gardiens ont un tableau de bord complet. Ils peuvent désactiver eux-mêmes un moyen « activé par défaut ». Si on veut l'imposer, c'est une décision, et il faudrait passer `payment_method_configuration` à la création de la session (lot serveur à part, voir la remarque sur la clé de rejeu).
- **Domaine :** pour Checkout hébergé par Stripe, Apple Pay fonctionne sans enregistrement de domaine (doc Stripe Apple Pay, section web). La page s'affiche sur `checkout.stripe.com`, pas sur `furrix.fr`.

**Conditions côté personne :** une carte enregistrée dans Apple Wallet ou Google Wallet ; un appareil et un navigateur compatibles (Safari ou SFSafariViewController sur iPhone, Chrome ou Chrome Custom Tabs sur Android) ; pas de navigation privée ; l'autorisation du navigateur de vérifier les moyens de paiement enregistrés.

**Tester (mode test, aucun débit) :**
- Apple Pay : un vrai iPhone avec une **vraie** carte dans Wallet et les clés de test. Stripe renvoie un jeton de test, sans débit. Les cartes de test Stripe ne s'ajoutent pas à Wallet.
- Google Pay : un vrai téléphone Android (ou un émulateur avec les services Google et un compte) avec une **vraie** carte dans Google Wallet, ou la suite de cartes de test de Google.
- Pas fait ici : l'émulateur n'a pas de carte dans Google Wallet, et ajouter une carte n'est pas du ressort de l'assistant. La documentation Stripe ne dit rien explicitement de SFSafariViewController ni de Custom Tabs : c'est à confirmer sur appareil, en premier point de la recette mobile.

**À vérifier pendant la recette :**
1. Le bouton Apple Pay ou Google Pay apparaît en haut de la page Stripe.
2. Le paiement passe, puis le retour dans l'application affiche « vérification » puis « confirmé ».
3. L'événement signé arrive et le suivi est identique à un paiement par carte : le portefeuille reste une carte pour Stripe.
