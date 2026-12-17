# Services — premier lot : annuaire et activité professionnelle

Ce document décrit le premier lot. Le lot suivant, avec créneaux et demandes de rendez-vous, est décrit dans [RendezVousServices.md](RendezVousServices.md) ; les limites « pas de réservation » ci-dessous concernent uniquement ce premier lot.

Ce lot remplace l’écran Services en préparation par un annuaire bêta : vétérinaires, toilettage et éducation. Garde reste un parcours distinct, accessible par lien depuis Services et Mon compte ; aucun fichier de la branche d’Alexis n’est modifié.

## Parcours disponibles

- Rechercher par ville ou code postal, sans demander le GPS. La position actuelle est une option déclenchée explicitement. Le service public de géocodage reçoit uniquement le texte saisi. Les requêtes de recherche de commune ont un délai maximal de 15 secondes et une réponse devenue obsolète est ignorée.
- Filtrer par catégorie et rayon (5, 10, 25, 50 km), consulter les 50 activités les plus proches, puis ouvrir une fiche par lien direct. Les critères appliqués restent en mémoire pendant la navigation dans Services.
- Lire les prestations, tarifs indicatifs, horaires, accès, animaux accueillis et coordonnées professionnelles volontairement publiées. Un tarif non renseigné reste « Tarif à demander ». Les sites externes exigent HTTPS, sans identifiant ni mot de passe ; le lien protège l’onglet d’origine.
- Depuis Mon compte → Mon activité, créer ou éditer son profil professionnel avec les mêmes identifiants. Ce premier lot permet une activité/catégorie par compte. Aucune modification de profiles.role, aucun rôle administrateur, aucun nouveau compte.
- Le profil démarre en pause. Le titulaire choisit explicitement sa visibilité puis enregistre. La mise en pause retire le profil de la recherche et des liens directs. Modifier la ville invalide le secteur précédemment confirmé. La position précise n’est pas renvoyée par l’annuaire.

L’appellation « Activité déclarée » n’est pas un contrôle de diplôme ni un badge vérifié. L’annuaire reste limité aux membres de la bêta active, côté appelant et titulaire. Les conditions et justificatifs pour ouvrir à des professionnels extérieurs restent à décider.

## Base et confidentialité

Migration appliquée sur DEV après accord : `20261119171727_professional_directory.sql`. Elle crée professional_profiles (une ligne par titulaire), une lecture directe réservée au propriétaire via RLS et trois RPC : save_professional_profile, set_professional_active, search_professionals. Les écritures directes client sont révoquées. Les deux fonctions d’écriture ne prennent jamais d’identifiant de propriétaire : elles utilisent auth.uid(). Le JSON des prestations est validé, limité à vingt entrées et reconstruit avec les seules clés autorisées.

La projection de découverte est explicite : identifiant professionnel, nom d’activité, catégorie, ville, présentation, animaux accueillis, horaires, accès, téléphone et site professionnels, prestations et distance arrondie. Elle ne contient ni latitude/longitude, ni e-mail personnel, ni données animales, ni rôle de compte. Une révocation bêta masque les fiches et interdit les opérations du compte révoqué.

Les coordonnées du secteur sont arrondies à deux décimales avant stockage ; ce n’est pas une garantie contre toute estimation géographique. La ville et les coordonnées de contact sont volontairement affichées aux testeurs. Aucun appel au site professionnel, envoi d’e-mail ou appel téléphonique automatique n’est effectué.

Retour arrière : `supabase/operations/rollback_professional_directory.sql`. Il supprime uniquement les objets de ce lot et leurs données de profils professionnels ; prévoir leur sauvegarde si des profils ont été créés. Les comptes, profils personnels, animaux, rencontres et gardes sont conservés.

## Suite du parcours de référence

Les rendez-vous, disponibilités réservables, contre-propositions, messagerie professionnelle, accès d’une équipe à un établissement, vérifications professionnelles et paiements ne sont pas dans ce premier lot. Aucun créneau de démonstration, professionnel fictif ou tarif fictif n’est injecté dans la base. La fiche propose seulement les coordonnées professionnelles fournies par son titulaire et indique qu’aucun rendez-vous n’est réservé dans Furrix.

