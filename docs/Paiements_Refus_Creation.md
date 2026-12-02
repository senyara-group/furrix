# Clôture exceptionnelle d'une création Checkout refusée

## Périmètre et limite de confiance

Procédure administrative manuelle, réservée au propriétaire SQL de la fonction. Ni les utilisateurs, ni les opérateurs depuis l'application, ni les fonctions Edge avec service_role ne peuvent l'exécuter. Le compte opérateur actif et sa session courante sont aussi contrôlés. Aucun nouveau rôle n'est attribué.

Cette procédure **ne vérifie pas automatiquement les journaux Stripe**. Les attestations de revue et l'empreinte sont fournies par l'administrateur après vérification humaine. Un identifiant req_ ou une empreinte, seuls, ne prouvent pas l'absence de paiement. La fonction est inaccessible à l'API applicative précisément pour ne pas accepter ces déclarations d'un navigateur.

Seul cas couvert : refus HTTP 400 invalid_request_error sur payment_method_types retiré par Stripe, avant création de session. Une erreur réseau, un délai dépassé, une erreur 5xx, une réponse de succès illisible, une erreur d'idempotence ou un historique partiellement inconnu imposent un rapprochement ; aucune clôture par cette procédure.

Référence : [idempotence Stripe](https://docs.stripe.com/api/idempotent_requests). Stripe ne conserve pas de résultat idempotent quand la validation échoue avant l'exécution ; cela ne prouve pas qu'un autre appel de la même tentative a également échoué.

## Vérifications préalables obligatoires

1. Pendant la revue Stripe et la clôture SQL, garder les créations Checkout et les interventions de paiement de test désactivées. Si une intention préalable manque, utiliser uniquement la fenêtre limitée décrite ci-dessous, puis la refermer avant la clôture. Ne pas couper la réception des événements signés tardifs.
2. Dans le sandbox Furrix DEV uniquement, revoir **tous** les appels de création de la tentative, y compris les nouvelles tentatives et les appels avec la même clé. Vérifier le compte connecté, la clé furrix-sitting-checkout-v1- suivie de l'UUID, les métadonnées, le montant et l'échéance figés. Vérifier que le message dit bien que le paramètre n'est plus supporté, pas simplement qu'il est invalide pour une autre raison.
3. Vérifier que tous les appels ont échoué avant création, qu'aucune session ni paiement n'a été créé et qu'aucune réponse ne reste inconnue. Vérifier aussi les sessions et paiements du compte connecté. Au moindre doute : arrêter et conserver le rapprochement.
4. Conserver un relevé de revue dans un emplacement privé accessible à l'équipe habilitée, sans clés, liens Checkout ni coordonnées bancaires. Calculer son SHA-256 ; ne pas versionner le relevé dans Git. L'audit SQL conserve seulement cette empreinte et la référence de requête.
5. Le propriétaire doit avoir demandé son retrait ou le gardien son refus par le parcours existant. Ne pas créer cette intention administrativement à sa place. L'intention pending/review doit préexister. La tentative doit avoir dépassé son échéance de plus de deux minutes ; ce délai seul ne constitue jamais une preuve.

## Enregistrer une intention manquante sur DEV

Cette étape est distincte de la clôture administrative. Elle concerne seulement le dossier de recette identifié, après revue de son historique Stripe. Ne pas fabriquer une ligne d'annulation en SQL.

1. Vérifier la fermeture de FURRIX_STRIPE_CHECKOUT_ENABLED et FURRIX_STRIPE_PAYMENT_RESOLUTION_ENABLED. Le récepteur signé reste ouvert. Relever les états des trois dossiers de recette avant l'intervention, y compris les montants, commissions et dates du dossier déjà payé, pour comparaison après application ; un contrôle de cohérence après coup n'est pas à lui seul une preuve d'absence de changement.
2. Pour permettre au titulaire de demander son retrait/refus dans l'application, ouvrir temporairement **uniquement** FURRIX_STRIPE_PAYMENT_RECIPE_ENABLED et FURRIX_STRIPE_CHECKOUT_CANCELLATION_ENABLED. Cette ouverture reste limitée à la recette autorisée ; elle rend la route d'annulation accessible aux autres participants admissibles de DEV, pas seulement au dossier ciblé. Garder la fenêtre courte et ne pas ouvrir Checkout ni la résolution opérateur.
3. Le propriétaire utilise « Ne pas donner suite », ou le gardien refuse selon le parcours existant. Ne pas agir au nom d'une autre personne sans son autorisation. Vérifier en lecture la présence de l'intention, son auteur et son action. Sans session Stripe enregistrée, le parcours conserve l'état review ; il ne prouve pas l'absence de paiement et ne clôture pas la garde.
4. Refermer aussitôt ces deux interrupteurs, vérifier la réponse 503 de la route d'annulation et l'absence de bail actif. Ne jamais fermer le récepteur signé pour obtenir ce résultat.
5. Refaire les vérifications préalables avant l'intervention SQL. Toute session, trace de paiement ou nouvelle incertitude impose de conserver le rapprochement. L'intention enregistrée n'est pas une autorisation de déclarer arbitrairement un refus Stripe certain.

## Intervention SQL administrative

Après fusion et application individuelle de la migration, appeler close_rejected_sitting_checkout avec : UUID de tentative, UUID de l'opérateur actif, UUID de sa session courante et un objet JSON contenant **exactement** ces dix champs :

- request_id : référence Stripe req_ du refus vérifié ;
- sha256 : empreinte hexadécimale de 64 caractères du relevé privé ;
- http_status : nombre 400 ;
- error_type : invalid_request_error ;
- error_param : payment_method_types ;
- reason : unsupported_payment_method_types ;
- all_creation_requests_reviewed : booléen true, seulement après revue complète ;
- no_session_created : booléen true, seulement après vérification ;
- account : compte connecté correspondant à la tentative ;
- idempotency_key : clé d'origine exacte.

Exécuter d'abord l'appel dans une transaction terminée par ROLLBACK et vérifier le résultat closed, les états, l'audit et la notification. Réexécuter ensuite dans une transaction validée, uniquement après revue des résultats. Ne jamais modifier les lignes à la main ni désactiver les déclencheurs. Ne jamais utiliser db push.

## Résultat attendu

La tentative reste présente avec les mêmes identifiants, montants, commission et dates. Son état devient failed ; aucun faux succès ni fausse expiration de session. L'intention devient creation_rejected. La garde devient withdrawn ou declined selon l'intention et son auteur initiaux. L'audit conserve l'opérateur, la référence Stripe, l'empreinte, le motif, l'action et l'heure. Une notification métier habituelle est produite ; le rejeu strict ne la duplique pas.

La fonction refuse toute session ou intention de paiement enregistrée, tout événement Stripe, tout paiement détecté, tout bail actif et toute modification des preuves lors d'un rejeu. Les verrous sont les mêmes que ceux de Checkout et de l'annulation. Un ancien retour réseau ne peut plus rattacher un lien après l'intention d'annulation. Les résolutions techniques encore pending mais sans bail actif sont conservées comme interrupted.

## Premier essai de recette du 1er décembre

L'ancien essai Toutou est un candidat à cette procédure, pas une clôture déjà réalisée. Refaire la revue complète de son historique et recueillir l'intention de retrait/refus avant toute intervention. Aucune donnée DEV n'est modifiée par ce développement. Le paiement réussi et l'essai d'annulation déjà validés restent indépendants.

## Vérification après déploiement

- Fonction invoker, search_path vide, exécution refusée à PUBLIC, anon, authenticated et service_role.
- RLS sur sitting_checkout_refusal_closures ; aucune écriture applicative ; SELECT réservé au serveur pour le suivi.
- Tous les paiements déjà encaissés restent inchangés.
- Les cas incertains restent au rapprochement ; aucun classement automatique des codes 400 génériques.

## Installation sur DEV (2 décembre 2026)

La migration de la PR #84 est appliquée seule après autorisation explicite, sous la version **20261202142831**. Le fichier courant est supabase/migrations/20261202142831_sitting_checkout_refusal_closure.sql ; les anciens rapports citent son numéro initial. Le SQL est identique au contenu fusionné. Les contrôles renforcés après application passent.

Aucun dossier n'est clôturé : 0 audit de clôture, 3 tentatives et 1 paiement encaissé, aucun bail Checkout actif. Tentatives et demandes sont strictement inchangées avant/après. Aucune activation ni modification de configuration. L'ancien dossier exige encore sa revue humaine Stripe complète et une intention de retrait/refus préalable. Ne pas réappliquer cette migration pour traiter un dossier.

Contrôle de fermeture après installation : les trois routes Checkout, annulation et résolution répondent 503 unavailable avec le jeton public anon. Il ne s’agit pas d’un essai avec session utilisateur. Aucun interrupteur n’a été modifié.
