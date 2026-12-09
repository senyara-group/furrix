# Audit complet de l'application — 9 décembre 2026

Périmètre : `main` plus toutes les branches en attente de fusion, testées ensemble.
Branche des corrections : `chore/audit-complet` (part de `chore/check-up-performance`).

## Résultat

- **Ensemble fusionné :** 966 tests réussis, types et compilation OK.
- **Chaque branche seule :** passe aussi.

## Branchement des API

- Les 53 fonctions RPC appelées par l'application existent dans les migrations et dans les types de la base.
- Toutes les tables lues existent.
- Les 4 fonctions serveur appelées existent dans `supabase/functions` :
  - `account-deletion` ;
  - `sitter-stripe-onboarding` ;
  - `sitting-checkout` ;
  - `sitting-checkout-cancellation`.
- **Corrigé :** `petPhotoUrl` construisait une adresse publique, alors que le stockage des photos est privé depuis la bêta. L'adresse ne fonctionnait plus. Elle ne servait qu'à l'ancien prototype, et elle est retirée.
- **Non appelées par l'application :** 6 fonctions serveur (`award-points`, `redeem-reward`, `revenuecat-webhook`, `rate-limit`, `send-email`, `android-push-worker`). Les trois premières visent le Premium ou les points ; `send-email` sert peut-être de crochet d'authentification et `android-push-worker` de tâche planifiée. À confirmer avant de les retirer.

## Dates et fuseaux

- Aucun calcul de jour n'est fait par erreur en UTC : pas de `toISOString().slice(0, 10)`.
- Les jours sont calculés à l'heure locale.
- Le décompte des nuits de garde est fait à l'heure de Paris, comme côté serveur.
- **Corrigé :** la conversion « date → AAAA-MM-JJ » était écrite 4 fois. L'agenda et le calendrier du gardien réutilisent maintenant `dayKey` du design system. Il reste une copie dans `Account.tsx`, laissée pour éviter un conflit avec les branches en attente.

## Composants et doublons

- Aucun `<select>` ni `<textarea>` brut hors du design system.
- Aucun style en ligne, sauf dans l'écran de diagnostic `PlatformCheck` (outil technique).
- Aucune boîte de dialogue `alert` ou `confirm` du navigateur.
- **Corrigé :** trois listes utilisaient des cases à cocher brutes au lieu du composant `Checkbox` : objectifs de l'animal, planning, fermeture de créneaux.
- Il en reste une dans « Animaux perdus », laissée pour éviter un conflit avec les branches en attente.
- **Corrigé :** la vérification d'identifiant (UUID) était copiée dans 4 fichiers. Elle vit maintenant dans `src/validation/ids.ts`.
- **Restent en double, sans gravité :**
  - `useAlive`, en 2 copies ;
  - les formats d'heure de deux conversations.

  Les fichiers concernés sont modifiés par des branches en attente : à regrouper après leur fusion.

## Code inutile retiré

- `src/Furrix.jsx` et `src/FurrixMVP.jsx` : anciens prototypes, environ 210 Ko de source. Ils servaient seulement en développement et n'étaient jamais livrés ; ils restent dans l'historique git.
- `useMyPet`, `fetchMyPet` et `petPhotoUrl`, ainsi que le réexport `src/lib/supabase.mjs` : ils ne servaient qu'aux prototypes.
- Les modes d'entrée `legacy` et `mvp` ouvrent désormais l'application.
- Dans la branche du check-up : `hasUnsavedForm`.

**Code laissé volontairement**

| Élément | Raison |
|---|---|
| `PET_EXTRA_LIMITS` | Annoncé par la recette pour une prochaine étape |
| `ProfileRow`, `PetInsert` | Types générés de la base |
| `activeBrowserListeners` | Utilisé par les tests |

## Responsive et texte agrandi

Testé sur 22 écrans avec un banc d'essai temporaire : l'application complète, de fausses données, aucun réseau.

| Largeur | Avant | Après |
|---|---|---|
| 320 px (téléphone) | Aucun débordement | Aucun débordement |
| 768 px (tablette) | Aucun débordement | Aucun débordement |
| 1280 px (ordinateur) | Aucun débordement | Aucun débordement |
| 320 px, polices doublées | 5 écrans débordaient | 20 écrans sur 20 tiennent |