La carte du prototype n’est pas reproduite sous une apparence géographique trompeuse : ce lot utilise une liste et une recherche de secteur réelle. Un fournisseur cartographique éventuel reste une décision distincte. Mise à jour : la carte schématique des résultats et son fonctionnement sont décrits dans [Services_Carte.md](Services_Carte.md).

## Validation locale

- Vitest : 202/202, dont six nouveaux scénarios Services : ville sans GPS et filtres, panne et reprise, statut et contact d’une fiche, liens externes, publication avec tarif en centimes et secteur, invalidation du secteur après changement de ville.
- SQL PGlite : 95/95, dont six scénarios d’annuaire et leur test parent : propriétaire, projection publique choisie, distance et catégorie, refus anonymes et écritures directes, validation atomique des prestations/liens, pause et révocations, retour arrière puis réapplication.
- PostgreSQL 18.6 jetable : toutes les migrations chargées et les six scénarios de concurrence existants réussis (sept tests avec le parent). Aucune connexion DEV pendant ces tests.
- Types et compilation web : réussis. Navigateur local simulé à 390 et 1280 px : recherche, fiche, formulaire enregistré, un h1, aucun débordement horizontal ni erreur JavaScript, cibles de boutons d’au moins 44 px.
- Le composant Button accepte target/rel pour les liens externes ; le bouton Retour utilise le jeton de cible tactile 44 px.

La PR 32 est fusionnée et la migration est appliquée sur DEV. Restent à réaliser : publication d’un profil depuis l’application avec les vrais comptes, compilation Android/iOS et recette sur appareils. Les sondes SQL d’activation ne remplacent pas cette recette.

Activation DEV le 19 novembre 2026 après accord : migration distante 20261119171727, fichier local aligné sans modification du SQL. RLS active, accès anonyme et écritures directes client refusés ; lecture et recherche vérifiées sous le rôle authentifié du compte bêta, dans une transaction annulée. Aucun profil ajouté. Les conseillers signalent les trois RPC authentifiées prévues ; aucun accès anonyme à ces fonctions. La recette via l’application et les appareils reste à réaliser.

## Identifiant unique des prestations (17 décembre 2026)

**Avant ce changement,** les prestations étaient enregistrées dans le profil, sans identifiant, et une demande de rendez-vous retrouvait sa prestation par son **nom**. Deux prestations au même nom rendaient la réservation impossible (« Prestation indisponible »). Un renommage entre l'affichage et l'envoi faisait aussi échouer la demande.

**Ce qui change** (migration `20261217100000_professional_service_ids.sql`, retour arrière `operations/rollback_professional_service_ids.sql`) :

- **Les prestations existantes reçoivent un identifiant.** Il est stable : modifier le nom ou le tarif ne le change pas. Une prestation **dupliquée** reçoit son propre identifiant.
- **Le serveur refuse les doublons** : deux prestations au même nom (sans tenir compte des majuscules ni des espaces), ou au même identifiant. L'application les bloquait déjà avant l'envoi.
- **Une demande de rendez-vous désigne la prestation par son identifiant** (`p_service_id`), conservé dans `professional_appointments.service_id`. Le rendez-vous garde toujours sa **copie** du nom, de l'unité et du tarif au moment de la demande : les rendez-vous existants ne changent pas quand la prestation est modifiée ou retirée.
- **Les rendez-vous existants sont rattachés à leur prestation** quand son nom n'en désigne qu'une seule. Sinon, ils gardent leur copie, sans référence.

**Compatibilité :**
- Une ancienne version de l'application, encore ouverte, peut toujours demander un rendez-vous par le nom.
- La nouvelle version n'envoie l'identifiant que s'il existe. Elle fonctionne donc aussi avec un serveur pas encore migré.

**Vérifié :**
- 7 tests SQL (`supabase/tests/professional-service-ids.test.mjs`) : création, modification, duplication, doublons, demande par identifiant ou par nom, prestation retirée, retour arrière puis réapplication.
- Tests de l'écran et parcours Playwright des rendez-vous sur une base locale migrée.

**À faire avant DEV :** relire la migration, puis l'appliquer, après accord, comme les autres.
