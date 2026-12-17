# Messages : recherche et brouillons

La boîte Messages permet de rechercher les conversations chargées par prénom du propriétaire ou nom d’un des deux animaux, sans tenir compte des accents et de la casse. Chaque mot saisi doit correspondre. La limite serveur existante de 100 conversations demeure ; une note l’indique si elle est atteinte. Le tri reste celui de la base : activité récente en premier.

Actualiser permet de relancer la lecture sans quitter la liste. Une panne réseau conserve les dernières conversations avec une indication d’actualisation indisponible. Un refus d’accès ou une erreur non identifiée retire la liste en mémoire ; aucun accès refusé n’est masqué par l’affichage d’un cache. Les actualisations automatiques existantes restent suspendues lorsque l’onglet est caché.

Un brouillon distinct par match reste disponible lors du retour à la liste ou d’un changement d’écran. La liste affiche son aperçu et le badge Brouillon. L’envoi confirmé l’efface. L’identifiant de requête reste attaché au brouillon : un retour à la liste après une réponse perdue ne recrée pas une demande distincte lors du nouvel essai avec le même texte.

Les brouillons restent uniquement en mémoire dans la session authentifiée. Ni stockage web, ni base, ni transmission de texte avant Envoyer. Déconnexion, fermeture de l’application ou rechargement les effacent. Ils ne se synchronisent pas entre appareils. Le fournisseur est recréé pour une nouvelle session ; aucun brouillon n’est partagé entre comptes.

Pas de nouveaux marqueurs lu/non lu, accusés de lecture ou push de messages dans ce lot. La réception réelle et le clavier Android/iOS restent à vérifier lors de la recette collective. Le raccordement notifications Android déjà activé conserve son périmètre animaux perdus.

Validation : cinq nouveaux scénarios (recherche, panne réseau et reprise, accès refusé, brouillon et identifiant conservés après navigation, isolation par match/session). Suite Vitest complète : 196 tests. Contrôle des types et compilation web réussis. Navigateur local simulé à 390 et 1280 px : recherche et retour à la liste après rédaction, un titre principal, aucun débordement horizontal ni erreur JavaScript. Pas de nouvelle migration métier ni de modification de Supabase pour Messages.

La branche reprend aussi le commit de traçabilité de l’activation push DEV : les versions locales des migrations sont alignées sur celles attribuées par Supabase, et la migration d’infrastructure du minuteur est conservée. Ce suivi avait été publié après le commit fusionné dans la PR 30. Il ne faut pas réappliquer les migrations déjà présentes sur DEV.

## Filtres, lignes enrichies et retour depuis une conversation (25 novembre 2026)

Filtres « Toutes », « Rencontres », « Garde » et « Services » en tête de la boîte. « Toutes » mélange les trois catégories, de l’échange le plus récent au plus ancien ; chaque ligne indique sa catégorie.

Le tri utilise uniquement la date du dernier message. Les conversations sans échange restent après celles ayant des messages, même si une garde ou un rendez-vous est prévu dans le futur. Trois tests de régression couvrent les catégories Garde, Services et Rencontres ; ils échouent sans cette correction.

Chaque ligne montre l’interlocuteur, le statut (proposition, garde ou rendez-vous) et le badge Brouillon s’il y a lieu, une ligne de contexte (« Rencontre · avec Oscar », « Garde · ton gardien · période », « Services · prestation · créneau »), le dernier message ou le brouillon, et la date du dernier échange à droite (heure, « Hier », jour de la semaine ou date). Le design system gagne pour cela une propriété `aside` sur `ResultRow`. Les noms longs tiennent sur deux lignes, le contexte et le dernier message sur une ligne chacun, coupés par des points de suspension (mots sans espace compris).

La recherche couvre les trois catégories (propriétaire et animaux, gardien, établissement et prestation) et ne porte que sur le filtre choisi. Filtre et recherche restent en mémoire de session, comme les brouillons, et sont retrouvés au retour d’une conversation. Les conversations de garde et de services ouvertes depuis Messages portent `depuis=messages` : leur retour (en-tête et barre du téléphone) ramène à Messages au lieu de Mes gardes ou de la demande.

Chaque catégorie a son propre état. Une catégorie en panne est nommée dans l’alerte (« Les autres catégories restent à jour ») sans masquer les autres ; un filtre sur une catégorie en panne n’affiche jamais un faux « Pas encore de conversation ». Une catégorie vide propose son action (découvrir des compagnons, trouver un gardien, voir les services). La note de limite à 100 conversations vaut pour chaque catégorie.

Lu / non lu : non traité dans ce lot. Il faut une migration (marqueur de lecture par participant et par conversation, exposé par les trois fonctions de liste), à faire séparément.

Validation : huit scénarios dans `src/meetings/messages-inbox.test.tsx`, trois tests existants adaptés (liens `depuis=messages`, titre d’erreur partielle). Suite Vitest complète : 344 tests. Contrôle des types et compilation web réussis. Aperçu local avec données simulées à 375 et 1280 px : textes longs, filtres, recherche, brouillon puis retour, sans débordement horizontal ni erreur JavaScript. Pas de migration Supabase.

## Anciens messages et recherche dans les longues conversations (17 décembre 2026)

Rencontres, garde et rendez-vous partagent le même outil (`useOlderMessages`, `src/meetings/threadTools.tsx`).

**Avant ce changement,** les conversations de garde et de rendez-vous affichaient seulement leurs 50 derniers messages. Seules les rencontres permettaient de remonter plus loin.

**Ce qui change :**

- **« Charger les messages précédents » en haut du fil,** tant qu'il en reste. Chaque clic charge 50 messages de plus. Le message qui était en haut reste en vue, les précédents s'affichent au-dessus. En cas d'échec, un message apparaît avec « Réessayer », et les messages déjà affichés restent.
- **Chercher dans toute la conversation.** Si l'historique n'est pas entièrement chargé, la recherche le dit et propose ce bouton. Il charge tout l'historique, jusqu'à 2 000 messages, et la recherche porte alors sur l'ensemble.
- **Touche Entrée dans la recherche :**
  - Entrée affiche le résultat plus ancien, Maj+Entrée le plus récent.
  - Sur téléphone, la première Entrée (touche « Rechercher » du clavier) valide la recherche et referme le clavier, sans sauter le premier résultat.
  - Entrée n'agit pas pendant la saisie d'un mot (clavier prédictif, accents), et n'envoie jamais le formulaire autour.
- **Actualisation :** les messages arrivés depuis la dernière actualisation sont lus du plus ancien au plus récent. Une rafale de plus de 50 messages n'en perd plus aucun en garde ni en rendez-vous.

**Vérifié :**
- Tests de l'écran : pages successives jusqu'au début de la conversation, recherche dans tout l'historique, échec puis nouvel essai, touche Entrée.
- Parcours Playwright avec une conversation de rendez-vous de 130 messages, sur ordinateur et sur le profil téléphone (`e2e/messagerie-historique.spec.ts`).
