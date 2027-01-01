# Annulations payées — interfaces sandbox

Le flag VITE_SITTING_TEST_PAID_CANCELLATION doit valoir exactement true et
VITE_SUPABASE_URL doit désigner le projet DEV jemikzqgbpaivlujnfgl. Sinon
le parcours fermé actuel est conservé. N'activer ni l'interface ni la route
dans un environnement de production.

- Propriétaire et gardien : lecture du dossier partagé, simulation calculée
  par le serveur, soumission explicite, puis relecture du statut enregistré.
  Aucune transition de la réservation n'est déduite du devis ou du résultat Stripe.
- Opérateur : file chargée à la demande dans le suivi des paiements, pagination
  serveur, options définies par les droits et l'état serveur, confirmation distinctive
  pour valider/refuser et pour exécuter. Pas de commande si l'exécution est verrouillée.
- En cas de retour réseau incertain : relecture obligatoire avant nouvelle action.
  Référence de simulation conservée dans la session du navigateur pour les retries.
- Les tests UI mockent le transport Supabase ; ils ne sollicitent aucun compte Stripe.

Dépend du socle, du registre de revue et de l'adaptateur de remboursement ainsi que
des routes sandbox. Voir Paiements_Annulation_Raccordement_Sandbox.md pour les
prérequis serveur, l'activation séparée et les conditions de recette DEV.
