# Installation : suppression de compte après refus certain

Migration concernée : `supabase/migrations/20261218142649_account_deletion_closed_payments.sql` (PR #86, fichier initial `20261202164042`).
**Installée sur DEV le 18 décembre 2026, version `20261218142649`** ; résultats dans [l'alignement d'historique](Supabase_Alignement_Historique.md#installation-dev-du-18-décembre-2026). La procédure ci-dessous reste la référence pour toute réinstallation.
Cible : Furrix DEV `jemikzqgbpaivlujnfgl`. **L'application est une étape distincte, autorisée explicitement après revue.**
Ne jamais utiliser `db push`, `migration up` ni `migration repair`.

## Contrôles fournis (lecture seule)

| Fichier | Rôle |
|---|---|
| `supabase/checks/account-deletion-closed-payments-preflight.sql` | Avant : prérequis, définitions en place comparées à la base revue, historique, propriétaires, droits, déclencheurs, baux actifs. Résultat `a_installer` ou `deja_installee`. |
| `supabase/checks/account-deletion-closed-payments-fingerprint.sql` | Empreintes (comptages + md5) des dossiers financiers et de suppression, sans identifiant ni texte. |
| `supabase/checks/account-deletion-closed-payments-postflight.sql` | Après : signatures, corps, configuration, droits, déclencheurs, historique, cohérence des dossiers et du diagnostic du titulaire. |

Les définitions sont comparées par `md5(replace(prosrc,E'\r\n',E'\n'))`. Les comptages de dossiers sont affichés mais ne sont jamais une condition.
Chaque divergence lève une exception : arrêter, ne rien réparer, la documenter.

## Procédure

1. **Avant** (lecture seule, via le connecteur `execute_sql` ou `psql "service=furrix-dev" -X --set ON_ERROR_STOP=1 --file …`) :
   - `list_migrations` : la dernière version doit être `20261202142831`, et `20261202164042` doit être absente.
   - Exécuter le contrôle avant : le résultat attendu est `etat = a_installer`.
   - Exécuter les empreintes et conserver le résultat dans le rapport de mission (aucune donnée personnelle).
   - Vérifier qu'aucun déploiement, aucune activation d'interrupteur et aucune clôture n'est en cours.
2. **Application** (après autorisation explicite) : `apply_migration`, nom `account_deletion_closed_payments`, avec le contenu **exact** du fichier, sans aucune autre migration.
3. **Version** : `list_migrations`, puis relever la version attribuée. Si elle diffère de `20261202164042`, renommer le fichier dans un commit séparé, sans modifier le SQL (voir [l'alignement d'historique](Supabase_Alignement_Historique.md)).
4. **Après** (lecture seule) :
   - Exécuter le contrôle après, sans exception.
   - Réexécuter les empreintes : elles doivent être identiques à celles d'avant. Une différence n'est acceptable que si une activité réelle, identifiée et expliquée, a eu lieu entre les deux exécutions.
   - Réexécuter le contrôle avant : le résultat attendu est `etat = deja_installee`.

## Critères d'arrêt

- Toute exception d'un contrôle, ou un résultat différent de celui attendu.
- Un bail actif (suppression, Checkout, annulation, résolution, inscription Stripe) : attendre la fin, puis relancer le contrôle avant.
- Une installation partielle, ou un historique contradictoire.
- Des empreintes avant et après différentes sans explication.

## Retour arrière et ses limites

`supabase/operations/rollback_account_deletion_closed_payments.sql` restaure exactement les définitions précédentes : empreintes identiques, vérifiées localement. Toute tentative redevient alors bloquante.

- Ce retour arrière ne retire **pas** une demande de suppression déjà acceptée.
- Après retour arrière, une suppression acceptée grâce à une clôture prouvée resterait bloquée au nettoyage si la garde porte un message : l'exception de nettoyage disparaît, et le déclencheur de garde refuse de nouveau l'effacement (P7101).
- Avant tout retour arrière, lister les suppressions en attente (`suppressions_en_attente` dans les contrôles) et décider de leur traitement avec l'équipe.
- Le retour arrière ne modifie aucune donnée et ne supprime aucun audit.

## Limites des contrôles

- Ils ne vérifient pas les journaux Stripe : les clôtures restent fondées sur l'attestation humaine de la procédure de refus certain.
- Le diagnostic du titulaire est comparé pour au plus 1000 participants.
- Les empreintes attendues proviennent des fichiers du dépôt, rejoués sur des bases PostgreSQL et PGlite locales. Elles doivent être recalculées sur DEV au moment de l'installation : un constat antérieur ne vaut pas contrôle.
