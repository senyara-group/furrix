# Outils pratiques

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
