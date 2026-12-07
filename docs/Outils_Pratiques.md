# Outils pratiques

## Corrections des photos — 7 décembre 2026

La visionneuse réutilise son entrée d'historique lors de la réinstallation de l'effet par StrictMode. Fermer, appuyer deux fois sur Fermer ou démonter réellement la visionneuse ne laisse pas de retour supplémentaire ; son nettoyage ne doit pas annuler une navigation déjà effectuée. Le focus est rendu après réactivation de l'arrière-plan.

Le remplacement d'une photo gardien est confirmé indépendamment de la suppression de l'ancien fichier. Une erreur de nettoyage, renvoyée par Storage ou rejetée par le réseau, conserve le succès du remplacement et fait afficher que le nettoyage n'est pas confirmé. Aucun nouvel upload n'est proposé pour réparer ce seul nettoyage. Ce lot n'ajoute pas de tâche de nettoyage automatique.

Le lot ajoute le partage des profils, les itinéraires vers une commune, l’export des rendez-vous confirmés vers un agenda, une aide et la confirmation de sortie des formulaires modifiés.

## Corrections de la revue

- La confirmation de sortie conserve la destination de navigation et permet de rester puis de retenter Retour. Le bouton Retour Android demande confirmation avant de quitter un formulaire modifié. La fenêtre retient le focus et rend son arrière-plan inactif.
- Le retrait confirmé d’une photo reste présenté comme réussi si le nettoyage du fichier échoue. L’interface indique alors que ce nettoyage n’est pas confirmé. Une réponse incertaine du serveur invite à actualiser le profil.
- L’export agenda utilise le chemin Android natif et le téléchargement sur le web. Sur les autres plateformes natives, le partage de fichier doit être disponible ; sinon une indisponibilité explicite remplace toute annonce de téléchargement réussi. L’export iOS sans partage de fichier reste donc à compléter.
- L’identifiant stable du fichier agenda ne garantit pas l’absence de doublons : le comportement dépend de l’agenda choisi.
- La fenêtre reprend les couleurs, la typographie et les ombres du design existant.

## Validation du 2 décembre 2026

844 tests automatisés réussis, contrôle des types et compilation web réussis. Compilation Java Android réussie. Les tests couvrent notamment les retours successifs, le choix de rester, le focus, Retour Android et le nettoyage de photo en échec.

La vérification dans le navigateur local n’a pas abouti à l’ouverture de la page : elle ne vaut pas validation manuelle. Aucun essai sur téléphone Android ou iPhone n’a été effectué dans cette revue. Aucun changement de base de données ni déploiement distant.

## Aide contextuelle (3 décembre 2026)

La page Aide existante (`#/aide`) gagne une recherche et un accès direct par rubrique ; aucun second centre d’aide.

- **Recherche** : dans les titres et les étapes, sans tenir compte des accents ni des majuscules ; tous les mots tapés doivent être présents. Le nombre de rubriques trouvées est annoncé, « Effacer la recherche » (ou Échap) vide le champ, un état « Aucune rubrique ne correspond » s’affiche sinon.
- **Accès direct** : `#/aide?rubrique=<id>` affiche la page entière, fait défiler jusqu’à la rubrique et place le focus sur son titre ; une valeur inconnue est ignorée. Rubriques : `trouver-garde`, `garde`, `rendez-vous`, `services`, `suivi`, `messages`, `perdu` (`src/app/tools/helpLinks.ts`).
- **Liens ajoutés** (`HelpLink`) :

| Écran | Lien | Rubrique |
| --- | --- | --- |
| Garde, recherche | Aide : trouver une garde | `trouver-garde` |
| Garde, Mes gardes | Aide : suivre une demande | `suivi` |
| Garde, profil de gardien (encadré « Bon à savoir ») | Aide : proposer une garde, étape par étape | `garde` |
| Services, annuaire | Aide : prendre rendez-vous | `rendez-vous` |
| Services, Mes rendez-vous | Aide : suivre une demande | `suivi` |
| Services, Mon activité | Aide : proposer mes services, étape par étape | `services` |

Le contenu décrit seulement ce qui est disponible : aucun remboursement, aucun paiement annoncé comme actif, aucune garantie sur l’import dans un agenda (un test le vérifie). Aucun changement de base.
