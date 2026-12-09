# Intégration des champs et suggestions de villes

Intégration du commit d'Alexis `430ce3b` (`feat/validation-champs`) dans `main` après la PR #42. Les conflits d'import du compte et de liste des tests SQL sont résolus en conservant tous les ajouts : premiers pas, retrait animal, suppression de compte, notifications et rendez-vous Services. Aucun historique Git n'est réécrit et la branche d'Alexis n'est pas modifiée.

## Fonctionnement

Les communes sont proposées après deux lettres ou un code postal complet, via l'API publique Découpage administratif. Seul le texte de recherche est envoyé, sans profil, e-mail ni coordonnées de l'utilisateur. La sélection fournit le centre de la commune, arrondi à deux décimales. Elle ne déclenche pas le GPS et ne remplace pas la position de l'utilisateur. Sans réseau, les champs restent éditables ; les parcours demandant un secteur continuent d'exiger une position confirmée.

Le composant commun est raccordé aux formulaires et recherches apportés par Alexis, notamment compte, animaux, rencontres, garde, annuaire professionnel et alertes perdues. Il respecte le clavier (flèches, Entrée, Échap), les étiquettes des champs, la sélection tactile et les styles du design system.

Les aides de saisie couvrent aussi les montants, poids, coordonnées, téléphone, noms, âges, sites et e-mails. Elles ne prouvent ni l'identité ni la délivrabilité d'une adresse : la confirmation Auth reste nécessaire. Les contrôles de mot de passe côté interface ne remplacent pas les réglages du serveur Auth.

## Corrections d'intégration

- Une ancienne recherche ne peut pas remplacer les suggestions du texte actuel, même si la réponse réseau ignore l'annulation. Une réponse arrivée après la sortie du champ ne rouvre pas la liste. Un formulaire désactivé ne peut pas être modifié par une suggestion encore présente.
- Une ancienne localisation ne remplace plus une commune choisie plus récemment dans la déclaration d'animal perdu.
- Connexion et récupération de compte conservent les formats d'e-mail précédemment acceptés ; les nouveaux contrôles d'inscription ne bloquent pas ces comptes existants.
- Un prénom d'un seul caractère reste admis ; la limite d'âge arbitraire de 40 ans est retirée. Les numéros déjà enregistrés avec séparateurs et les sites en domaine international encodé restent utilisables.
- La liste de suggestions utilise les jetons du design system et le préfixe `app-`.

## Base de données et activation

Le fichier `20261120093835_disposable_email_domains.sql`, absent de `main`, est récupéré depuis la branche d'Alexis. Cette version de migration figure déjà dans l'historique DEV. Les définitions `is_disposable_email` et `reject_disposable_email` ont été relues sur DEV et correspondent au fichier récupéré. Aucun rejeu ni modification distante n'est réalisé pendant l'intégration. La liste de domaines reste celle d'Alexis, avec ses limites de classification ; elle ne détecte pas toutes les adresses temporaires.

La suppression de compte fusionnée en PR #42 reste à déployer et activer séparément selon `docs/Suppression_Compte.md`. L'intégration des champs ne l'active pas. Aucun changement sur les inscriptions publiques, aucun déploiement, aucune nouvelle dépendance.

## Contrôles

Types et compilation ; 301 tests Vitest ; 153 tests SQL PGlite, incluant la suppression de compte et le retrait animal. L'API de communes a aussi été interrogée en lecture seule avec « Lille » pour vérifier la forme de sa réponse.

Dans le navigateur, les vrais composants ont été affichés avec un client simulé à 390 et 1280 px : compte, création d'animal, profil de gardien, profil professionnel, déclaration de disparition. Sélection au toucher sur téléphone et à la souris sur ordinateur ; un titre principal, pas de débordement horizontal ni erreur JS, champs et boutons d'au moins 44 px. Les suggestions sont simulées pour ces contrôles reproductibles. Le support temporaire est supprimé.

