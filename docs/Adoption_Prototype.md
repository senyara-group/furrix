# Adoption — prototype V1 (GC-10 / F19–F20)

## Démarrer

Depuis la branche de cette PR, avec les dépendances du dépôt installées :

```bash
VITE_FURRIX_APP=adoption-preview npm run dev -- --host 127.0.0.1
```

Ouvrir l’URL locale indiquée par Vite. Ce mode est réservé à Vite DEV : en build
de production, le sélecteur le refuse. Il ne modifie ni l’entrée produit normale,
ni AppShell, ni le schéma Supabase. Aucun compte, secret, accès réseau ou achat
n’est nécessaire pour le parcours adoption. Les structures et animaux sont
inventés et signalés comme tels, sans photo ni identifiant réel.

## Scénario de démonstration

1. Côté futur adoptant : filtrer par espèce et ville, ouvrir une fiche.
2. Lire l’engagement, cocher la confirmation, envoyer une demande.
3. Passer côté refuge. Vérifier qu’un autre refuge ne voit pas la demande.
4. Proposer une rencontre ou refuser la demande.
5. Revenir côté adoptant et observer le statut ; retirer la demande.
6. Essayer de déposer quatre demandes : le quatrième dossier est refusé
   tant que trois demandes restent actives. Une place se libère après retrait ou refus.
7. Réinitialiser la démonstration ou recharger la page.

## Portée

Le contrat local sépare les fiches et les demandes, filtre les annonces non
contrôlées et les animaux trop jeunes, empêche les doublons actifs et applique
les transitions selon le refuge concerné. Les mêmes fonctions sont testables
indépendamment de l’interface. Les contrôles locaux ne sont **pas** des preuves
d’autorisation serveur, de contrôle I-CAD ou de vérification humaine. La sélection
des rôles est une simulation ; il n’existe pas de comptes refuges réels.

Étapes suivantes pour intégrer F19–F20 dans le produit : rôles et contrôle des
structures, stockage sécurisé avec autorisation serveur, limite atomique de trois
demandes, pièces et vérification d’annonce, sensibilisation complète, certificat
et délai de réflexion, suivi après adoption et transfert autorisé de carnet.
Les règles restant à arbitrer dans Y09 ne sont pas figées par ce prototype.
Aucune adoption finale ni transaction n’est possible ; aucun montant ni commission
n’est inventé. Les éventuels frais se règlent directement à la structure.

## Recette

```bash
npm run typecheck
npm test -- --run src/adoption/adoption.test.tsx src/app/entry.test.ts
npm test
npm run build
```

Les tests d’interface utilisent jsdom et les fixtures ci-dessus. Ils ne constituent
pas une recette multi-comptes, appareil physique, E2E Supabase ou production.