Les polices doublées reproduisent le réglage de texte d'Android, où seules les polices grossissent.

Les 4 corrections :

- Étapes de création (profil gardien, activité pro) : le texte passe sous le badge.
- `Segmented` (planning, Rencontres) : les choix passent à la ligne.
- Barre du haut sur téléphone : le titre se coupe, et les boutons restent à l'écran.
- `Facts` (fiche gardien) : trois colonnes au plus, moins quand le texte grossit. L'affichage sur ordinateur ne change pas.

## Fluidité

- **Navigation :** aucune tâche longue (plus de 50 ms) pendant la navigation sur tous les écrans.
- **Console :** aucune erreur ni aucun avertissement React.
- **Check-up précédent, rappel :**
  - le code chargé au démarrage passe de 612 à 545 Ko ;
  - les actualisations s'arrêtent quand l'onglet est caché.

## Sécurité

### Côté application

- Aucun secret dans le code.
- Aucune injection HTML.
- Liens externes protégés (`noopener`).
- Site web des pros filtré.
- Clé serveur refusée au démarrage.
- Bibliothèques livrées sans faille connue.

### Côté base (conseillers Supabase du projet DEV)

À traiter, mais cela demande du SQL, donc pas sans accord :

1. **`handle_new_user` appelable directement par l'API.** Elle l'est par `anon` et `authenticated`, alors que c'est une fonction de déclencheur. Il faut retirer ce droit d'exécution.
2. **`touch_updated_at`** n'a pas de `search_path` fixe.
3. **Protection contre les mots de passe compromis désactivée.** C'est un réglage Auth, sans SQL.
4. **14 règles RLS d'anciennes tables recalculent `auth.uid()` à chaque ligne.** Elles concernent profils, animaux, posts, signalements, abonnements, points, rendez-vous vétérinaires… Il faut écrire `(select auth.uid())` à la place.
5. **Tables du modèle initial que l'application n'utilise pas :** `appointments`, `vets`, `posts`, `event_participants`, `rewards_*`, `subscriptions`, `reports`. À garder ou supprimer selon les projets Premium et communauté.
6. **12 clés étrangères sans index.** Elles sont surtout sur ces anciennes tables.

### Normal, rien à faire

- Les 65 fonctions `SECURITY DEFINER` appelables par un utilisateur connecté sont l'API de l'application.
- Les tables de paiement sans règle RLS ne sont lisibles que par le serveur.

## Pas couvert

- Vrais téléphones, et le vrai réglage de taille de texte.
- Comptes réels sur DEV.
- iPhone.
- En-têtes `vercel.json` à vérifier sur un aperçu Vercel.

## Suites données le 9 décembre 2026

| Point | Suite | Où |
|---|---|---|
| Sécurité et performance de la base (points 1, 2, 4 et 6) | Fait et appliqué sur DEV | `supabase/migrations/20261209123859_audit_securite_performance.sql` |
| Protection contre les mots de passe compromis (point 3) | À activer dans le tableau de bord Supabase (Auth) | — |
| Anciennes tables inutilisées (point 5) | Gardées pour le moment | — |
| Fonctions serveur non appelées | Gardées : elles seront appelées plus tard | — |
| Doublons restants (`useAlive`, formats d'heure, date du jour, case à cocher) | Regroupés | `chore/doublons-restants`, qui contient toutes les branches en attente : à fusionner en dernier |
| Outils de développement | vite 8, vitest 5, plugin React 6 | `chore/outils-vite-8` |
| Cartes de code source publiées | Désactivées (`build.sourcemap: false`) | `chore/outils-vite-8` |

**Résultats sur DEV après la migration :**
- `handle_new_user` n'est plus appelable par l'API ;
- plus aucune règle d'accès lente ;
- les 12 index sont créés.

Les seules alertes de performance restantes portent sur des index jamais utilisés, ce qui est normal sur DEV avec peu de trafic.

**Dépendances :** 1 alerte npm sur 10 reste. Elle concerne `tar`, que seule la ligne de commande Capacitor utilise, et ne se corrige qu'en passant à Capacitor CLI 9.

**Vérifications :**
- Tout fusionné : 966 tests réussis, types et compilation OK.
- 274 tests SQL réussis.