Restent à recetter avec les comptes bêta et le prochain build mobile : accès réseau aux suggestions sur appareil réel, clavier natif, sauvegardes réelles des formulaires et éventuelles données anciennes à corriger. Pas de nouveau test de concurrence PostgreSQL pour ce lot : les mécanismes de réservation et de suppression ne sont pas modifiés.

## Guidage vers le premier champ en erreur (3 décembre 2026)

Profil professionnel puis déclaration d’animal perdu :
- après un envoi refusé, un résumé court (`src/validation/ErrorSummary.tsx`) liste les champs à corriger, chacun avec un lien qui amène au champ sans changer l’adresse de la page ;
- le focus va au premier champ en erreur, son étiquette centrée à l’écran (sous l’en-tête, loin du clavier) ; il ne bouge plus pendant la frappe ;
- chaque message est relié à son champ par `Field` (`aria-describedby`, `aria-invalid`) ; toutes les saisies restent en place ;
- les règles ne sont pas dupliquées : le profil pro découpe les contrôles qui existaient déjà, la déclaration d’animal perdu utilise `lostFormProblems`, dont `validateLostForm` dépend aussi. Le serveur vérifie toujours.

## Brouillon du profil professionnel (3 décembre 2026)

En complément de la confirmation de sortie : une modification non enregistrée du profil professionnel est gardée **en mémoire** pour le compte connecté (`src/professionals/profileDraft.ts`).
- Au retour sur l’écran, un encadré « Brouillon non enregistré » le distingue du profil enregistré : « Reprendre le brouillon » ou « Abandonner le brouillon ».
- Jamais dans localStorage, sessionStorage ni en base ; ni photo, ni jeton, ni donnée financière. Un rechargement ou la fermeture le perd, et l’encadré le dit.
- Un seul compte à la fois : ouvrir l’écran avec un autre compte détruit le brouillon ; la déconnexion l’efface (`endSessionMemory`).
- Un enregistrement confirmé l’efface. Si la réponse se perd, le profil est relu : succès annoncé seulement s’il correspond à l’envoi, sinon erreur et saisie conservée ; aucun renvoi automatique.

## Texte agrandi et clavier ouvert (7 décembre 2026)

Écrans prioritaires : profil professionnel, demande de rendez-vous, profil gardien.

- **Mesure** : banc local temporaire (non versionné) avec fausses données, largeur 320 px, tailles de texte multipliées par 1,5 et 2 (simulation du réglage « taille du texte »). Avant : à 200 %, page de 556 px de large sur le profil pro (titre « Mon activité professionnelle », « Voir les demandes reçues », « Utiliser ma position », « Enregistrer mon activité » hors écran) et choix tronqués « Choisir un animal… » dans la demande de rendez-vous. Après : aucun débordement horizontal ni texte coupé sur les trois écrans, à 150 % et 200 %.
- **Design system, sans réduire aucune taille** : les titres et paragraphes passent à la ligne (césure française, `overflow-wrap`) ; sur téléphone, un bouton trop long passe sur deux lignes au lieu de déborder ; le choix affiché d’une liste ou d’une date passe à la ligne au lieu d’être tronqué. Un bouton qui tient reste sur une ligne ; l’ordinateur ne change pas.
- **Clavier ouvert** (hauteur 300 px, focus par un vrai toucher) : la barre d’actions collée se libère déjà quand un champ a le focus ; vérifié sur le profil gardien. Aucun champ caché constaté.
- **Erreurs à atteindre** : profil gardien, résumé des erreurs et focus sur le premier champ refusé (le bouton est en bas, les champs en haut). Demande de rendez-vous, le bouton n’est plus grisé sans explication : un appui signale l’animal ou la prestation manquants sous leur champ et y place le focus ; une erreur d’envoi s’affiche juste au-dessus du bouton.
- **Non vérifié** : vrais téléphones Android et iPhone avec la taille de texte du système (la simulation agrandit les polices, pas les autres dimensions), lecteurs d’écran.
