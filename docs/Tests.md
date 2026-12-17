# Lancer les tests

Tout tourne en local ou sur le runner GitHub. **Aucune commande ne vise Supabase DEV** : les parcours et la concurrence utilisent une base Docker jetable.

## Prérequis (machine neuve)

- Node.js 22 ou plus, puis `npm ci` à la racine.
- Docker Desktop démarré (ou le service Docker sous Linux), seulement pour les parcours Playwright et la concurrence PostgreSQL.

## Commandes

| Commande | Ce qu'elle vérifie | Docker |
|---|---|---|
| `npm run typecheck` | TypeScript de l'application | non |
| `npm run typecheck:e2e` | TypeScript des parcours Playwright | non |
| `npm run lint` | ESLint (code inutilisé, règles React) | non |
| `npm test` | Tests unitaires Vitest | non |
| `npm run test:mobile` | Configuration Android et iOS | non |
| `npm run test:sql` | Migrations, RLS et fonctions SQL sur PGlite (installe `supabase/tests` au premier lancement) | non |
| `npm run build` | Construction de production | non |
| `npm run check` | Tout ce qui précède, à la suite | non |
| `npm run e2e:setup` | Installe Chromium, démarre la base Supabase locale et écrit `.env.e2e.local` | **oui** |
| `npm run test:e2e` | Parcours Playwright (ordinateur, puis profil Pixel 7 pour les tests `@mobile`) | **oui** |
| `npm run test:sql:pg` | Concurrence sur un vrai PostgreSQL, avec `FURRIX_TEST_PG_URL` et `FURRIX_TEST_PAIRS` | **oui** |
| `npm run e2e:stop` | Arrête la base locale des parcours | **oui** |

### Parcours Playwright

```
npm run e2e:setup
npm run test:e2e
```

- Si la base locale n'est pas prête, la configuration s'arrête avec un message qui renvoie à `npm run e2e:setup`.
- Lancer un seul fichier : `npx playwright test e2e/rencontres.spec.ts`.
- Rapport après un échec en CI : artefact `rapport-playwright` de l'exécution GitHub.

**Base locale des parcours.** `scripts/e2e-supabase.mjs` copie la configuration Supabase dans `.e2e/` sans toucher au dépôt. Dans cette copie, il active :
- la boîte mail de test Mailpit (`E2E_MAIL_URL`) ;
- les fonctions Edge, dont la suppression de compte ;
- les liens d'e-mail vers `127.0.0.1:5174`.

Les réglages de l'application (bêta privée, documents d'utilisation, pas de carte) sont fixés dans `.env.e2e.local` : les parcours ne dépendent pas du `.env.local` de la machine.

**Deux serveurs.** L'application tourne en bêta privée sur le port 5174, comme DEV. Une seconde copie, sans bêta privée, tourne sur le port 5175 pour l'inscription ouverte (projet `inscription`).

| Fichier | Parcours |
|---|---|
| `compte.spec.ts` | Invitation bêta, mot de passe et notice ; lien d'invitation invalide ; inscription fermée sans invitation ; mot de passe oublié par e-mail ; lien de récupération déjà utilisé ou expiré : « Lien indisponible » et nouveau lien proposé ; suppression du compte, avec mauvais mot de passe puis confirmation |
| `inscription-publique.spec.ts` | Inscription ouverte : trois déclarations obligatoires, conditions tracées côté serveur, « Avant de continuer » pour un compte sans acceptation ; accès encore fermé côté serveur : message explicatif après acceptation |
| `garde.spec.ts` | Demande de garde depuis la fiche, notification au gardien, acceptation (arrêt avant le paiement), refus avec confirmation, notifications lues |
| `professionnels.spec.ts` | Création et modification du profil pro (prestations dupliquées, nom en double refusé, identifiants stables), recherche par ville, par nom et par position, profil en pause absent de la recherche |
| `messagerie-historique.spec.ts` | Conversation de 130 messages : messages précédents par pages, recherche dans tout l'historique |
| `chargement-erreur.spec.ts` | Écran qui ne charge pas : message et « Réessayer » |
| `rendez-vous.spec.ts`, `creneaux-groupes.spec.ts`, `rencontres.spec.ts`, `animaux-perdus.spec.ts`, `photos.spec.ts` | Parcours existants |

Le service public des communes est simulé dans les tests : aucun appel réseau ne sort de la machine.

### Concurrence PostgreSQL

La base locale des parcours écoute sur le port 54322 et accepte 100 connexions. Le test ouvre environ 2 connexions par paire, donc on reste à **20 paires** :

```
FURRIX_TEST_PG_URL=postgres://postgres:postgres@127.0.0.1:54322/postgres FURRIX_TEST_PAIRS=20 npm run test:sql:pg
```

Sous PowerShell :

```
$env:FURRIX_TEST_PG_URL='postgres://postgres:postgres@127.0.0.1:54322/postgres'; $env:FURRIX_TEST_PAIRS='20'; npm run test:sql:pg
```

## Vérifications automatiques sur GitHub

Le fichier `.github/workflows/verifications.yml` tourne à chaque pull request et à chaque push sur `main`. Il comprend trois tâches :

1. **TypeScript, lint, tests unitaires et build** : `typecheck`, `typecheck:e2e`, `lint`, `test`, `test:mobile` et `build`.
2. **Tests SQL (PGlite)** : `test:sql`.
3. **Parcours Playwright et concurrence PostgreSQL** : `e2e:setup`, `test:e2e`, puis la concurrence à 20 paires.

Aucun secret n'est nécessaire. Pour rendre ces vérifications obligatoires avant une fusion, il faut une règle de protection de `main` dans les réglages GitHub du dépôt ; elle est à poser par un administrateur.
