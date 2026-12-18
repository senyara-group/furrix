# Alignement local de l'historique Supabase DEV

Branche : `codex/align-migration-history`, créée depuis `57f3ef7` (préparation Supabase). SQL source approuvé : `72a873c331b76d851a420a22b1766b1509081b1f`. Le rapport d'audit dans `docs/audits/` reste inchangé.

Les correspondances ci-dessous proviennent du compte rendu d'application fourni par l'utilisateur pour le projet DEV `jemikzqgbpaivlujnfgl`. Aucun changement du schéma ou de l'historique distant n'est réalisé dans ce lot.

1. `0001_init.sql` devient `20261023134035_furrix_0001_init.sql` ; couple distant attendu : `20261023134035` / `furrix_0001_init`.
2. `0002_rate_limiting.sql` devient `20261023134044_furrix_0002_rate_limiting.sql` ; couple distant attendu : `20261023134044` / `furrix_0002_rate_limiting`.
3. `0003_security_boundaries.sql` devient `20261023134053_furrix_0003_security_boundaries.sql` ; couple distant attendu : `20261023134053` / `furrix_0003_security_boundaries`.

## Intégrité du SQL

Le [manifeste d'intégrité](../supabase/migration-alignment.json) enregistre chaque ancien/nouveau nom et les SHA-256 avant/après. Les trois renommages préservent exactement les octets des fichiers de travail : les trois comparaisons sont vraies. Aucune ligne SQL n'est changée.

Les fins de ligne des fichiers de travail peuvent différer de celles des blobs Git selon le checkout. Le manifeste donne séparément le SHA-256 du blob Git original, issu du commit approuvé. Les contenus Git des nouveaux chemins sont comparés aux anciens après indexation ; ne pas confondre ces deux représentations. Le SHA-256 du rapport d'audit avant/après est également enregistré et identique.

## Adaptations locales

Les deux suites chargent les fichiers renommés. La fixture d'historique utilise les trois couples version/nom distants. Le postflight attend ces couples exacts ; il refuse une version courte, un nom incorrect ou une entrée manquante. Les autres contrôles SQL restent identiques.

Les références de fichiers dans les documents opérationnels et techniques sont mises à jour. Les mentions `0001`, `0002`, `0003` sans nom de fichier restent des libellés historiques du contenu, pas des identifiants d'historique à réintroduire.

## Reproduire les tests locaux

```powershell
npm.cmd test --prefix supabase/tests
node --test supabase/tests/dev-inspection.test.mjs
```

Le premier lance la suite sécurité ; le second lance la suite d'inspection. Les deux utilisent PGlite en mémoire. `pg_cron` n'y est pas installé : ses instructions sont retirées de la copie en mémoire de la deuxième migration comme avant cet alignement. Les fixtures de jobs ne prouvent aucune exécution du scheduler.

Résultat après renommage : suite sécurité **17/17**, suite inspection **8/8**, aucun échec ni test ignoré. Les identifiants de tests comptent le test parent dans chaque suite. La suite inspection vérifie aussi le rejet d'un nom erroné et d'un identifiant court avant de tester une entrée absente.

## Comparaison distante et limites

**Non exécutée :** lecture en direct de l'historique distant et confirmation CLI de l'absence de migration initiale en attente. Aucun outil Supabase SQL n'est exposé dans cette session ; aucune nouvelle tentative CLI n'est faite. La correspondance est établie localement à partir des couples fournis, sans revendiquer de vérification distante.

Quand un accès en lecture seule sera disponible, vérifier sur la cible DEV les trois couples version/nom, l'identité du projet et le SQL enregistré face aux fichiers approuvés. Examiner aussi toute entrée supplémentaire ou ancienne version courte. Effectuer cette lecture sans `db push`, rejeu ou `migration repair` ; si le CLI ne peut pas garantir une inspection sans écriture, utiliser le connecteur SQL avec une transaction READ ONLY.

Aucun push Git, fusion, réparation distante, migration, seed, déploiement de fonction ou changement d'interface n'est inclus. L'application réelle, les parcours Auth/Storage et l'exécution cron conservent leurs limites précédentes.

## Inscription Stripe des gardiens (25 novembre 2026)

Migration appliquée sur DEV `jemikzqgbpaivlujnfgl` par l'outil `apply_migration` du connecteur Supabase, sans `db push`, après accord explicite. Supabase a enregistré la version **`20261125135930`** sous le nom `sitter_stripe_onboarding`.

- `20261125105925_sitter_stripe_onboarding.sql` devient `20261125135930_sitter_stripe_onboarding.sql` : simple renommage Git, sans aucune ligne SQL modifiée. SHA-256 du blob Git avant et après : `db40d34a612d5e29330025f1ef9ddca3cc609ca0aa819fecc1954ea704458e15`.
- Le contenu enregistré dans `supabase_migrations.schema_migrations` correspond au fichier : MD5 `165d5949…` identique de part et d'autre, après retrait des blancs et des points-virgules.
- Contrôle `supabase/checks/sitter-stripe-onboarding-postflight.sql` exécuté sur DEV juste après : aucune exception ; `liaisons = 0`, `comptes_relies = 0`, `baux_actifs = 0`.
- Les deux tests SQL et le commentaire du contrôle pointent vers le nouveau nom. Dans l'ordre local, la migration se place désormais après `20261125120000_professional_messages`, toujours non appliquée sur DEV. Les deux migrations sont indépendantes.

Reste ouvert, hors de ce lot : l'écart `unified_notifications`. DEV porte la version `20261120103721`, le fichier local `20261120100904`, avec un contenu identique.

## Messagerie Services (27 novembre 2026)

Lors de l'essai avec deux comptes bêta, l'écran de conversation était livré mais ni `professional_messages`, ni `send_professional_message`, ni `list_professional_threads` n'existaient sur DEV. La migration manquante a été appliquée seule via le connecteur, sans `db push`, après vérification des dépendances et réussite des 8 tests SQL ciblés.

- Version enregistrée : **`20261127103148`**, nom `professional_messages`. Le fichier initial `20261125120000_professional_messages.sql` est renommé sans modification du SQL ; la référence de son test de réapplication est mise à jour.
- Après application : RLS activée ; SELECT accordé à `authenticated`, refusé à `anon` ; aucune écriture directe accordée à `authenticated` ; envoi par RPC réservé aux comptes authentifiés. Les cinq fonctions privilégiées gardent `search_path=""`.
- Aucun message n'avait été enregistré lors des tentatives en échec. Le rendez-vous de test reste confirmé. Aucun changement Stripe ni aucune autre migration appliquée.

## Position des activités sur la carte Services (26 novembre 2026)

Migration appliquée sur DEV `jemikzqgbpaivlujnfgl` par l'outil `apply_migration` du connecteur Supabase, sans `db push`, après accord explicite. Supabase a enregistré la version **`20261126133706`** sous le nom `professional_map_position` ; le fichier local porte ce numéro.

- Avant application : le corps de `search_professionals` sur DEV avait le même MD5 (`ddf6c668…`) que celui de `20261119171727_professional_directory.sql` : aucune version intermédiaire écrasée.
- Après application : la fonction renvoie aussi `latitude` et `longitude` ; exécution toujours refusée à `anon`, accordée à `authenticated`.
- Retour arrière : `supabase/operations/rollback_professional_map_position.sql` (testé localement dans `supabase/tests/professionals.test.mjs`).

## Secteurs de carte Garde et Rencontres (26 novembre 2026)

Migration appliquée sur DEV `jemikzqgbpaivlujnfgl` par `apply_migration`, sans `db push`. Supabase a enregistré la version **`20261126134843`** sous le nom `map_sectors` ; le fichier local porte ce numéro.

- Avant application : `search_sitters` et `discover_pets` sur DEV identiques aux dernières versions du dépôt (MD5 `dae0a184…` et `d08613c2…`, après normalisation des fins de ligne).
- Après application : les deux fonctions renvoient aussi `latitude` et `longitude` (secteur arrondi à 0,05°) ; exécution refusée à `anon`, accordée à `authenticated`.
- Retour arrière : `supabase/operations/rollback_map_sectors.sql`, avant celui du retrait d'animal (testé dans `supabase/tests/pet-retirement.test.mjs`).

## Paiements de garde — installation DEV du 1er décembre 2026

Six migrations appliquées individuellement sur `jemikzqgbpaivlujnfgl` après fusion de la PR #78 et autorisation de la recette. Aucun `db push`. Les fichiers sont renommés pour reprendre les versions réellement attribuées par le connecteur, sans modifier le SQL :

- `20261127121333_sitting_payment_attempts.sql` → `20261201124622_sitting_payment_attempts.sql`.
- `20261130125020_sitting_payment_events.sql` → `20261201124638_sitting_payment_events.sql`.
- `20261130140800_sitting_checkout_cancellations.sql` → `20261201124644_sitting_checkout_cancellations.sql`.
- `20261130145121_sitting_cancellation_signal.sql` → `20261201124735_sitting_cancellation_signal.sql`.
- `20261201085611_sitting_payment_review_queue.sql` → `20261201124740_sitting_payment_review_queue.sql`.
- `20261201092837_sitting_payment_resolution.sql` → `20261201124744_sitting_payment_resolution.sql`.

Après installation : 40 migrations. RLS active sur les cinq tables privées du paiement ; aucun accès client, aucune écriture directe du rôle serveur. Les 13 fonctions de paiement contrôlées refusent `anon` et `authenticated` et conservent `search_path` vide. La fonction de liste des gardes conserve son accès utilisateur prévu.

Aucune tentative, aucun événement de paiement, aucune annulation Checkout et aucune résolution enregistrés après les vérifications. Un seul opérateur actif, le compte explicitement autorisé `gcools.pro@gmail.com`, identifié par son UUID dans Auth ; aucun droit attribué aux autres comptes.

Les alertes de sécurité déjà présentes avant l’installation restent inchangées ; aucune alerte spécifique aux nouveaux objets de paiement. Suivis hors périmètre : droits de la fonction déclencheur `handle_new_user`, protection contre les mots de passe compromis et `search_path` de `touch_updated_at`. Les 65 fonctions métier destinées aux utilisateurs connectés sont également signalées par le contrôle générique des fonctions privilégiées ; leurs accès ne sont pas retirés en masse.

Références : [fonctions privilégiées publiques](https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable), [search_path](https://supabase.com/docs/guides/database/database-linter?lint=0011_function_search_path_mutable), [protection des mots de passe](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).

## Clôture des créations refusées — installation DEV du 2 décembre 2026

Après autorisation explicite, seule la migration sitting_checkout_refusal_closure déjà fusionnée dans la PR #84 (main b2609ca) a été appliquée sur jemikzqgbpaivlujnfgl. Aucun db push. Version attribuée : **20261202142831**, 41e migration. Renommage local de 20261202075728_sitting_checkout_refusal_closure.sql vers 20261202142831_sitting_checkout_refusal_closure.sql, sans modification du SQL. Comparaison intégrale du texte enregistré dans schema_migrations avec Git : identique (MD5 du contenu brut 44fa14d3dee634f38a072398049d8a4c).

Le postflight renforcé relu dans la branche fix/garde-postflight-cloture-stripe passe sans exception. Clôtures attestées : 0 ; tentatives : 3 ; paiements encaissés : 1 ; tentatives échouées : 0 ; aucun bail Checkout actif. Les empreintes intégrales des tentatives et des demandes correspondantes sont identiques avant/après, respectivement 8799f2bd8a127bc447becdb5f045bac2 et 5eaed578f0d41cead14ad37d18e73683. Aucun dossier, montant ou statut métier modifié.

La fonction de clôture reste inaccessible à anon, authenticated et service_role. Le contrôle de sécurité est complet et retrouve les mêmes quatre catégories d'alertes préexistantes, avec les mêmes nombres : aucun nouvel avertissement de sécurité signalé pour cette migration. Les références et limites de ces alertes figurent dans la section précédente. Aucun interrupteur, secret, fonction Edge ou compte Stripe modifié.

Le dernier lot de contrôles Claude n'était pas encore dans origin/main lors de l'installation ; il ne modifie pas la migration appliquée. Les rapports de préparation conservent leurs références historiques et ne décrivent pas cet état après installation.

## Synchronisation complète avec DEV (17 décembre 2026)

Comparaison de **tout** l'historique : 43 fichiers dans `main` (`d9502ba`), 42 migrations enregistrées sur DEV. Empreinte MD5 du SQL enregistré par Supabase comparée à chaque fichier, après retrait des blancs et des points-virgules (puis des commentaires et de `begin`/`commit` quand Supabase les a retirés).

| Écart | Constat | Traitement |
|---|---|---|
| `unified_notifications` | Fichier `20261120100904`, version DEV `20261120103721`, contenu identique (`6bbbd7ad…`) | Renommage repris de `chore/notifications-dev` (565e39f), sans modification du SQL |
| `20261209123859_audit_securite_performance` | Appliquée sur DEV, absente de `main`. Mêmes instructions que le fichier d'Alexis (`02be18e`) ; DEV a enregistré la version sans commentaires ni `begin`/`commit` (`94667f41…` des deux côtés) | Fichier ajouté tel quel (auteur conservé) |
| `20261202164042_account_deletion_closed_payments` | Dans `main`, absente de DEV. Contrôle avant installation exécuté sur DEV le 17/12 : `etat = a_installer`, aucun bail actif, aucune suppression en attente | Appliquée le 18/12, version `20261218142649` (voir plus bas) |
| `20261215091500_sitting_payment_operator_console` | Dans `main`, absente de DEV | Appliquée le 18/12, version `20261218142801` (voir plus bas) |

Les 39 autres migrations sont identiques (`meetings_performance` : identique hors commentaires).

### Reproductibilité vérifiée sur bases locales jetables

Trois bases Supabase locales (CLI 2.122.0) reconstruites depuis les fichiers, puis comparées par empreintes de schéma (fonctions et droits, règles RLS, colonnes, contraintes, index, déclencheurs, droits des tables, extensions) :

- **Copie de DEV** (42 migrations dans l'ordre de DEV) : identique au vrai DEV sur 1 241 objets. Seules différences : 3 déclencheurs internes du stockage Supabase, plus récents sur la plateforme, et des fins de ligne Windows (`\r\n`) dans 11 corps de fonctions sur DEV (identiques après normalisation, comme le font déjà nos contrôles).
- **DEV après application** des deux migrations manquantes, dans l'ordre où elles seront appliquées.
- **Fichiers du dépôt dans leur ordre** (avant renommage).

Les deux dernières bases sont strictement identiques (1 250 objets) : l'ordre relatif de `20261202164042` et de `20261209123859` est sans effet. Les deux migrations ne modifient que 12 fonctions et ajoutent 1 déclencheur, tous liés à la suppression de compte et à l'espace opérateur.

### Après application sur DEV

`apply_migration` attribue sa propre version. Une fois les deux migrations appliquées :

1. relever les deux versions avec `list_migrations` ;
2. renommer les deux fichiers à ces versions, sans modifier le SQL ;
3. mettre à jour `supabase/tests/account-deletion-closed-payments.test.mjs` (nom du fichier ciblé et seuil des migrations ignorées) et les mentions des deux noms dans la documentation ;
4. relancer `npm run test:sql` et la reconstruction locale.

La migration `20261217100000_professional_service_ids` d'Alexis, en cours sur ses branches, devra être appliquée **après** ces deux migrations, puis renommée de la même façon.

## Installation DEV du 18 décembre 2026

Après autorisation explicite, application sur `jemikzqgbpaivlujnfgl` des deux seules migrations ci-dessus, l'une après l'autre, avec `apply_migration` et le contenu exact des fichiers de `main` (`20059f3`). Aucun `db push`, aucun `migration repair`, aucune autre migration.

**Avant** (juste avant la première écriture) :

- Sauvegarde plateforme prouvée par `supabase backups list` : sauvegarde physique `COMPLETED` du 18/12 à 05:48 UTC (une par jour depuis le 11/12). PITR non activé.
- `account-deletion-closed-payments-preflight.sql` : `etat = a_installer`. Aucun bail actif sur les tentatives, les annulations, les résolutions, les suppressions ni les comptes Stripe gardiens.
- Historique : 42 migrations, dernière `20261209123859`.
- Interrupteurs : `sitting-checkout`, `sitting-checkout-cancellation` et `sitting-payment-resolution` répondent 401 sans jeton et 503 `unavailable` avec la clé publique ; `sitting-payment-events` répond 400 à un appel non signé (réception active).
- `account-deletion-closed-payments-fingerprint.sql` relevé (9 registres, comptages et md5 uniquement).

| Fichier initial | Version attribuée | Nouveau fichier | Contrôle après |
|---|---|---|---|
| `20261202164042_account_deletion_closed_payments.sql` | **`20261218142649`** | `20261218142649_account_deletion_closed_payments.sql` | postflight sans exception, 2 diagnostics « paiement » concordants ; preflight relancé : `deja_installee` ; empreintes identiques à celles d'avant |
| `20261215091500_sitting_payment_operator_console.sql` | **`20261218142801`** | `20261218142801_sitting_payment_operator_console.sql` | postflight : `installee`, 1 opérateur actif, 1 dossier à vérifier ; empreintes toujours identiques |

Les fichiers sont renommés sans modifier une seule ligne SQL. Le test de la première migration cible le nouveau nom ; sa base de test suit désormais l'ordre réel de DEV (`20261209123859` avant `20261218142649`), ordre déjà démontré sans effet ci-dessus. Les en-têtes des contrôles et du retour arrière citent la nouvelle version ; leur logique reste inchangée, car l'historique est relu par nom.

Après installation : 44 migrations sur DEV. Le seul dossier à vérifier reste celui de motif `creation_unknown`, inchangé et non traité ici. Le contrôle de sécurité retrouve les trois mêmes catégories ; `authenticated_security_definer_function_executable` passe de 64 à 67 avec exactement les trois lectures opérateur (`is_sitting_payment_operator`, `operator_sitting_payment_reviews`, `operator_sitting_payment_dossier`), ouvertes à `authenticated` par conception et qui revérifient l'opérateur et la session.

Retour arrière disponible, non exécuté : `supabase/operations/rollback_account_deletion_closed_payments.sql` pour la première ; pour la seconde, suppression des quatre fonctions de l'espace opérateur. Chacun demande un accord distinct, ainsi que le traitement de la ligne d'historique correspondante.

Non refait dans ce lot : la reconstruction sur bases Supabase locales. La vérification repose sur `npm run test:sql` (PGlite) et sur la démonstration du 17 décembre.

### Redéploiement des fonctions de paiement (18 décembre 2026)

Après les deux migrations, redéploiement des quatre seules fonctions de paiement depuis un export de `main` à `20059f3`, avec `npx supabase@2.122.0 functions deploy <fonction> --project-ref jemikzqgbpaivlujnfgl --use-api` (`--no-verify-jwt` pour `sitting-payment-events`). Aucun secret, interrupteur, réglage Stripe ou Vercel modifié.

- **Avant** : les versions déployées correspondaient à `812d7e6`, vérifié par téléchargement du code de chaque fonction (`functions download`) et comparaison fichier par fichier. Seuls écarts : fins de ligne de `sitting-payment-quote.ts` et une ligne vide finale de `_shared/sitting-checkout.ts`. Ce code est conservé hors dépôt pour un éventuel retour arrière.
- **Après** : `sitting-checkout` v15, `sitting-checkout-cancellation` v14, `sitting-payment-resolution` v14, `sitting-payment-events` v13. `verify_jwt` reste true / true / true / false. Code téléchargé identique octet pour octet à `20059f3` (34 fichiers). Les autres fonctions ne changent pas.
- **Réponses** : 401 sans jeton et 503 `unavailable` avec la clé publique sur les trois premières (paiements fermés) ; 400 sur un appel non signé et 405 en GET sur `sitting-payment-events` (réception active, signature exigée).
- **Base** : aucun bail actif, empreintes des tentatives, annulations et événements inchangées, 44 migrations, un seul dossier `creation_unknown`, inchangé.
- **Journaux** depuis le déploiement : uniquement des démarrages et arrêts d'instance, aucune erreur.

Non vérifié dans ce lot : exécution Deno des tests des fonctions et concurrence sur un vrai PostgreSQL (`test:pg`). Aucun paiement ni événement Stripe réel n'a été déclenché.
