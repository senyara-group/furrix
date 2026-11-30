# Champs maison : listes de choix, calendrier, zones de texte

Plus aucun menu déroulant ni sélecteur de date du système (Windows, Android, iOS) dans l’application : les trois contrôles sont dessinés par Furrix, dans le design system (`src/design-system/components/Pickers.tsx` et `Form.tsx`).

## Liste de choix — `Select`

- Un champ de 52 px qui ouvre une liste sous lui (ou au-dessus quand la place manque en bas d’écran), avec une coche sur le choix courant.
- Même interface qu’une liste native : enfants `<option value>`, `value`, `onChange(e)` avec `e.target.value`, `name` (champ caché pour les formulaires), `disabled` (y compris dans un `fieldset` désactivé). Les appels existants n’ont pas changé.
- Accessibilité : rôle `combobox` relié à son `Field`, liste `listbox`. Clavier : flèches, Début/Fin, Entrée ou Espace pour choisir, Échap pour fermer, Tab pour valider, lettres tapées pour aller à un choix. Les options désactivées sont sautées.
- Utilisée partout : Mes animaux (espèce, sexe, objectif, gabarit), Garde (animal, formule), Services (catégorie du profil pro, demande de rendez-vous, autre créneau), Animaux perdus (animal, rayons).

## Calendrier — `DateField`

Le calendrier créé pour les rencontres et la garde (`SlotField`) est devenu un composant du design system :

- mode `date` (jour seul, choix direct) ou `datetime` (le jour, puis l’heure) ;
- bornes `min` / `max` incluses : jours et heures hors bornes grisés, mois inaccessibles bloqués ;
- heures proposées : `DAY_HOURS` (8 h à 19 h) ou `halfHours(de, à)` ;
- `clearable` ajoute « Effacer » pour un champ facultatif ;
- pour une date passée (seulement `max`), le calendrier se place sur l’heure la plus récente.

Branché partout où il y avait un sélecteur du système : indisponibilités du gardien (Du / Au), début d’un créneau professionnel (demi-heures de 7 h à 21 h 30), animaux perdus (« Vu pour la dernière fois », « Date de l’observation », demi-heures de la journée, jamais dans le futur). `SlotField` (rencontres, garde) l’utilise désormais, sans changement de comportement.

## Zones de texte — `Textarea`

Taille fixe au départ, sans poignée de redimensionnement : la zone s’agrandit d’elle-même quand on écrit (jusqu’à 60 % de la hauteur d’écran, puis défilement interne). Aucun appel n’a eu à changer.

## À reporter

Ces trois comportements sont à reporter dans l’artefact « Plein air » (source de vérité du design system).

## Validation

- Vitest : 390/390, dont 6 nouveaux tests (`src/design-system/pickers.test.tsx`) et des aides de test `chooseValue`, `optionsOf`, `pickDate` (`src/test/pickers.ts`) ; les tests qui modifiaient une liste ou une date native passent par ces aides.
- Contrôle des types et compilation web réussis.
- Aperçu local à 375 px : liste ouverte et choix, calendrier passé (jour puis heure, heures futures grisées), zone de texte qui grandit avec un long texte, calendrier qui tient dans l’écran. Non vérifié sur un vrai téléphone.

## Intégration avec l’agenda professionnel (30 novembre 2026)

Le formulaire `PublishSlotForm` est partagé par « Mes créneaux » et l’agenda, avec le même calendrier et les mêmes contrôles de date future et de durée. Le mode `allowCustomTime` conserve le choix de toute minute de la journée : saisie séparée des heures (0 à 23) et minutes (0 à 59), puis validation explicite. Les raccourcis proposent des demi-heures sur toute la journée, remplaçant la limite initiale de 7 h à 21 h 30. Les bornes restent appliquées, y compris après la dernière demi-heure disponible d’un jour. Les heures inexistantes lors du changement d’heure ne sont pas validées par la saisie précise.

Le cache `tsconfig.tsbuildinfo` est exclu de Git. Les tests de publication depuis l’agenda utilisent le nouveau calendrier et vérifient les horaires 9 h 15 et 22 h. Les chiffres de validation ci-dessus concernent la branche initiale, avant intégration.

Validation de l’intégration : 654 tests applicatifs réussis, contrôle TypeScript et compilation web réussis. Aucun essai sur appareil dans ce lot.
