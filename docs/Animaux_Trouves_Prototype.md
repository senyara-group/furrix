# F18 — Assistance pour un animal trouvé

Depuis Animaux perdus, ouvrir « Animal trouvé ». Sécurité, recherche volontaire par commune exacte et espèce, correspondances indicatives parmi les alertes accessibles au compte courant, puis ouverture de l'alerte existante pour une observation privée. Toutes les pages peuvent être parcourues même si une première page ne contient aucune correspondance. Le curseur suit la réponse du RPC, non les résultats filtrés. Les alertes clôturées, retrouvées et personnelles sont écartées. Un changement des critères invalide toute réponse tardive. Le retour depuis une fiche conserve la recherche en mémoire tant que le compte et l’onglet restent les mêmes.

La recherche réutilise `list_lost_alerts`, sans nouveau stockage, géolocalisation, modification de droits ou envoi automatique d'observation. Aucun changement de schéma ni accès aux fichiers d'identification. Un résultat est une suggestion, jamais une identification. Une recherche infructueuse ne prouve pas l'absence de propriétaire : l'orientation vers les services compétents reste disponible, même sans backend de recherche.

**Limites prototype :** la recherche dépend de la commune enregistrée (pas de rayon, pas de reconnaissance d'image), de la disponibilité et des droits du RPC. Une annonce autonome de trouvé, le rapprochement avancé, le suivi refuge/fourrière et la gestion du transfert d'identification restent à développer après validation du contrat métier. Ne pas traiter une orientation comme une cession ou une réponse officielle. Tester exclusivement avec des données fictives ; aucune nouvelle diffusion, migration ou opération distante nécessaire.

Branche empilée sur le correctif #127 : ne pas fusionner séparément dans main avant le correctif.
