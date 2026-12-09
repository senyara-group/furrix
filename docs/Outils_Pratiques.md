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

## Rencontre acceptée dans l’agenda (7 décembre 2026)

- **Quand :** seulement pour une rencontre au statut `accepted` dont le créneau choisi est à venir. Rien pour une proposition en attente, retirée, déclinée, annulée, passée ou qui ne se charge pas.
- **Contenu du fichier :** horaire choisi (UTC, l’agenda l’affiche à l’heure locale), titre « Rencontre : <animal> et <animal> », lieu convenu tel qu’affiché, lien vers la rencontre dans Furrix. Jamais la conversation, le message de la proposition, le nom ou une coordonnée d’un propriétaire.
- **Durée :** elle n’est jamais convenue entre les membres. Aucune durée n’est inventée : le fichier n’a pas de `DTEND` (RFC 5545 : l’événement se termine à son début) et l’écran le dit sous le bouton. Sur Android, l’agenda s’ouvre avec la même heure de début et de fin.
- **Appareil sans ajout possible** (application iOS sans partage de fichier) : message d’indisponibilité qui rappelle la date et le lieu à noter. Rien n’est annoncé comme ajouté.
- `CalendarEvent.ends` devient facultatif ; les gardes et rendez-vous Services gardent leur heure de fin.

## Agenda sur iPhone : état au 7 décembre 2026

- **Application iOS avec partage de fichier** : le fichier `.ics` est proposé dans la feuille de partage ; l’annulation affiche « Ajout à l’agenda annulé » sans rien annoncer d’autre.
- **Application iOS sans partage de fichier** : message d’indisponibilité honnête (avec la date et le lieu à noter pour une rencontre). Aucun téléchargement n’est annoncé. Couvert par des tests automatisés seulement.
- **Safari sur iPhone (web)** : téléchargement du fichier `.ics`, comme sur ordinateur.
- **À faire avec un vrai iPhone** (aucun appareil disponible pour cette revue) : vérifier l’ouverture du fichier dans Calendrier, l’annulation de la feuille de partage, une erreur du partage, et le cas où le partage de fichier n’est pas proposé. Tant que ce fonctionnement n’est pas confirmé sur appareil, le message d’indisponibilité reste en place ; aucun parcours natif iOS supplémentaire n’a été ajouté.
