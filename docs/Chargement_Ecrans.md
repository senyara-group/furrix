# Chargement des écrans et pages qui échouent

## Ce qui est chargé à la demande

Au démarrage, l'application charge l'accueil, la navigation et la connexion, plus React et Supabase, qui sont dans des fichiers à part et restent en cache d'une version à l'autre.

Ces espaces sont chargés à l'ouverture, puis préchargés en arrière-plan 1,5 s après la connexion :
- Rencontres, Messages et Garde ;
- Mes animaux, Mon compte (avec le suivi des paiements), Animaux perdus et l'Aide.

Ces éléments ne sont chargés qu'à leur ouverture :
- Services ;
- la carte (mapbox-gl) ;
- la page de diagnostic mobile.

## Quand un écran ne charge pas

- **Pas d'écran blanc.** Chaque page est protégée (`PageBoundary`, dans `src/app/loadFailure.tsx`). Si son fichier ne charge pas, à cause d'une coupure réseau, ou si l'affichage plante, la page affiche un message avec un bouton **Réessayer**. L'en-tête, les onglets et les autres pages restent utilisables.
- **Réessayer recharge vraiment le fichier.** `retryableLazy` remplace `React.lazy`, qui garde un échec en mémoire jusqu'au rechargement complet de la page.
- **Dernier filet :** une erreur qu'aucune page ne rattrape affiche aussi ce message (`src/main.jsx`).

## Quand une nouvelle version est mise en ligne

Les fichiers d'une version portent une empreinte dans leur nom. Après une mise en ligne, une personne qui avait déjà l'application ouverte peut demander un écran dont l'ancien fichier n'existe plus.

L'application relit alors la page d'accueil servie, sans cache, et compare son fichier principal à celui qui est ouvert.
- **S'ils diffèrent,** le message devient « Une nouvelle version de Furrix est disponible », avec un bouton **Mettre à jour** qui recharge la page. Les brouillons enregistrés sur l'appareil sont conservés.
- **Sinon,** c'est le message de connexion avec « Réessayer ».

Dans l'application mobile, les fichiers sont livrés avec l'application. Ce cas ne s'y produit pas : une coupure réseau donne seulement « Réessayer ».

## Vérifié (17 décembre 2026)

- Tests unitaires : `src/app/loadFailure.test.tsx` (échec puis nouvel essai, erreur d'affichage limitée à la page, nouvelle version détectée).
- Parcours Playwright, sur ordinateur et sur le profil téléphone : `e2e/chargement-erreur.spec.ts`. Le fichier de l'Aide est coupé ; « Réessayer » ouvre ensuite la page.
- Construction de production servie en local, avec une mise en ligne simulée pendant que l'application est ouverte : nouveau fichier principal et ancien fichier de Services supprimé. Le message de mise à jour s'affiche, et après « Mettre à jour » la page Services s'ouvre avec la nouvelle version.
