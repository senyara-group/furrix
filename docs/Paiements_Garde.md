# Paiement des gardes — préparation du 25 novembre 2026

> État courant au 1er décembre 2026 : les six migrations financières et les quatre fonctions sont installées sur DEV. Le récepteur signé est configuré et actif ; Checkout, annulation et résolution restent fermés. Le code de recette fusionné en PR #80 est déployé. Aucun parcours de paiement ni livraison Stripe signée encore validé ; voir la dernière section.

## Diagnostic serveur — lot du 27 novembre 2026

L'adaptateur de l'inscription peut transmettre un événement `stripe_onboarding_error` au journal serveur. L'entrée de la fonction le sérialise en JSON avec `console.error`. Aucun déploiement ni appel Stripe réel n'est effectué par ce lot.

- Champs conservés : opération (`platform`, `create_account`, `read_account`, `create_link`), statut HTTP, code pris dans une liste fermée et identifiant `Request-Id` au format `req_…` uniquement.
- Échecs couverts : réponses HTTP en erreur, clé de test absente ou invalide, coupure réseau et réponse JSON illisible. Les codes Stripe non reconnus deviennent `stripe_error` : utiliser `request_id` dans les journaux Stripe pour le détail. Les rejets métier locaux (par exemple mauvais sandbox malgré une réponse HTTP réussie) ne sont pas couverts par ce diagnostic.
- Jamais journalisés : clé, jeton de session, compte gardien, clé d'idempotence, corps de requête ou réponse, message d'erreur libre, paramètre ou URL (dont les liens d'inscription). Les succès ne produisent pas d'événement.
- Une erreur du journal ne modifie pas la réponse générique au client ni la libération du bail. Le fonctionnement de création, l'idempotence et les interrupteurs ne changent pas.

Après fusion, redéployer les quatre fichiers de `sitter-stripe-onboarding` (dont `diagnostics.ts`) avec `verify_jwt: true`, interrupteur coupé. Aucun changement SQL ni nouvelle variable n'est nécessaire. Le comportement réel dans les journaux Supabase restera à vérifier lors d'une fenêtre de test autorisée.

Références : [Request IDs Stripe](https://docs.stripe.com/api/request_ids), [erreurs Stripe](https://docs.stripe.com/api/errors), [journaux des fonctions Supabase](https://supabase.com/docs/guides/functions/logging).

## Choix validés

Le gardien vend et encaisse la prestation ; Furrix retient une commission sur son tarif. Aucun supplément propriétaire n'a été décidé. Le pourcentage reste à définir : aucune valeur par défaut, même zéro, ne doit être utilisée lors de l'activation.

Stripe Connect et Checkout hébergé sont retenus pour le web, Android et iOS. L'inscription du gardien sera hébergée par Stripe ; son suivi passera par le tableau de bord Stripe complet du gardien (décision du 25 novembre 2026, voir « Préparation de la recette sandbox » ; le tableau de bord Express initialement retenu est incompatible avec des frais prélevés par Stripe au gardien et des soldes négatifs attribués à Stripe). La disponibilité des portefeuilles Apple Pay et Google Pay dépendra de la configuration Stripe et de l'appareil. Le paiement des gardes est distinct du prototype RevenueCat d'abonnement numérique.

## Environnement

L'environnement isolé **Furrix DEV**, `acct_1UfdgzLRlPFxqD3K`, est en mode test. Connect est accessible après validation du questionnaire par le titulaire. Aucune configuration de production SENYARA n'a été copiée à sa création. Aucun compte gardien, aucune session Checkout, aucune clé supplémentaire ni destination webhook n'a été créé dans ce lot. Aucun secret n'est ajouté au dépôt et rien n'est déployé sur Supabase.

## Contenu de ce premier lot

L'écran de garde annonce le futur paiement hébergé et retire les champs de carte factices. Son bouton reste désactivé. Le récapitulatif propriétaire ne présente plus un supplément Furrix hypothétique. Le récapitulatif gardien distingue commission et frais Stripe encore à définir.

`supabase/functions/_shared/sitting-payment-quote.ts` prépare un calcul serveur en centimes, avec arrondi entier de la commission. Il refuse une commission absente ou invalide, un autre propriétaire, une demande non acceptée ou déjà commencée et un montant invalide. Les pourcentages figurant dans les tests sont fictifs.

Ce module n'est pas encore appelé par une fonction déployable : il ne remplace ni l'autorisation en base, ni le verrouillage du calendrier, ni le contrôle bêta. Il ne crée aucun paiement et ne modifie aucun statut. Le montant restant après commission n'est pas présenté comme un net bancaire : les frais Stripe ne sont pas encore déduits.

## Raccordement restant

### Adaptateur Checkout de test (27 novembre 2026)

`supabase/functions/_shared/sitting-checkout.ts` prépare la création d'une session hébergée en paiement direct sur le compte connecté du gardien. Il est désormais raccordé au point d'entrée serveur décrit ci-dessous, qui reste verrouillé ; aucune interface ne le sollicite et aucun paiement n'est ouvert.

- Il exige une ouverture explicite, une clé `sk_test_…` et la plateforme Furrix DEV. La vérification de la plateforme se fait sans l'en-tête `Stripe-Account` ; seule la création de session porte cet en-tête, avec le compte du gardien.
- Le contrat d'entrée est une tentative **à persister dans une future table privée** : UUID, compte connecté, tarif et unités figés, commission explicitement configurée, début et fin de la fenêtre de paiement. Le module ne fournit pas ces contrôles d'accès ni cette persistance. Ne jamais exposer son entrée telle quelle à un client.
- La commission est recalculée en centimes par le calcul serveur existant. Aucune commission ni durée commerciale par défaut ; les valeurs des tests sont fictives. Le délai est borné par les limites techniques Stripe (30 minutes à 24 heures), et ne dépasse pas le début de la garde.
- L'identifiant de tentative détermine la clé `furrix-sitting-checkout-v1-…`. Un nouvel essai reprend exactement le même corps et la même expiration ; il ne prolonge pas le délai. À expiration ou après 23 heures, le module refuse une nouvelle création automatique. **La protection réelle contre les doubles paiements nécessitera encore la persistance et les verrous en base, puis le traitement des événements Stripe.**
- Une ligne facture le total du tarif convenu, sans supplément propriétaire ; `application_fee_amount` retient la commission. La devise EUR, l'absence de promotion et la désactivation du calcul automatique de taxes et de la conversion adaptative évitent un total variable. Le traitement fiscal commercial reste à définir avant ouverture.
- Carte demandée uniquement. La disponibilité d'Apple Pay et Google Pay reste à vérifier selon les appareils et la configuration Stripe ; aucun paiement opérateur n'est ajouté par ce module.
- Réponse contrôlée : session de test, mode paiement, montant, devise, référence de tentative et expiration identiques. Un lien ouvert doit utiliser HTTPS sur `checkout.stripe.com`, sans identifiant ni port. Une session déjà terminée ou expirée est renvoyée sans lien ; son état ne confirme aucune garde.
- Retours fixés côté serveur vers `#/garde?vue=mes-gardes`, avec `paiement=retour` ou `paiement=interrompu`. Ils ne prouvent pas un paiement et l'interface ne traite pas encore ces indicateurs.
- Aucun nom de propriétaire, e-mail, nom d'animal ou texte libre transmis dans les paramètres préparés. Aucun appel Stripe réel, aucune migration et aucun déploiement effectués.

Le registre ci-dessous prépare la réservation privée sous verrou. Son raccordement serveur est décrit dans la section suivante. Les événements Connect signés et dédupliqués, la confirmation atomique de garde, l'annulation/remboursement et l'ouverture du navigateur sur les trois plateformes restent à réaliser. Tester le contrat avec Stripe avant toute activation.

### Registre privé des tentatives (27 novembre 2026)

Migration préparée : `20261201124622_sitting_payment_attempts.sql`. **Non appliquée à DEV.** Elle ajoute un socle serveur, raccordé dans le code au point d'entrée ci-dessous mais sans déploiement ni activation de Checkout.

- Une seule tentative par demande, y compris après expiration ou résultat incertain. Aucun remplacement automatique : il faudra un rapprochement explicite avec Stripe avant toute nouvelle tentative. La clé d'idempotence reste dérivée de son UUID par l'adaptateur.
- `prepare_sitting_checkout` est réservée au rôle serveur. Le futur point d'entrée doit authentifier le propriétaire, extraire son identifiant et son `session_id` du jeton vérifié, contrôler l'interrupteur, puis fournir la commission et la durée issues de la configuration serveur. Aucun de ces paramètres sensibles ne doit venir du corps client.
- La base revérifie la session dans `auth.sessions`, l'accès bêta des deux parties, les comptes ouverts, le propriétaire de la demande et de l'animal, les blocages, l'accord du gardien, ses jours, absences et sa capacité. La demande acceptée compte déjà dans sa capacité : elle n'est pas comptée deux fois. Le compte connecté doit appartenir à la liaison Furrix DEV du gardien. Ses capacités Stripe devront encore être relues par la fonction serveur avant de payer.
- Verrous : paire de comptes, calendrier du gardien, profils pour coordonner la suppression, demande puis tentative. Les tarifs et unités viennent de la demande acceptée, pas de l'offre courante. Total et commission en centimes sont figés avec les secondes Unix de préparation/expiration. Un changement de configuration ne modifie pas une tentative existante.
- Un bail technique de deux minutes sérialise les préparations. Après une coupure, une reprise conserve le même UUID et le même corps Stripe. La libération exige le jeton du bail concerné ; un ancien appel ne libère pas son remplaçant. Ce bail n'est pas le délai commercial de paiement, qui reste à décider.
- `attach_sitting_checkout` conserve seulement un identifiant `cs_test_…`, jamais une URL. Le même résultat est rejouable après expiration du bail, un autre identifiant est refusé. Cette écriture n'atteste **pas** un paiement et ne confirme aucune garde.
- Table protégée par RLS, sans politique client ni accès `anon`/`authenticated`. Le rôle serveur peut la lire ; ses écritures passent par les trois fonctions internes. Aucun secret, nom, message ou lien Stripe n'est stocké dans ce registre.
- Garde-fou conservateur : toute modification ou suppression d'une demande ayant une tentative est refusée. Cela inclut retrait, refus, expiration automatique et confirmation. La suppression des comptes concernés est également bloquée, avec un motif « paiement » dans Mon compte. **Ce n'est pas encore le parcours d'annulation définitif** : il faudra raccorder expiration Stripe, événements signés, rapprochement et remboursement, puis remplacer ce garde-fou. Ne pas activer les paiements avant ce raccordement.
- Tests sur une base locale jetable, sans appel Stripe. Trois scénarios supplémentaires sur un vrai PostgreSQL local provoquent une attente de verrou entre deux connexions : double préparation, retrait avant préparation, préparation avant retrait. Ils vérifient les deux ordres possibles sans se fier au seul timing. Les conseillers de la base distante ne sont pas exécutés : la migration n'y est pas appliquée.

Pour une future application sur DEV : revue de la migration seule, puis contrôle des privilèges, RLS et fonctions ; toujours aucun `db push` en raison de l'écart d'historique déjà consigné. Ce lot ne requiert ni déploiement Edge ni nouvelle APK.

Validation locale de ce lot : 183 tests SQL réussis (dont 11 pour ce registre), 29 tests de concurrence PostgreSQL réussis (dont 3 nouveaux scénarios), 454 tests applicatifs réussis, contrôle TypeScript et compilation web réussis. Aucun appel au service de paiement ni modification distante.

### Point d'entrée serveur Checkout (27 novembre 2026)

`supabase/functions/sitting-checkout/index.ts` raccorde le registre et l'adaptateur de test. La fonction n'est pas déployée ; aucune nouvelle migration n'est ajoutée par ce raccordement.

- Contrat client : `POST {"request_id":"UUID de la demande"}`, avec un jeton Bearer. Tout champ supplémentaire (prix, compte, commission, URL…) est refusé. Le corps est limité à 1 024 octets pendant la lecture du flux, même sans `Content-Length` fiable.
- Le jeton est vérifié auprès de Supabase Auth par `getUser(token)` **avant** toute extraction de ses déclarations. Son `sub` doit correspondre à l'utilisateur vérifié, son rôle doit être `authenticated` et son `session_id` un UUID. La base vérifie ensuite que cette session existe toujours et appartient au propriétaire. Aucun identifiant fourni dans le corps ne choisit le propriétaire.
- Le serveur vérifie la plateforme Stripe avant de préparer la tentative, puis appelle `prepare_sitting_checkout` avec l'identité vérifiée et la configuration commerciale du serveur. Il relit les capacités du compte gardien (`card_payments` et versements) chez Stripe avant de demander Checkout. Les montants et le compte destinataire restent ceux du registre.
- L'adaptateur reprend le corps figé et sa clé d'idempotence. Le résultat doit correspondre à la session déjà enregistrée, s'il y en a une. `attach_sitting_checkout` doit réussir avant de remettre un lien au navigateur ; sinon la réponse est indisponible et le prochain essai conserve la tentative. Le bail est libéré dans `finally`, sans supprimer le registre ; une libération échouée laisse son expiration technique jouer.
- `200 checkout_ready` fournit uniquement le lien temporaire HTTPS vers `checkout.stripe.com`. `409 reconciliation_required` ne fournit aucun lien pour une session terminée ou expirée et **ne signifie jamais « payé »**. Les autres états sont `unauthorized` (401), `invalid` (400), `forbidden` (403), `busy`, `request_unavailable`, `onboarding_required` (409) et `unavailable` (503). Toutes les réponses portent `Cache-Control: no-store`. Les messages bruts de Stripe et de la base ne sont ni renvoyés ni journalisés.
- Authentification de passerelle conservée : `verify_jwt=true`. Pas de client Stripe côté navigateur, pas de nouveau secret ou de nouvelle dépendance.
- **Verrou d'ouverture supplémentaire dans le code :** `PAYMENT_LIFECYCLE_READY=false` dans `readiness.ts`. Même avec `FURRIX_STRIPE_CHECKOUT_ENABLED=true`, ce point d'entrée répond 503 avant Auth, la base et Stripe. Ce verrou ne pourra être levé que dans un lot revu raccordant les événements signés, la confirmation, l'annulation et le rapprochement.
- Configuration future nécessaire, sans valeur par défaut : `FURRIX_SITTING_COMMISSION_BPS` et `FURRIX_SITTING_PAYMENT_WINDOW_SECONDS` ; clé sandbox existante `STRIPE_FURRIX_TEST_SECRET_KEY` et projet Furrix DEV uniquement. La durée doit laisser une marge pour créer la session Stripe avant sa limite technique minimale de 30 minutes. Commission, durée commerciale et règles d'annulation restent à décider avant activation.
- Aucun appel réel à Stripe, aucune activation, aucune écriture distante, aucun parcours web/mobile ouvert. Le paiement reste à tester de bout en bout après le raccordement complet.

Contrôles de ce raccordement : 491 tests applicatifs réussis, dont 37 nouveaux tests du serveur (interrupteur, identité vérifiée, corps borné, champs refusés, capacités du gardien, enregistrement avant retour, erreurs, reprise et libération du bail), contrôle TypeScript, compilation web, `deno check` et lint de la nouvelle fonction réussis. Le registre SQL est inchangé ; ses tests n'ont pas été relancés pour ce lot.

Référence Auth : [validation serveur par getUser](https://supabase.com/docs/reference/javascript/auth-getuser).

### Événements de paiement vérifiés (30 novembre 2026)

Migration préparée : `20261201124638_sitting_payment_events.sql`. Fonction préparée : `sitting-payment-events`. **Ni migration appliquée, ni fonction déployée, ni destination créée chez Stripe.** Le verrou `PAYMENT_LIFECYCLE_READY=false` de Checkout reste en place.

- Le SDK officiel Stripe **23.2.0**, version figée uniquement côté serveur, vérifie la signature `Stripe-Signature` sur le corps brut. Tolérance standard de cinq minutes pour la livraison signée ; les événements anciens restent rejouables avec une nouvelle signature de livraison. Le corps est borné à 256 Kio, sans journalisation de son contenu. Trois tests cryptographiques locaux couvrent UTF-8 et retours à la ligne, altération, livraison ancienne et plusieurs signatures v1 lors d'une rotation.
- Ce webhook ne reçoit pas de JWT Supabase : **seule cette nouvelle fonction** utilise `verify_jwt=false`, en contrepartie de la signature obligatoire. Les routes Checkout et inscription conservent leurs vérifications JWT. L'interrupteur `FURRIX_STRIPE_PAYMENT_EVENTS_ENABLED` est fermé par défaut ; même ouvert, il exige le projet Furrix DEV, une clé `sk_test_…` et un secret de signature `STRIPE_FURRIX_PAYMENT_EVENTS_SECRET` au format `whsec_…`. Aucune valeur de secret n'est ajoutée au dépôt.
- La future destination doit recevoir les **événements v1 à contenu complet (snapshot) des comptes connectés** : `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.expired`, `checkout.session.async_payment_failed`. Ce n'est pas un gestionnaire de notifications légères Accounts v2. Ce choix reste à vérifier dans le sandbox lors de la recette réelle.
- Après vérification de signature, le serveur vérifie la plateforme puis relit la session Checkout, avec `payment_intent.latest_charge` développé, sur le compte Connect fourni par l'événement signé. Version API figée `2026-11-18.endive`. L'état présent chez Stripe est relu pour résister aux arrivées dans le désordre. Les paiements hors Furrix, sans sa métadonnée, sont ignorés ; le mode réel et les autres familles d'événements sont acquittés sans écriture.
- Une confirmation exige **à la fois** un événement signé de succès dont la session était déjà `complete`/`paid`, une relecture encore `complete`/`paid` et un PaymentIntent `succeeded`. Un ancien événement `unpaid` ne fournit pas une date de paiement si la session est devenue payée entre-temps. Compte connecté, session, référence, métadonnées, EUR, montant total/reçu, commission, mode test et expiration doivent correspondre au registre privé.
- L'encaissement associé doit être réussi, payé, capturé intégralement, sans remboursement même partiel ni contestation, et lié au même PaymentIntent avec les mêmes montant et devise. Une preuve absente ou incohérente interdit une nouvelle confirmation. Le suivi des remboursements ou litiges survenant **après** confirmation reste un lot ultérieur ; aucun événement `charge.refunded` ou de litige n'est traité ici.
- `record_sitting_payment` est réservée au rôle serveur. Elle prend les verrous de paire, calendrier, profils, demande et tentative, puis revérifie les données figées et la disponibilité actuelle (capacité, jours, absences), l'accès des participants, l'animal et la liaison Stripe. Si le délai est dépassé, si la garde a commencé, si une incohérence est détectée ou si les conditions ont changé, l'état devient `review` : **aucune réservation promise et aucun remboursement automatique**. Une anomalie déjà signalée ne se résout pas automatiquement sur un autre événement.
- Le registre `sitting_payment_events` conserve seulement identifiant d'événement, tentative, compte, type, résultat et date de réception. RLS active, aucun accès client, lecture serveur seulement ; écritures via la fonction interne. Aucun payload brut, lien, nom, e-mail ou coordonnée bancaire conservé.
- La session doit déjà avoir été enregistrée après notre propre appel Checkout. Si la notification arrive avant cet enregistrement, elle reçoit 503 et sera réessayée : les métadonnées seules ne permettent pas le rattachement, car le compte complet du gardien peut créer d'autres sessions. Une réponse Checkout perdue doit être récupérée par sa clé de rejeu ; le rapprochement des cas sans réponse avant expiration reste à raccorder avant ouverture.
- Le premier succès enregistre le PaymentIntent, marque la tentative payée et confirme la demande **dans la même transaction**. Le déclencheur n'autorise que cette transition exacte ; aucun retour navigateur ne confirme une garde. La clé unique du PaymentIntent empêche sa réutilisation pour une autre garde.
- Un événement rejoué retourne `duplicate`. Deux événements du même paiement ne refont pas la confirmation. Une livraison ancienne ne fait pas repasser une garde payée en attente ou expirée. En cas d'erreur de base, tout est annulé et le webhook répond 503 pour permettre un nouvel essai ; il n'acquitte qu'après enregistrement.
- Une expiration ou un échec sans paiement est enregistré sans confirmer la garde. Le garde-fou actuel continue de bloquer les modifications de la demande, **y compris son annulation après confirmation**, tant que l'expiration, le rapprochement et les remboursements coordonnés ne sont pas raccordés. Ce lot n'ouvre pas le parcours de paiement.

Avant tout déploiement : revoir et appliquer les seules migrations de paiement nécessaires (jamais `db push`), contrôler les privilèges et RLS, configurer la destination et son secret directement dans les tableaux de bord, puis faire la recette sandbox après accord. Tester notamment le montant de commission réellement renvoyé par Stripe, les livraisons Connect et le retour avant/après événement. L'accès public à un suivi des paiements et l'outil de traitement des cas `review` restent à réaliser avant ouverture.

Validation locale de ce lot : 520 tests applicatifs réussis (dont 29 nouveaux), 207 tests SQL réussis (dont 24 nouveaux avec le test parent), 32 tests PostgreSQL de concurrence réussis (dont trois nouveaux scénarios), contrôle TypeScript et compilation web réussis. La fonction passe aussi `deno check` et le lint ; ses trois tests cryptographiques avec le SDK officiel passent sans permission réseau. Commande pour ces derniers : `npx --yes deno@2.9.6 test --node-modules-dir=none --no-lock supabase/functions/sitting-payment-events/signature.test.ts`. Les appels API de paiement sont simulés : aucune recette Stripe réelle dans ce lot.

Sources : [confirmation Checkout](https://docs.stripe.com/checkout/fulfillment), [gestion et signatures des événements](https://docs.stripe.com/events/manage-webhook-endpoints), [portée Connect v1 même pour un compte v2](https://docs.stripe.com/connect/webhooks?accounts-namespace=v1), [SDK officiel Stripe](https://github.com/stripe/stripe-node), [objet PaymentIntent](https://docs.stripe.com/api/payment_intents/object), [encaissement et remboursements](https://docs.stripe.com/api/charges/object).

### Préparation de l'expiration avant retrait (30 novembre 2026)

`supabase/functions/_shared/sitting-checkout-expiry.ts` prépare l'arrêt d'une session Checkout de test non payée. Il est désormais raccordé au serveur d'annulation décrit ci-dessous, qui reste verrouillé ; aucune interface ne le sollicite. Aucune opération Stripe réelle n'a été exécutée pendant sa préparation.

- L'appelant futur devra authentifier la personne, vérifier son droit de retrait/refus, verrouiller et conserver la demande d'annulation en base, puis fournir la tentative et l'identifiant de session déjà enregistrés. Aucune recherche par les seules métadonnées, aucune création de session et aucune donnée sensible fournie par le client. Une session inconnue exige un rapprochement.
- Avant toute mutation : ouverture explicite du module, clé de test, plateforme Furrix DEV, compte connecté, identifiant de session, références, métadonnées, devise, montant et éventuel PaymentIntent cohérents avec le tarif et la commission figés. Les sessions récupérables et les moyens autres que la carte sont laissés au rapprochement, sans expiration automatique.
- Un paiement reçu ou une autorisation capturable retourne `payment_detected`, sans mutation. Un paiement en traitement, en authentification ou en confirmation retourne `in_progress`. Une charge non développée ou dont l'absence d'encaissement est incertaine impose `reconciliation_required`. Aucun appel de remboursement ou d'annulation directe de PaymentIntent.
- Seule une session ouverte non payée, sans PaymentIntent ou avec un PaymentIntent attendant un moyen de paiement, peut recevoir `POST /v1/checkout/sessions/{id}/expire`. La requête vise le compte du gardien, avec une clé d'idempotence stable par tentative/session. Cette expiration Stripe n'est pas un changement de statut de la garde.
- Même après un succès HTTP ou une réponse perdue, le serveur relit la session et son paiement avant de conclure. `expired` exige une session expirée non payée et aucun PaymentIntent, ou un PaymentIntent annulé sans fonds reçus/capturables ni charge encaissée. Une session déjà expirée est relue sans nouvelle mutation. Si l'état reste ouvert ou devient incertain après le POST, aucun succès d'annulation n'est annoncé.
- Le résultat ne contient ni URL, ni clé, ni données personnelles. Aucun journal brut ; les erreurs de transport sont remplacées par un code neutre. Le contrat est testé avec des réponses simulées, pas avec un vrai compte Stripe.

**Raccordement restant :** enregistrer l'intention de retrait/refus sous verrou, empêcher une nouvelle ouverture Checkout pendant son traitement, coordonner expiration, événements et statut métier, reprendre après coupure et traiter les paiements déjà engagés. Les règles de remboursement, commission et délais commerciaux restent à décider. Le verrou d'ouverture de Checkout et les garde-fous existants restent inchangés ; aucune annulation payée n'est ouverte par ce module.

Validation locale : 555 tests applicatifs réussis, dont 35 nouveaux scénarios d'expiration ; contrôle TypeScript, compilation web, contrôle et lint Deno réussis. Le SQL, les routes déployables et les projets natifs ne changent pas ; leurs recettes n'ont pas été relancées. Aucun appel Stripe réel.

Références : [expiration d'une session](https://docs.stripe.com/api/checkout/sessions/expire), [conditions d'annulation du PaymentIntent associé](https://docs.stripe.com/api/payment_intents/cancel), [états et récupération d'une session](https://docs.stripe.com/api/checkout/sessions/object).

### Coordination en base du retrait/refus non payé (30 novembre 2026)

Migration préparée : `20261201124644_sitting_checkout_cancellations.sql`. **Non appliquée à DEV.** Elle prépare le registre et les fonctions de coordination, désormais raccordés au serveur d'annulation décrit ci-dessous. Le raccordement client est décrit plus bas ; les paiements restent verrouillés.

- Le propriétaire peut préparer `withdraw`, le gardien `decline`, uniquement sur une demande acceptée ayant une tentative non payée. L'identité et le `session_id` doivent venir d'un jeton vérifié par la future fonction Edge ; la base vérifie aussi la session courante, son titulaire, son accès et son compte ouvert. Les fonctions sont réservées au rôle serveur. Une garde déjà payée ne passe pas par ce parcours.
- `prepare_sitting_checkout_cancellation` conserve une intention unique par tentative : auteur, action, résultat, date et jeton de bail. Les verrous de paire, calendrier, profils, demande et tentative coordonnent création Checkout, retrait et événements Stripe. Un Checkout encore sous bail doit terminer ou laisser son bail expirer avant la réservation du retrait. Le bail de coordination est technique (deux minutes), pas une règle commerciale.
- Dès l'intention enregistrée, les nouvelles prises de bail Checkout sont refusées. Un ancien appel qui revient après son bail ne peut pas non plus terminer `attach_sitting_checkout` et remettre son lien au navigateur. Une réponse de création incertaine sans session rattachée reste à rapprocher ; aucune recherche ou création automatique de remplacement.
- Après expiration relue chez Stripe par le module précédent, `finish_sitting_checkout_cancellation(...,'expired')` vérifie le jeton courant et l'état non payé, marque la tentative expirée et passe la garde à `withdrawn` ou `declined` **dans une seule transaction**. Le résultat doit provenir du module exécuté côté serveur, jamais d'un statut fourni par le client ou d'une redirection. L'historique est conservé et les notifications métier existantes suivent la transition. Sans session enregistrée, aucun retrait automatique n'est possible.
- Reprise : même intention, même tentative, même session ; un ancien jeton ne termine ni ne libère le nouveau bail. Une fin rejouée retrouve `done` sans répéter la modification. Si la transaction métier échoue, les deux registres et la garde restent dans l'état précédent.
- Un résultat `payment_detected`, `in_progress` ou `reconciliation_required` bloque le traitement en `review`, sans retrait, confirmation ou remboursement automatique. Le traitement des cas incertains reste à construire avant ouverture ; il n'y a pas de relance automatique d'un cas déjà signalé.
- Le récepteur public conserve le nom `record_sitting_payment`. Son cœur, renommé `record_sitting_payment_core`, devient inaccessible même à `service_role` en appel direct ; seul le wrapper privilégié l'appelle. Le wrapper garde le même ordre de verrous et toutes les validations existantes. Si un événement payé arrive après réservation du retrait, il enregistre le cas pour vérification au lieu de confirmer la garde. Un paiement confirmé avant la réservation interdit le retrait non payé. Aucun comportement de remboursement ajouté.
- Le registre `sitting_checkout_cancellations` a sa RLS active, sans lecture ou écriture client ; le serveur peut le lire mais écrit exclusivement par les fonctions. Aucun lien Stripe, secret ou texte libre enregistré. Les restrictions de suppression de compte et d'historique des paiements restent en vigueur.

Le raccordement serveur est décrit ci-dessous. **Suite nécessaire :** relier les actions du propriétaire/gardien, exposer un suivi compréhensible, reprendre les créations incertaines et les cas `review`, définir et raccorder les annulations après paiement et remboursements. Aucune migration distante, aucun déploiement ou essai Stripe réel dans ce lot.

Validation locale : 221 tests SQL réussis (dont 14 nouveaux avec le parent), 38 tests de concurrence PostgreSQL réussis (dont six nouveaux scénarios), 555 tests applicatifs réussis, contrôle TypeScript et compilation web réussis. Les tests vérifient aussi les notifications de retrait/refus, leur destinataire et l'absence de doublon lors d'un rejeu. Aucun test sur appareil ni appel Stripe réel dans ce lot.

### Serveur de retrait/refus avec tentative de paiement (30 novembre 2026)

`sitting-checkout-cancellation` raccorde la coordination SQL au module d'expiration. **Fonction non déployée, aucun changement de base dans ce lot.** Les actions habituelles sans tentative de paiement restent sur leur parcours existant ; les boutons sont désormais raccordés dans le code client décrit ci-dessous.

- Contrat client strict : `POST {"request_id":"UUID de la demande","action":"withdraw"}` ou `decline`, avec un jeton Bearer. Corps borné à 1 024 octets pendant la lecture. Aucun auteur, jeton de bail, identifiant Stripe ou résultat d'expiration accepté du client.
- JWT vérifié auprès de Supabase Auth avant toute extraction de ses déclarations. L'extraction stricte du sujet, du rôle et du `session_id` est partagée avec Checkout dans `_shared/verified-session.ts`, sans changer ses règles. La base conserve la vérification de la session courante et du droit d'action. Le serveur contrôle aussi que la tentative renvoyée correspond au propriétaire ou au gardien suivant l'action.
- Ordre du traitement : réserver l'intention et son bail par `prepare_sitting_checkout_cancellation`, exécuter l'expiration avec la seule session conservée en base, puis transmettre **le résultat du module serveur** à `finish_sitting_checkout_cancellation`. Le statut d'expiration seul n'est jamais présenté comme un retrait réussi : la base doit confirmer `done`.
- Une intention déjà `done` ou `review` ne rappelle pas Stripe. En cas d'erreur réseau, le serveur n'efface ni l'intention ni la tentative ; il libère seulement le jeton qu'il a reçu. Si la fin a été enregistrée mais sa réponse perdue, un nouvel essai retrouve `done`. Un ancien jeton renvoie `retry_required`, sans succès local supposé.
- États : `done` (200), `review` ou `retry_required` (409), refus contrôlés `forbidden` (403), `busy` et `request_unavailable` (409), `unauthorized` (401), `invalid` (400), `unavailable` (503). Toutes les réponses ont `Cache-Control: no-store` et ne contiennent qu'un statut, sans URL ni détails Stripe/base. Aucune erreur brute journalisée.
- La passerelle garde `verify_jwt=true`. L'interrupteur dédié `FURRIX_STRIPE_CHECKOUT_CANCELLATION_ENABLED` est indépendant de celui des nouvelles créations : fermer Checkout ne doit pas empêcher d'arrêter une ancienne session. Il reste soumis au verrou de code `PAYMENT_LIFECYCLE_READY=false`, au projet DEV et à la clé de test. Aucune variable ne suffit actuellement à ouvrir ce parcours.
- Aucun remboursement, annulation de garde payée, délai commercial ou commission par défaut ajouté. Le raccordement des boutons et le suivi client sont décrits ci-dessous. Il reste à traiter les cas manuels, puis faire la recette Stripe réelle. Les migrations précédentes restent à appliquer séparément après accord ; jamais `db push`.

Validation locale du raccordement : 589 tests applicatifs réussis, dont 34 nouveaux tests de ce serveur et les tests existants de Checkout avec la vérification de session partagée. Contrôle TypeScript, compilation web, `deno check` des deux points d'entrée et lint des fichiers modifiés réussis. Le SQL est inchangé, ses suites n'ont pas été relancées pour ce lot. Aucun appel Stripe réel ni essai sur appareil.

Références : [paiements directs avec Checkout](https://docs.stripe.com/connect/direct-charges?platform=web&ui=stripe-hosted), [création de session](https://docs.stripe.com/api/checkout/sessions/create), [idempotence Stripe](https://docs.stripe.com/api/idempotent_requests).

1. Créer et relier les comptes gardiens via Accounts v2, avec responsabilités et capacités vérifiées ; reprendre l'inscription interrompue sans créer de doublon. Vérifier les exigences de Stripe pour les gardiens particuliers avant les paiements réels.
2. Ajouter les tables privées et fonctions serveur de paiement. Lire le tarif figé sur la demande en base, sous les mêmes verrous de paire et de calendrier que les gardes. Revérifier identité, accès bêta, compte gardien, capacité et dates. Le client ne fournit ni prix, ni commission, ni compte destinataire.
3. Créer Checkout sur le compte connecté avec une clé d'idempotence persistée. Une réponse réseau perdue doit retrouver la même session. Réserver une durée de paiement explicite et coordonner l'expiration avec retrait/refus/annulation.
4. Recevoir les événements signés des comptes connectés. Vérifier compte, mode test, session, devise, montant et état payé. Dédupliquer les événements et accepter leur arrivée désordonnée. Un retour navigateur ne confirme jamais une garde. Si un paiement arrive après annulation ou expiration, ne pas confirmer automatiquement : prévoir le remboursement et son suivi.
5. Raccorder le navigateur sécurisé Android/iOS et un retour contrôlé vers Furrix. Vérifier les liens sur appareil, la fermeture du navigateur et la reprise après fermeture de l'application.
6. Adapter l'annulation, le retrait d'animal et la suppression de compte aux paiements/remboursements/litiges en attente. Ne pas effacer les références nécessaires au rapprochement financier.

Avant l'activation, décider commission, prise en charge des frais Stripe, conditions de remboursement, remboursement de la commission, délais de paiement et de versement. Les paramètres du compte connecté doivent correspondre à ces décisions. Le seul choix « paiement direct » ne garantit pas à lui seul toutes les responsabilités de la plateforme.

## Vérification

Vitest : 331/331, dont six tests du calcul serveur ; tests existants de l'écran désactivé adaptés. Contrôle des types et compilation web réussis. La compilation conserve un avertissement antérieur de clé `transition` dupliquée dans l'ancien prototype `src/Furrix.jsx`. Aucun test Stripe de bout en bout, aucun paiement, aucune migration ni compilation native dans ce lot. La recette devra couvrir paiement réussi/refusé/3D Secure, double clic, événement dupliqué, annulation concurrente, expiration, reprise réseau et remboursement.

## Lot suivant : inscription Stripe des gardiens (préparation serveur)

La fonction `sitter-stripe-onboarding` est ajoutée, désactivée par défaut. Elle accepte uniquement `POST` avec `action: status` ou `action: start` et le JWT du gardien. Elle vérifie l'identité auprès d'Auth, puis le profil de gardien, l'accès bêta, l'absence de suppression demandée et l'existence de la session Auth. Le client ne choisit ni le compte Stripe ni les URL de retour.

La migration `20261125135930_sitter_stripe_onboarding.sql` (créée sous `20261125105925`, renommée à la version enregistrée sur DEV) conserve une liaison privée par gardien. Une clé permanente rend les nouveaux essais idempotents. Un bail de deux minutes empêche les appels simultanés de préparer deux inscriptions ; une temporisation de trente secondes limite la création de liens. Une création sans compte confirmé après vingt-trois heures est bloquée pour rapprochement manuel, sans nouvelle clé automatique. Le compte est conservé avant la création d'un lien ; un échec du lien ne relance donc pas sa création.

L'adaptateur est limité à une clé `sk_test_` et au compte plateforme `acct_1UfdgzLRlPFxqD3K`. Accounts v2 utilise la version `2026-11-18.endive`. Les comptes de test sont créés en France, avec le tableau de bord complet (initialement Express, voir la décision du 25 novembre), frais Stripe prélevés au gardien et responsabilité des soldes négatifs de son compte attribuée à Stripe. Ce choix de test ne vaut pas activation commerciale. Aucune adresse e-mail, pièce d'identité ni coordonnée bancaire n'est préremplie ; le gardien les renseigne chez Stripe. Le statut « prêt » exige les capacités de paiement et de versement lues chez Stripe. Il ne confirme aucune réservation.

Les liens temporaires ne sont ni stockés ni envoyés par e-mail. La réponse interdit leur mise en cache. Seuls les hôtes exacts `connect.stripe.com` et `accounts.stripe.com` en HTTPS sont acceptés. Le retour et le renouvellement conduisent vers le profil gardien de `furrix.fr` ; il faudra un bouton explicite pour reprendre, sans création automatique au retour.

Tant que la clôture Stripe n'est pas raccordée, une liaison, même incertaine, bloque la suppression du compte Furrix. Le motif « Compte de paiement à clôturer avec l’équipe » est visible dans Mon compte ; un déclencheur protège aussi l'appel serveur. Le retour arrière `supabase/operations/rollback_sitter_stripe_onboarding.sql` refuse de supprimer une liaison existante. Avant de l'exécuter, désactiver la fonction et attendre la fin de ses appels.

Pour activer ultérieurement sur DEV : revue et application de la migration, configuration de `STRIPE_FURRIX_TEST_SECRET_KEY`, déploiement avec vérification JWT puis `FURRIX_STRIPE_ONBOARDING_ENABLED=true`. Ne pas placer cette clé dans une variable `VITE_`. Aucun de ces changements distants n'est effectué dans ce lot.

Restent à faire : bouton et ouverture du navigateur sécurisé dans le profil gardien, retour mobile, essais réels du contrat Accounts v2 et de la configuration Connect dans le sandbox, gestion de clôture, Checkout et événements de paiement. Les appels Stripe sont simulés dans les tests ; les tests SQL utilisent PGlite et ne prouvent pas la concurrence entre plusieurs sessions PostgreSQL. Aucun compte Stripe n'est créé et aucune migration n'est appliquée sur DEV.

Vérifications exécutées sur ce lot : 341/341 tests Vitest (dont dix nouveaux tests serveur), 158/158 tests SQL PGlite, contrôle TypeScript, compilation web et `deno check` de la fonction Edge. Le scénario SQL exerce les droits, le bail, la clé conservée, la session révoquée, le blocage de suppression et le retour arrière/réapplication. L'avertissement antérieur de clé `transition` dupliquée dans `src/Furrix.jsx` reste présent à la compilation.

## Documentation Stripe consultée pour l'inscription

- [Inscription hébergée, Accounts v2](https://docs.stripe.com/connect/hosted-onboarding?accounts-namespace=v2&locale=en-GB)
- [Création de lien temporaire](https://docs.stripe.com/api/v2/core/account-links/create)

- [Paiements directs avec Checkout](https://docs.stripe.com/connect/direct-charges.md?platform=web&ui=stripe-hosted)
- [Comptes Connect et Accounts v2](https://docs.stripe.com/connect/accounts-v2)
- [Checkout hébergé](https://docs.stripe.com/payments/checkout)

## Lot suivant : inscription Stripe dans le profil gardien (web, Android, iOS)

Le profil gardien (`#/garde?vue=profil`, une fois le profil publié) affiche une carte « Versements ». Elle lit l'état réel avec `action: status` à l'ouverture et propose une action explicite : « Commencer l’inscription Stripe », « Reprendre l’inscription Stripe » ou « Compléter chez Stripe » selon l'état `not_started`, `incomplete` ou `pending`. L'état `ready` n'affiche plus d'action. Aucune création n'a lieu sans ce clic, ni au retour de Stripe. Le client réutilise uniquement `sitter-stripe-onboarding` (`src/sitting/payouts.ts`) et n'envoie que l'action.

Messages distincts : service désactivé ou indisponible (503, fonction absente), préparation déjà en cours (`busy`), vérification par l'équipe (`reconciliation_required`, sans bouton de relance), accès refusé, session expirée et absence de réseau. Le lien reçu est revérifié côté client (HTTPS, `connect.stripe.com` ou `accounts.stripe.com`, sans identifiant ni port) puis remis directement au navigateur. Il n'est conservé ni dans l'état de l'écran, ni dans les brouillons, ni dans `sessionStorage`/`localStorage`.

Ouverture (`src/platform/secureBrowser.ts`) : Stripe n'accepte pas l'inscription hébergée dans une WebView embarquée. Sur iOS et Android, `@capacitor/browser` **8.0.5** (version figée, compatible Capacitor 8) ouvre SFSafariViewController ou Chrome Custom Tabs ; la fermeture déclenche une relecture de l'état. Une seule écoute de fermeture existe à la fois : fermer puis rouvrir Stripe, ou le rouvrir sans fermeture signalée, retire l'écoute précédente ; chaque fermeture déclenche une seule relecture et le bouton n'attend que la préparation du lien, pas la fermeture du navigateur. Sur le web, Stripe remplace la page ; le retour recharge le profil et relit l'état, y compris depuis le cache arrière. Sur le web, le bouton est bloqué tant que le formulaire du profil a des modifications non enregistrées. Un retour de Stripe n'est jamais présenté comme une inscription terminée : seul l'état lu par le serveur compte.

Lecture de l'état (correction serveur) : la documentation Accounts v2 indique qu'un identifiant de compte v2 reste accepté par les points d'accès v1, avec une réponse au format v1, mais ne documente pas `charges_enabled`, `payouts_enabled` ni `details_submitted` pour ces comptes ; le suivi de l'inscription v2 passe par le statut de chaque capacité demandée. L'adaptateur lit donc `GET /v2/core/accounts/{id}?include[0]=configuration.merchant` (version `2026-11-18.endive`, inchangée). `ready` exige `configuration.merchant.capabilities.card_payments.status` **et** `configuration.merchant.capabilities.stripe_balance.payouts.status` à `active` ; une capacité absente n'est jamais considérée active. `pending` correspond à une de ces capacités à `pending` (vérification chez Stripe), sinon `incomplete`. Un compte renvoyé en mode réel est refusé. L'interface de la fonction (`status`, `start`, codes de réponse) ne change pas.

À tester dans le sandbox avant toute activation :

- la réponse réelle de `GET /v2/core/accounts/{id}` avec `include[0]=configuration.merchant` sur un compte créé par la fonction, et la valeur d'en-tête `Stripe-Version` acceptée (la documentation montre `2026-11-18.endive` et `2026-11-18.preview`) ;
- la présence de `stripe_balance.payouts` sans demande explicite : seule `card_payments` est demandée à la création ; les exemples Stripe montrent `stripe_balance.payouts` actif dans ce cas, sans que ce soit documenté comme règle. Si la capacité reste absente, le statut ne passera jamais à `ready` : il faudra alors la demander à la création, paramètre non vérifié ;
- les transitions `restricted` → `pending` → `active` au fil de l'inscription, et un lien expiré (`refresh_url`).

Limites connues :

- L'URL de retour serveur pointe vers `https://furrix.fr/#/garde?vue=profil`. Sans lien universel ni App Link pour `furrix.fr`, le retour mobile est manuel : le gardien voit cette page dans le navigateur sécurisé et doit le fermer pour revenir dans l'application. Le texte de la carte l'indique.
- Aucun appel Stripe réel, aucun essai sur appareil ou simulateur (Android ou iOS), aucune activation de la fonction ni migration appliquée dans ce lot. Aucune commission, aucun Checkout ni paiement n'est activé.
- Compilation Android : `gradlew assembleDebug` réussi (309 tâches) avec un JDK 21 portable Eclipse Temurin 21.0.13+9 placé dans `.mobile-tools/java21` (non versionné, empreinte SHA-256 de l'archive vérifiée auprès d'Adoptium, Java global inchangé). `capacitor.plugins.json` de l'APK contient `com.capacitorjs.plugins.browser.BrowserPlugin`. Cet APK de contrôle n'est pas un APK de recette : il embarque la compilation web par défaut, sans `.env.mobile.local` ni `google-services.json` (absents de ce poste), donc `npm run android:apk` n'a pas été utilisé. Il n'a été installé sur aucun appareil.
- Compilation iOS impossible sous Windows : `Package.swift` est seulement régénéré par `cap sync`.
- Fonction serveur : `deno check` réussi avec Deno 2.9.6 (paquet npm officiel installé localement dans `.mobile-tools/deno`). `deno fmt --check` est propre sur les fichiers versionnés. `deno lint` signale seulement `no-import-prefix` sur l'import `npm:@supabase/supabase-js` de `index.ts`, déjà présent avant ce lot.

Documentation consultée le 25 novembre 2026 : [inscription hébergée, Accounts v2](https://docs.stripe.com/connect/hosted-onboarding?accounts-namespace=v2) (navigateurs pris en charge, liens à usage unique, `refresh_url`/`return_url`, ne pas transmettre les liens hors de l'application), [création de lien](https://docs.stripe.com/api/v2/core/account-links/create), [suivi de l'inscription v2](https://docs.stripe.com/connect/track-account-onboarding?dashboard-or-api=api&accounts-namespace=v2), [plugin Browser de Capacitor](https://capacitorjs.com/docs/apis/browser).

## Préparation de la recette sandbox

Voir [Recette_Stripe_Inscription.md](Recette_Stripe_Inscription.md) : état DEV constaté en lecture seule, plan d'activation, scénarios et décision prise. Stripe refuse `dashboard: express` avec `fees_collector`/`losses_collector` à `stripe`. Il faut choisir entre le tableau de bord complet avec des responsabilités Stripe, et Express avec des responsabilités Furrix, avant de créer un compte de test.

**Décision du 25 novembre 2026 : option A.** Les comptes gardiens sont créés avec `dashboard: full`, `fees_collector: stripe` et `losses_collector: stripe`. Choix validé : tableau de bord complet, frais Stripe prélevés au gardien et responsabilité des soldes négatifs de son compte attribuée à Stripe, sous réserve des exigences de risque géré de Stripe. Le gardien dispose donc du tableau de bord Stripe complet et d'une relation tarifaire directe avec Stripe. Seul `card_payments` est demandé ; les versements accompagnent la configuration marchand. Ces paramètres sont définitifs pour chaque compte créé.

## Recette DEV du 25 novembre 2026 : première création refusée

Fenêtre ouverte sur `https://furrix.fr` avec un gardien de test aux données fictives.

- **E1 réussie** : la clé sandbox est valide et `verifyPlatform` confirme `acct_1UfdgzLRlPFxqD3K`.
- **E2 refusée par Stripe**, requête `req_v2iaos7C9yEPzyR8Z` à 14:32:22 UTC : `POST /v2/core/accounts` renvoie **400 `account_token_required`**, paramètre `display_name`.
  - Message de Stripe : les plateformes établies en France ne peuvent renseigner certaines informations d'identité d'un compte v2 à configuration marchand que par jeton de compte.
  - **Aucun compte n'a été créé chez Stripe.**
  - Côté Furrix : une réservation sans compte (`liaisons = 1`, `sans_compte = 1`), bail libéré.
- **Fenêtre refermée** : l'interrupteur est coupé, la fonction renvoie 503.

**Règle documentée** ([jetons de compte](https://docs.stripe.com/connect/account-tokens)) : pour une plateforme française, `display_name`, `contact_email`, `contact_phone` et tout `identity`, **sauf `identity.country`**, passent obligatoirement par un jeton de compte. `dashboard`, `defaults` et `configuration` restent envoyés directement.

**Correctif (branche `fix/stripe-account-token-fr`)** :
- La création n'envoie plus `display_name`. Le gardien saisit ces informations dans l'inscription hébergée par Stripe. Le test fige l'absence de `display_name`, `contact_email` et `contact_phone`, ainsi que `identity = { country: "fr" }`.
- La clé d'idempotence de création devient `furrix-sitter-v2-<clé permanente>`.
  - En v2, Stripe peut refuser (`409 idempotency_error`) une clé réutilisée avec d'autres paramètres, pendant jusqu'à 30 jours.
  - Le premier corps a été envoyé sous `furrix-sitter-<clé>`. Le préfixe versionné évite ce conflit tout en gardant une clé déterministe pour chaque gardien.
- Aucune migration n'est nécessaire.

**Risque restant, non vérifiable sans appel réel** : Stripe documente aussi `account_terms_of_service_not_accepted` (« Terms of service must be accepted before adding merchant configuration »). Pour une plateforme française, l'acceptation des conditions passe par le jeton de compte (`identity.attestations`). Si cette erreur apparaît au prochain essai, l'inscription demandera :
- un jeton de compte créé côté client avec la clé publiable ;
- ou une création en deux temps : configuration marchand ajoutée après l'inscription.

Ce changement d'architecture serait à décider séparément.

**Délai** : la réservation date du 25/11 à 14:32 UTC. Sans compte relié avant le **26/11 vers 13:32 UTC**, elle passe en rapprochement manuel et ne déclenche aucune nouvelle création automatique.

### Retrait et refus dans l’application (30 novembre 2026)

Le client conserve la RPC habituelle quand aucune tentative de paiement n’existe. La migration `20261201124735_sitting_cancellation_signal.sql` ajoute le code SQL explicite `P7101` : seul ce code, pour retirer ou refuser, déclenche `sitting-checkout-cancellation`. Aucun diagnostic à partir du texte d’une erreur. L’annulation d’une garde payée reste hors de ce parcours.

- Le client transmet uniquement la demande et l’action. Après `done`, il relit le suivi et exige le statut fermé attendu avant d’annoncer une réussite. Une réponse perdue ou une lecture incertaine affiche une invitation à actualiser, sans fermeture supposée.
- `list_my_sittings` expose seulement le résultat et l’action de coordination aux deux participants. Le registre reste privé ; aucun identifiant Stripe, lien, jeton de bail ou montant supplémentaire n’est exposé. Les restrictions d’accès et la projection des photos restent inchangées.
- Les états en cours et à vérifier persistent après rechargement et remplacent les actions normales. Actualiser ne fait qu’une lecture. Seul l’auteur du retrait/refus peut relancer un traitement réessayable ; un cas `review` n’offre pas de relance. Les textes n’affirment plus qu’aucun paiement n’a été engagé.
- Double clic bloqué, erreurs de connexion et d’accès distinguées, aucun stockage local de réponse Stripe. Les colonnes facultatives gardent la compatibilité avec le serveur précédent.

Validation locale : 621 tests applicatifs (dont 32 nouveaux), 221 tests SQL, 38 tests de concurrence PostgreSQL, contrôle TypeScript et compilation web réussis.

**Non appliqué et non déployé.** Aucun appel Stripe réel ni essai sur appareil dans ce lot. Les interrupteurs et le verrou de cycle de paiement restent fermés. Appliquer les migrations séparément après accord, jamais `db push`. Commission, durée commerciale et remboursements restent à définir.

### Deuxième essai du 25 novembre : compte créé, lien refusé

- **Après le correctif `display_name`** (PR #57, fonction redéployée en version 5), `POST /v2/core/accounts` réussit. Un compte de test est créé et relié au gardien de test : `liaisons = 1`, `comptes_relies = 1`, aucun doublon après deux essais.
- **Lecture de l'état** : `GET /v2/core/accounts/{id}?include[0]=configuration.merchant` fonctionne. La carte affiche « À compléter » (`incomplete`).
- **Création du lien refusée**, requête `req_v2TqXKNUM85sQD88Q`, 15:08:24 UTC : `POST /v2/core/account_links` renvoie **400 `invalid_fields`**, car `use_case.account_onboarding.configurations` est un champ inconnu (« Unknown field »).
- **Correctif (branche `fix/stripe-account-link-configurations`)** : le champ est retiré.
  - Le corps envoyé se limite à `type`, `collection_options.fields = eventually_due`, `return_url` et `refresh_url`, et le test fige exactement ce contenu.
  - Le lien ne porte pas de clé d'idempotence Furrix : un nouvel essai crée simplement un nouveau lien pour le même compte.

## Statut « Vérification en cours » et relecture après retour (suivi n° 1 de la recette)

La recette du 25 novembre a révélé un délai : juste après la fin de l'inscription, Stripe n'avait pas encore activé les capacités, et la carte restait sur « À compléter » jusqu'à un rechargement manuel.

**Serveur** : `stripe.ts` lit désormais `GET /v2/core/accounts/{id}?include[0]=configuration.merchant&include[1]=requirements`. Trois états :

- **`ready` (« Complète »)** : `card_payments` **et** `stripe_balance.payouts` sont `active`. Une capacité absente n'est jamais considérée active.
- **`pending` (« Vérification en cours »)** : il faut, ensemble,
  - des `requirements` lisibles ;
  - **aucune** exigence attendant le gardien maintenant (`awaiting_action_from` différent de `stripe`, avec `minimum_deadline.status` à `currently_due` ou `past_due`) ;
  - et, pour chaque capacité non active : présente, non `unsupported`, sans résolution `provide_info`, `contact_stripe` ni `no_resolution`.
  - Une exigence `eventually_due` n'est pas due maintenant.
- **`incomplete` (« À compléter »)** : tous les autres cas, y compris des exigences illisibles. Dans le doute, la carte ne promet pas une vérification.

**Client** : relecture automatique limitée après un retour de Stripe, à 3, 6, 12 puis 20 s (≈ 41 s au total), tant que l'état n'est pas « Complète ».

- **Fonctionnement** :
  - une seule lecture à la fois : la minuterie comme « Actualiser » ignorent un appel pendant qu'une lecture est en cours ;
  - arrêt dès « Complète », sur erreur et au démontage ;
  - au-delà, le message renvoie au bouton « Actualiser », désormais affiché dans tous les états sauf « Pas commencée ».
- **Détection du retour** :
  - mobile : la fermeture du navigateur sécurisé ;
  - web : une marque `furrix:stripe-onboarding-return` en `sessionStorage`. Elle ne contient qu'un horodatage, jamais le lien. Elle est consommée au retour et valable 30 minutes.
- **En « Vérification en cours »**, rien n'est attendu du gardien : la carte ne propose plus d'action d'inscription.

Non déployé : la fonction DEV reste en version 8 et l'interrupteur reste coupé. Ce comportement serveur n'a pas encore été observé sur un vrai compte Stripe.

### Diagnostic serveur des paiements à vérifier (1er décembre 2026)

`sittingCheckoutReview` prépare une inspection strictement en lecture, indépendante de l’expiration : une session ouverte reste ouverte. Le diagnostic utilise les mêmes vérifications de tentative, compte Connect, montant, devise, commission, métadonnées et état Stripe que le traitement d’expiration, sans dupliquer ces règles.

- Uniquement le sandbox Furrix, une clé `sk_test_` et une activation explicite de l’adaptateur. Cette activation interne ne change aucun interrupteur déployé. Aucun appel n’est effectué si l’adaptateur est fermé, la clé invalide ou la session inconnue.
- Session connue : `GET /v1/account`, puis lecture de cette seule session du gardien avec `payment_intent.latest_charge` développé. Aucun POST, aucune recherche de session par métadonnées, création, expiration, capture, remboursement ou écriture en base.
- Résultats : `open` (session encore ouverte), `expired` (session expirée avec absence d’encaissement établie), `payment_detected` (fonds, autorisation, remboursement ou litige détecté), `in_progress` (paiement non stabilisé), `reconciliation_required` (preuves insuffisantes). `payment_detected` ne signifie pas que la garde peut être confirmée ou qu’un remboursement est dû.
- Les identifiants, montants et paramètres viennent exclusivement de la tentative privée conservée en base par le futur appelant autorisé, jamais d’un formulaire client. L’adaptateur ne retourne qu’un statut, sans URL, objet Stripe, données personnelles ou secret. Une incohérence ou une panne ne produit pas un statut supposé réussi.
- Le résultat est une observation ponctuelle, pas une autorisation de modifier la garde : Stripe peut évoluer après sa lecture. Toute résolution nécessitera une nouvelle vérification et une transition coordonnée et auditée. Les cas `review` restent bloqués ; ils ne sont pas automatiquement remis en paiement ou clos.

**Portée : module préparatoire serveur uniquement.** Aucun outil administrateur, route publique, rôle opérateur ou procédure de résolution manuelle ajouté. Ces accès et transitions restent à construire avant ouverture, ainsi que les règles d’annulation après paiement/remboursement. Le comportement du serveur d’expiration existant reste couvert par ses 35 tests. Aucun appel Stripe réel, changement distant, déploiement ou activation des paiements dans ce lot. Le verrou `PAYMENT_LIFECYCLE_READY=false` reste en place. SQL inchangé.

Références : [lecture d’une session Checkout](https://docs.stripe.com/api/checkout/sessions/retrieve), [états Checkout](https://docs.stripe.com/api/checkout/sessions/object), [état et montants du PaymentIntent](https://docs.stripe.com/api/payment_intents/object).

Validation locale : 686 tests applicatifs réussis (dont 32 nouveaux de diagnostic), contrôle TypeScript et compilation web réussis. Vérification des types et lint Deno de l’adaptateur réussis. SQL inchangé : suites SQL et concurrence non relancées.

### Liste privée des dossiers de paiement à vérifier (1er décembre 2026)

Migration préparée : `20261201124740_sitting_payment_review_queue.sql`, non appliquée à DEV. Elle ajoute `list_sitting_payment_reviews`, une fonction de lecture réservée à `service_role`, exécutée avec les droits de son appelant (`security invoker`, `search_path` vide). Les clients anonymes et connectés n’ont aucun droit d’exécution. Aucun rôle administrateur déduit d’une adresse e-mail ou de métadonnées utilisateur.

La liste repère cinq situations : paiement ou annulation déjà en `review`, annulation interrompue hors bail actif, création sans session connue après dépassement du délai de paiement ou de 23 h, session connue dont le délai est dépassé, paiement `failed`/`expired` avec demande encore acceptée. Une annulation terminée n’est pas remise dans la liste comme paiement expiré à traiter. Les dossiers `review` restent visibles même pendant un bail, avec des indicateurs de traitement en cours.

La projection se limite aux références de tentative et de garde, états, action d’annulation, motif, dates techniques, présence d’une session et indicateurs de bail actif. Aucun nom, message, localisation, montant, identifiant Stripe, lien ou jeton de bail. Le diagnostic Stripe préparé précédemment n’est pas déclenché par cette liste : son futur appelant autorisé devra relire séparément la tentative privée et vérifier son état.

Pagination de 1 à 100 lignes (50 par défaut), ordre des plus anciennes préparations puis identifiant. Le curseur reprend les deux valeurs de la dernière ligne ; un curseur incomplet est refusé. Un index `(prepared_at,id)` soutient ce parcours. La liste est calculée depuis les registres existants : elle ne crée pas une file de travail persistante, ne prend aucun bail et ne distribue pas les dossiers entre opérateurs. Un dossier peut apparaître, évoluer ou disparaître entre deux pages : recommencer le parcours périodiquement et revérifier tout dossier avant intervention. Le script `supabase/checks/sitting-payment-reviews.sql` montre la première page dans une transaction en lecture seule.

**Aucune résolution automatique.** Ces motifs sont des indications de rapprochement, jamais une preuve d’encaissement ni une autorisation de fermeture, de remboursement ou de nouvelle création Checkout. Le parcours de résolution avec contrôle des droits et journalisation reste à construire avant ouverture des paiements. Aucune migration distante, aucun appel Stripe, déploiement ou activation dans ce lot ; aucun `db push`.

Validation locale : 230 tests SQL réussis (dont 9 nouveaux avec le parent), 38 tests de concurrence PostgreSQL, 686 tests applicatifs, contrôle TypeScript et compilation web réussis. Le script de consultation est exécuté par le test ; les trois registres restent identiques après lecture.

### Écran Checkout de recette web, Android et iOS (1er décembre 2026)

Le panneau propriétaire est désormais raccordé à `sitting-checkout`, avec ouverture via le navigateur sécurisé existant : même onglet web, Chrome Custom Tabs Android et SFSafariViewController iOS. Le client transmet uniquement `request_id`. Prix, commission, délai, compte gardien et résultat financier restent établis par le serveur. Le lien doit être HTTPS sur `checkout.stripe.com`, sans identifiants ni port non standard ; aucune réponse ou URL Stripe n’est enregistrée dans le stockage local, les brouillons ou l’état du suivi.

**Affichage fermé par défaut.** `VITE_SITTING_TEST_CHECKOUT=true`, compilé avec l’URL exacte du projet Furrix DEV, fait apparaître « Paiement de test » et « Recette Stripe : aucun argent réel ». C’est seulement un interrupteur d’affichage, jamais une autorisation financière. Sans ce choix explicite, le panneau habituel reste « Paiement bientôt disponible ». Aucun fichier local de configuration n’est modifié par ce lot. Le verrou serveur `PAYMENT_LIFECYCLE_READY=false` est inchangé.

- Préparation uniquement au clic, sans double appel au montage ou double clic. Une réponse arrivée après départ de l’écran n’ouvre pas le navigateur. Les écouteurs mobiles sont retirés au départ et avant réouverture.
- Refus pour une demande non acceptée, déjà payée, commencée, côté gardien ou en retrait/refus à vérifier. Le serveur conserve ses propres contrôles d’identité et d’autorisation.
- Retour mobile : relire la garde, y compris si la fermeture survient pendant l’ouverture. Retour web : le parcours recharge le suivi depuis la base. Aucun paramètre de retour URL ni fermeture du navigateur n’annonce un paiement réussi. Une vérification manuelle reste disponible si l’événement Stripe arrive après le retour.
- Le statut canonique relu met à jour le parcours : seule une garde `confirmed` en base affiche la réservation confirmée. Un suivi encore `accepted` ne promet ni absence d’encaissement ni réussite.
- Erreurs distinctes pour session expirée, accès refusé, préparation en cours, inscription gardien incomplète, demande indisponible, rapprochement nécessaire, réseau, service fermé et ouverture du navigateur. Les cas à rapprocher n’offrent pas de relance de paiement. Actualiser le suivi ne fait qu’une lecture ; aucun paiement ni expiration.

**Autorisation de recette donnée le 1er décembre :** paiements Stripe test uniquement, commission fictive explicitement validée de 12,5 % (`1250` points de base), délai fictif d’une heure (`3600` secondes). Ces valeurs ne sont pas des paramètres commerciaux et ne sont ajoutées comme défaut ni dans le client ni dans le serveur. Les paramètres serveur devront être saisis pour la fenêtre de recette autorisée.

**État distant relu avant ce lot :** 34 migrations, dernière `20261127103148_professional_messages`. Aucune migration de paiement appliquée. Seules les fonctions push, suppression de compte et inscription Stripe sont déployées ; ni Checkout, ni réception des événements, ni annulation de Checkout. Aucun changement distant exécuté. Il reste à raccorder le traitement contrôlé des cas à vérifier, préparer/appliquer les migrations séparément et configurer le webhook signé avant ouverture, puis tester le parcours réel dans le sandbox. Jamais `db push`. L’autorisation de test ne concerne pas Stripe live.

Validation locale : 730 tests applicatifs réussis, dont 44 nouveaux (service client, composant et parcours), contrôle TypeScript et compilations web réussis avec écran de recette fermé et ouvert. La compilation ouverte est isolée dans un dossier local ignoré. SQL et fonctions serveur inchangés : suites SQL et concurrence non relancées. Aucun appel Stripe réel ni essai sur appareil.

### Intervention contrôlée sur les paiements bloqués (1er décembre 2026)

Migration préparée : `20261201124744_sitting_payment_resolution.sql`, non appliquée. La fonction serveur `sitting-payment-resolution` est préparée mais non déployée. Elle utilise la même vérification JWT/Auth et de session courante que Checkout, puis exige une autorisation explicite dans `sitting_payment_operators`. La table ne contient aucun opérateur par défaut ; elle n’est accessible ni modifiable par un client. La validation donnée réserve le rôle de recette au seul compte `gcools.pro@gmail.com` : son UUID devra être vérifié puis inscrit lors de la mise en place, pas déduit de l’adresse dans le code ou de métadonnées utilisateur.

**Portée du traitement :** terminer uniquement le retrait/refus déjà demandé, sur une session connue dont l’expiration sans encaissement est établie par le module Stripe existant. L’opérateur ne choisit pas une autre action et ne remplace pas l’auteur initial. Sans intention d’annulation, la route ne fait qu’inspecter Stripe et consigner le résultat ; elle ne force pas l’expiration. Sans session connue, aucune recherche par métadonnées ni nouvelle création de remplacement.

- Contrat : `POST {attempt_id,request_id}`, deux UUID, corps limité à 1 024 octets. L’identité de l’opérateur vient du jeton vérifié, jamais du corps. Aucun statut Stripe, montant, compte destinataire, jeton de bail ou motif libre accepté.
- `prepare_sitting_payment_resolution` vérifie le rôle actif, la session et l’absence de suppression de compte, puis prend les verrous habituels paire, calendrier, profils, garde et tentative. Un traitement Checkout ou une annulation encore sous bail empêche l’intervention. Un seul traitement opérateur est en cours par tentative, pendant un bail technique de deux minutes. La reprise invalide un ancien jeton d’annulation expiré.
- Le serveur inspecte ou expire la seule session enregistrée. `finish_sitting_payment_resolution` revérifie le rôle et la session après cet appel réseau, puis prend le même ordre de verrous. Aucun résultat d’expiration seul n’est annoncé comme succès : la base doit confirmer la transition.
- Une preuve `expired` autorise la clôture uniquement avec demande encore acceptée, intention de retrait/refus, session connue, absence de paiement confirmé et absence d’événement payé/review contradictoire. Tentative expirée, annulation terminée, garde retirée/refusée et historique d’intervention sont enregistrés atomiquement ; les notifications existantes ne sont envoyées qu’une fois.
- Fonds/autorisation détectés, paiement en cours, preuve manquante ou contradiction : intervention `held`, sans confirmation, clôture ni remboursement. Hors simple observation `open`, l’alerte est conservée/inscrite en `review`. De nouveaux baux Checkout et l’attachement d’un ancien lien sont interdits pendant cette vérification, même sans intention d’annulation.
- Chaque intervention conserve son UUID, l’UUID historique de l’opérateur, la tentative, les dates de début/fin et un résultat fermé. Aucun nom, message libre, URL, secret ou objet Stripe enregistré. Les clients n’ont aucun accès ; le rôle serveur lit mais ne modifie les registres que via les fonctions prévues. Après un résultat terminal, le registre n’est pas réécrit lors d’un rejeu. Une intervention abandonnée est conservée comme `held/interrupted` si une nouvelle la remplace après le bail.
- Réponse perdue : réutiliser le même `request_id`. Un ancien jeton ne peut ni terminer ni libérer un nouveau bail. Les états HTTP sont `done`/`held` (200), `retry_required`/`busy`/`request_unavailable` (409), `forbidden` (403), `unauthorized` (401), `invalid` (400), `unavailable` (503), tous sans détail privé et avec `no-store`. `held` signifie que l’intervention est enregistrée, pas que le dossier financier est résolu.
- Un signal payé reçu après une clôture conserve l’alerte et ne confirme pas la garde. Le rejeu d’une ancienne intervention terminée répond alors `held` sans effacer l’historique de sa clôture initiale. Un échec de la transaction métier laisse tous les registres dans leur état précédent.

Exploitation : le script `supabase/checks/sitting-payment-resolution-history.sql` affiche uniquement les références, résultats et dates en lecture seule. La route est une capacité serveur d’exploitation, pas un bouton ajouté aux profils gardiens ou professionnels. Aucun droit opérateur n’est actuellement créé sur DEV.

**Toujours fermé :** `verify_jwt=true`, interrupteur dédié `FURRIX_STRIPE_PAYMENT_RESOLUTION_ENABLED`, projet Furrix DEV, clé de test et verrou de code `PAYMENT_LIFECYCLE_READY=false`. Aucun changement distant ni appel Stripe réel. La résolution des paiements effectivement encaissés, autorisations, litiges et créations inconnues nécessite toujours une analyse humaine et, si nécessaire, le futur parcours de remboursement. Ne pas supprimer la tentative ni autoriser un remplacement à l’aveugle. Le rôle d’opérateur est revérifié à chaque étape ; une révocation pendant l’appel Stripe empêche la fin du traitement.

Validation locale : 767 tests applicatifs réussis (37 nouveaux pour la route), 248 tests SQL (18 nouveaux avec le parent), 42 tests de concurrence PostgreSQL (quatre nouveaux scénarios), contrôle TypeScript et compilation web réussis. Vérification des types Deno et lint des deux fichiers serveur réussis. Le script d’historique est exécuté par le test. Aucun essai Stripe réel ni essai sur appareil dans ce lot.

### Installation de la recette sur Furrix DEV (1er décembre 2026)

Les six migrations ont été appliquées séparément, dans leur ordre de dépendance, depuis le code fusionné `ecdac46`. Leurs nouveaux noms et versions réelles sont consignés dans `Supabase_Alignement_Historique.md`. Les renommages de ce lot ne changent aucune ligne SQL. Les contrôles après application passent : 40 migrations, cinq tables financières privées avec RLS, aucune lecture/écriture cliente ni écriture directe serveur sur ces registres. Les fonctions internes restent inaccessibles aux utilisateurs de l’application.

Fonctions déployées en version 1 : `sitting-checkout`, `sitting-checkout-cancellation` et `sitting-payment-resolution` avec `verify_jwt=true` ; `sitting-payment-events` avec `verify_jwt=false`, car les événements sont authentifiés par signature Stripe. Tous les fichiers renvoyés par le connecteur après déploiement sont identiques aux sources de `ecdac46`, après normalisation des fins de ligne : respectivement 8, 8, 8 et 6 fichiers. Les imports de types seuls ne sont pas tous conservés dans le paquet distant.

Contrôles HTTP : sans authentification, les trois routes utilisateur/opérateur répondent 401 à la passerelle. Avec un jeton public anonyme valide qui traverse la passerelle, elles répondent 503 `unavailable`, avant toute authentification métier ou appel Stripe. Il ne s’agit pas d’un contrôle avec une session de gardien. Le récepteur Stripe répond 503 `received:false`, ce qui confirme que sa fenêtre est fermée. Les registres sont restés à zéro après ces contrôles ; le seul opérateur actif est le compte explicitement autorisé.

Stripe : compte vérifié par le contexte du tableau de bord `acct_1UfdgzLRlPFxqD3K`, `livemode=false`. Aucune destination n’existait. Création de `we_1UhqXYLRlPFxqD3KecV5YeIg`, nom « Furrix DEV - Paiements des gardes », URL `https://jemikzqgbpaivlujnfgl.supabase.co/functions/v1/sitting-payment-events`, événements des comptes connectés (`@accounts`), format `snapshot`, API `2026-11-18.endive`. Les quatre types configurés sont `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.expired` et `checkout.session.async_payment_failed`. La destination est active chez Stripe ; le récepteur reste fermé tant que sa configuration n’est pas terminée. Aucun événement de paiement réel ou fictif n’a été envoyé dans ce lot.

**Étape manuelle encore nécessaire :** reconnecter le tableau de bord Supabase dans le navigateur, puis renseigner `STRIPE_FURRIX_PAYMENT_EVENTS_SECRET` avec la clé `whsec_…` de cette destination. La clé n’est ni lue dans le chat ni stockée dans Git. Les valeurs de recette approuvées sont `FURRIX_SITTING_COMMISSION_BPS=1250` et `FURRIX_SITTING_PAYMENT_WINDOW_SECONDS=3600` ; elles ne sont pas encore saisies. Vérifier également la présence de la clé `STRIPE_FURRIX_TEST_SECRET_KEY` de Furrix DEV, sans la recopier ici. Aucun secret serveur ne doit aller dans une variable `VITE_`.

**Pas encore activé :** le code déployé conserve `PAYMENT_LIFECYCLE_READY=false` ; un simple changement de variable ne suffit pas à ouvrir Checkout, l’annulation ou la résolution. L’écran de recette reste fermé par défaut. Après configuration, vérifier d’abord les signatures et la réception des événements, puis préparer l’ouverture contrôlée et le test complet avec les comptes de recette. Ne pas annoncer une réservation ou un paiement testé tant que ce parcours n’a pas été exécuté.

Validation de l’alignement : 767 tests applicatifs, 248 tests SQL, contrôle TypeScript et compilation web réussis. Renommages Git détectés à 100 %, SQL inchangé. Les 42 tests de concurrence du lot précédent portent sur ce même SQL et ne sont pas relancés pour les seuls renommages. Aucun secret saisi ni appel de paiement Stripe effectué pendant cette installation.

### Configuration du récepteur signée (1er décembre 2026)

Les paramètres de recette sont enregistrés : commission fictive `1250` points de base et délai `3600` secondes. La clé de signature de la destination a été saisie manuellement dans Supabase ; sa valeur n’a pas été consultée ni ajoutée au dépôt. `FURRIX_STRIPE_PAYMENT_EVENTS_ENABLED=true` ouvre uniquement le récepteur signé. Checkout, annulation et résolution restent désactivés dans les variables et par le verrou de code.

Contrôles HTTP après configuration : POST sans signature → 400 ; POST avec signature invalide → 400. Ces résultats vérifient le refus des événements non authentifiés, pas encore la validité de la clé pour un événement Stripe réel. La base reste à zéro tentative et zéro événement. La réception d’un événement réellement signé et le parcours de paiement restent à tester.

### Ouverture contrôlée de la recette des paiements (lot préparé après l’installation)

Le verrou de code permanent est remplacé par `FURRIX_STRIPE_PAYMENT_RECIPE_ENABLED=true`, absent et donc fermé par défaut. Chaque route exige aussi son propre interrupteur explicite, l’URL exacte de Furrix DEV et une clé `sk_test_`. La vérification du compte sandbox par Stripe lors de la création reste inchangée. Aucun accès aux paiements réels n’est ajouté.

Checkout exige également `FURRIX_STRIPE_PAYMENT_EVENTS_ENABLED=true` et une clé de signature configurée. Ce contrôle vérifie la configuration, pas une livraison réelle : la première livraison Stripe signée doit encore être validée pendant la recette. Les opérations d’annulation et de résolution ne dépendent pas du récepteur, afin de pouvoir terminer une clôture même si sa réception est interrompue. Leurs autorisations, preuves Stripe et contrôles métier restent obligatoires.

Ordre après fusion et déploiement des trois routes : garder l’interrupteur commun absent et vérifier 503, puis ouvrir annulation/résolution et l’interrupteur commun pour la recette ; ouvrir Checkout en dernier avec le récepteur disponible. L’affichage client reste commandé séparément par `VITE_SITTING_TEST_CHECKOUT=true`, sur Furrix DEV uniquement. Aucun montant ni commission ne vient du client. Paramètres fictifs autorisés : `1250` points de base et `3600` secondes, déjà enregistrés côté serveur.

Fermeture : couper d’abord `FURRIX_STRIPE_CHECKOUT_ENABLED` pour empêcher les nouvelles créations ; conserver le récepteur signé et les opérations de clôture tant que des sessions ou événements sont en cours. Après rapprochement de toutes les tentatives, couper le drapeau commun et les routes de clôture. Ne pas couper les notifications d’une session encore payable. Conserver les registres d’audit.

Ce lot ne change aucune migration, aucun montant commercial et aucune variable distante. Il prépare l’activation après revue ; aucun paiement ni événement signé n’a encore été validé de bout en bout.

Validation du lot : 785 tests applicatifs réussis, contrôle TypeScript et compilation web réussis. Vérification Deno des trois points d’entrée réussie. SQL inchangé : aucune migration ni nouvelle exécution des suites SQL/concurrence. Les 18 nouveaux cas vérifient les conditions d’ouverture, le refus des autres projets/clés et la configuration du récepteur. Aucun déploiement ni changement de variable distante dans ce lot.

### Déploiement après fusion de la PR #80 (1er décembre 2026)

Source fusionnée : `3f9346e`. Les trois routes `sitting-checkout`, `sitting-checkout-cancellation` et `sitting-payment-resolution` sont déployées en version 5, avec `verify_jwt=true`. Pour chacune, les huit fichiers retournés par Supabase sont identiques aux sources de main après normalisation des fins de ligne. Aucune migration appliquée dans ce lot.

Les trois routes refusent les appels sans authentification à la passerelle (401). Avec le jeton public anonyme identifié comme tel, elles répondent 503 `unavailable` : la recette reste fermée. Il ne s’agit pas d’un contrôle avec une session propriétaire. Avant déploiement, la base contient zéro tentative et zéro événement.

Il reste à afficher le parcours de test dans la compilation web via `VITE_SITTING_TEST_CHECKOUT=true`, puis à redéployer le site. L’accès Vercel dans le navigateur nécessite une connexion du titulaire. Aucun réglage Vercel ni interrupteur Supabase n’a été modifié dans ce lot. Les tests de la PR #80 restent applicables : code runtime inchangé depuis leur exécution (785 tests, TypeScript, build et Deno).

### Affichage web et préparation de la recette (1er décembre 2026)

Dans Vercel, variable publique de configuration `VITE_SITTING_TEST_CHECKOUT=true`, environnement Production du projet Furrix. Redéploiement du commit fusionné `3f9346e`, identifiant `AjzPawLH6TNofBQ8afii6RPqDY1x`, statut Ready, domaine `furrix.fr`. Le module Garde servi contient Checkout. L’affichage effectif sur une demande éligible reste à vérifier.

Dans Supabase, `FURRIX_STRIPE_PAYMENT_RECIPE_ENABLED`, `FURRIX_STRIPE_CHECKOUT_CANCELLATION_ENABLED` et `FURRIX_STRIPE_PAYMENT_RESOLUTION_ENABLED` sont enregistrés à `true`. `FURRIX_STRIPE_CHECKOUT_ENABLED` reste à `false` : aucune nouvelle session de paiement ne peut être créée. Le récepteur signé reste ouvert. Le rôle opérateur reste réservé au compte autorisé.

Lecture préalable : deux demandes de garde au total, aucune acceptée, future et non payée. Aucune demande entre les deux comptes de recette n’existe. Le gardien de recette a bien un compte Stripe relié. Il reste à préparer une demande fictive future depuis le compte propriétaire et à la faire accepter par le gardien, puis à vérifier les capacités Stripe avant l’ouverture de Checkout. Aucun paiement créé et aucune livraison Stripe signée encore validée dans ce lot.

### Premier essai Checkout : adaptation à Endive (1er décembre 2026)

Demande fictive `f34c8a64-043e-481e-baff-d4926c82c2cd`, créée depuis le compte propriétaire de recette, puis acceptée via l’interface du gardien de recette. Toutou, du 3 au 5 décembre, deux nuits à 20 €. Les identités ont été vérifiées en lecture seule après envoi : propriétaire et gardien attendus, statut `accepted`, aucun paiement.

Après ouverture temporaire de Checkout, le clic propriétaire prépare la tentative `5327c38a-1c97-4bce-8296-dc56157613c0` : 4000 centimes, commission fictive 500 centimes, délai une heure. Stripe refuse la création : HTTP 400, requête `req_edP8q2XEFzqXjg`, paramètre `payment_method_types`. Sa réponse établit une erreur de validation ; aucune session créée ni reliée. Le bail est libéré. Checkout est aussitôt refermé (`FURRIX_STRIPE_CHECKOUT_ENABLED=false`), notifications et opérations de clôture conservées.

Correctif préparé : envoyer `allowed_payment_method_types[0]=card` avec l’API Endive. Le champ de réponse reste `payment_method_types` : la création exige désormais explicitement que Stripe retourne uniquement `card`, car le nouveau paramètre filtre les moyens compatibles. L’inspection et l’annulation lisent déjà ce champ de réponse et n’ont pas à être renommées.

La clé `furrix-sitting-checkout-v1-<tentative>` reste inchangée : ne jamais changer une clé automatiquement pour contourner une création incertaine. Stripe indique que les refus de validation avant exécution ne mémorisent pas de résultat idempotent. Un conflit d’idempotence éventuel restera bloquant, à analyser ; pas de remplacement automatique. La tentative et son échéance sont conservées. Si l’échéance est passée, ne pas forcer une nouvelle création ni effacer le registre.

Références : https://docs.stripe.com/changelog/endive/2026-09-30/remove-payment-method-types-checkout-sessions et https://docs.stripe.com/api/idempotent_requests. La réponse Stripe réelle confirme cette rupture de contrat ; le correctif n’est pas encore déployé. Aucun paiement, aucun événement signé ni confirmation de garde validé.

Les sessions navigateur sont séparées par origine : propriétaire connecté sur l’URL Vercel du déploiement, gardien sur `furrix.fr`. Le retour Checkout est fixé à `furrix.fr` ; pour valider l’expérience complète propriétaire, prévoir sa connexion sur ce domaine ou revenir manuellement au suivi propriétaire après Stripe. Ne pas confondre ce retour avec une preuve de paiement.

Validation du correctif : 790 tests applicatifs réussis, contrôle TypeScript et compilation web réussis, vérification Deno du point d’entrée Checkout réussie. Cinq nouveaux cas couvrent les réponses avec moyens de paiement absents/incompatibles et la reprise avec la même clé après refus de validation. SQL inchangé, suites SQL/concurrence non relancées. Dernier contrôle DEV : une tentative, zéro session reliée et zéro bail actif. Correctif non déployé ; Checkout reste fermé.

### Déploiement du correctif Checkout Endive (1er décembre 2026)

PR #81 fusionnée, source `4005b69`. `sitting-checkout` déployée en version 9, `verify_jwt=true`. Les huit fichiers renvoyés par Supabase sont identiques aux sources fusionnées, après normalisation des fins de ligne. Refus sans authentification : 401 ; avec jeton public anonyme : 503 `unavailable`, fenêtre toujours fermée. Aucun nouvel essai Stripe exécuté dans ce lot. La tentative précédente sans session reliée et son échéance restent conservées : ne pas la remplacer ni prolonger son délai automatiquement.

### Vérification séparée du parcours d’arrivée d’Alexis

Branche `feat/parcours-arrivee`, commit `95c7906`, non intégré à main. Contrôles sur cette branche : TypeScript, 695 tests et build réussis. Essai de fusion locale sans commit avec `4005b69` : aucun conflit, TypeScript, 799 tests et build réussis. Fusion d’essai ensuite annulée ; aucun code d’Alexis n’est intégré ni déployé.

Deux défauts reproduits par des tests temporaires, retirés après exécution :
- Avec lectures gardien/professionnel en échec (`undefined`), `journeyPlan` conclut qu’aucun rôle n’est commencé ; le guide repropose la création et peut masquer le parcours existant. Il faut distinguer inconnu et absent, afficher un état de lecture impossible et permettre de réessayer.
- Si le profil professionnel est lu mais que `list_professional_slots` échoue, `loadJourneyRemote` rejette toute la branche et renvoie `pro=undefined`. Il faut conserver l’activité et les prestations connues, avec l’état des créneaux inconnu.

Recommandation : corriger ces cas avant fusion. Les suites actuelles ne couvrent pas ces deux pannes partielles.

### Création Checkout réussie après correction Endive (1er décembre 2026)

PR #83 fusionnée, main `1750079`. La tentative précédente de Toutou a dépassé son échéance et reste conservée, sans session reliée. Le parcours interdit une deuxième demande ouverte pour le même propriétaire/gardien/animal : un envoi à d’autres dates pour Toutou est refusé et aucune nouvelle ligne n’est créée. Aucun contournement du registre ni changement de délai n’est effectué.

Un animal distinct « Recette Stripe », explicitement fictif, est créé via le compte propriétaire. Demande indépendante `cb673e0d-90c4-4aea-941a-7699c0b4055e`, du 8 au 10 décembre à 18 h, deux nuits à 20 €. Elle est envoyée et acceptée via les interfaces des deux comptes de recette.

Ouverture temporaire de `FURRIX_STRIPE_CHECKOUT_ENABLED=true`, puis clic propriétaire : Checkout s’ouvre avec « Garde d’animal Furrix », 40 €. La base confirme une seule tentative pour cette demande, session de test reliée, commission 500 centimes, bail libéré, demande encore `accepted`, paiement encore `prepared`. L’adaptateur a vérifié `livemode=false` avant de relier la session. Aucun lien Checkout stocké dans ce document.

Après ouverture, `FURRIX_STRIPE_CHECKOUT_ENABLED` repasse à `false` pour empêcher d’autres créations. La session déjà ouverte reste payable pendant son délai initial d’une heure ; le récepteur signé, l’annulation et la résolution restent ouverts pour la suivre. Le titulaire doit encore terminer le paiement fictif chez Stripe. Ni paiement ni confirmation de garde ni livraison signée encore validés à cette étape.

Suivi nécessaire : permettre la clôture auditée du premier dossier, sans session connue après un refus de validation Stripe. L’outil actuel maintient ce cas en rapprochement. Ne pas effacer l’ancienne tentative, forcer la garde à `withdrawn`, ni présenter la création de la seconde garde comme la résolution de la première.

### Paiement fictif confirmé (1er décembre 2026)

Le titulaire termine le paiement dans Stripe, puis consulte les notifications Furrix. La navigation n’empêche pas le traitement serveur. Lecture après paiement pour la demande `cb673e0d-90c4-4aea-941a-7699c0b4055e` : `status=confirmed`, `paid_at=2026-12-01T15:53:15Z`, tentative `payment_state=paid`, session et PaymentIntent reliés, montant 4000 centimes, commission 500 centimes. Une seule tentative pour cette garde.

La confirmation est donc enregistrée en base après le parcours réel de test ; elle ne repose pas sur une URL de retour ni sur l’action de cliquer une notification. Les nouvelles créations restent fermées depuis l’ouverture de la page Stripe. La première tentative refusée reste conservée et nécessite toujours son suivi séparé. Ce résultat valide le paiement réussi sur le web et sa confirmation serveur ; il ne valide pas les remboursements, litiges, refus de carte, annulation après encaissement ou les applications natives.

L’événement signé `checkout.session.completed` est enregistré avec `result=paid` à 15:53:18 UTC, soit quelques secondes après le paiement. Le récepteur signé et la confirmation atomique sont validés pour ce scénario réussi.

### Annulation avant paiement validée (1er décembre 2026)

Nouvelle demande fictive `9e2aa72e-dabc-4c27-9e19-75afff99948c` pour « Recette Stripe », du 15 au 17 décembre à 18 h, deux nuits à 20 €. Envoi et acceptation via les interfaces propriétaire/gardien. Ouverture temporaire de Checkout, préparation de la session puis fermeture immédiate des nouvelles créations. Aucun moyen de paiement renseigné ni paiement soumis pour cette session.

Depuis le suivi propriétaire dans un autre onglet : « Ne pas donner suite », puis confirmation du retrait. Résultat affiché : « Demande retirée ». En base : `status=withdrawn`, `paid_at=null`, tentative `payment_state=expired`, annulation `result=expired`, baux Checkout et annulation libérés. Événement signé `checkout.session.expired` reçu avec `result=expired`. Le rechargement de l’ancienne page Stripe ne propose plus de paiement et indique une session terminée ou expirée ; la base précise bien une expiration impayée.

Ce scénario valide l’expiration provoquée par l’annulation ; l’expiration naturelle au terme du délai n’a pas été attendue. La garde de test déjà payée reste confirmée ; la première tentative de Toutou reste conservée, sans session connue, et devra être rapprochée séparément.

Fenêtre refermée : `FURRIX_STRIPE_CHECKOUT_ENABLED`, `FURRIX_STRIPE_PAYMENT_RECIPE_ENABLED`, `FURRIX_STRIPE_CHECKOUT_CANCELLATION_ENABLED` et `FURRIX_STRIPE_PAYMENT_RESOLUTION_ENABLED` sont à `false`. Le récepteur signé reste ouvert pour les notifications tardives. Les trois routes protégées répondent 503 `unavailable` avec le jeton public anonyme ; ce contrôle n’utilise pas une session utilisateur. Aucun changement de code ni de migration dans ce lot.
