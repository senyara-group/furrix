# Raccordement annulation payée — DEV sandbox uniquement

Dépend du socle #120, du registre de revue #122 et de l'adaptateur #123.
L'adaptateur est repris à l'identique sur la branche de raccordement pour
permettre une recette autonome ; à l'intégration, ne pas dupliquer ses commits.

La route `sitting-paid-cancellation-sandbox` est préparée mais désactivée
dans config.toml. Elle vérifie le JWT via Auth, extrait l'identité/session
vérifiées et appelle exclusivement les RPC service_role. Le client ne passe
que les références, le curseur borné et une décision explicite ; aucun
montant, identité, politique, secret, statut Stripe ou bail n'est accepté.
Une politique JSON serveur explicite doit être fournie, sans valeur par défaut.

Verrous d'activation DEV (non configurés ici) :
- projet Supabase DEV Furrix exact, clé Stripe sk_test, recette de paiement
  activée et `FURRIX_STRIPE_PAID_CANCELLATION_SANDBOX_ENABLED=true` ;
- `FURRIX_STRIPE_PAID_CANCELLATION_POLICY` : objet versionné contenant
  owner/sitter et règles par palier standard (refund_basis_points /
  refund_application_fee). Ne pas choisir de valeurs tant que les règles
  commerciales et le montage des versements ne sont pas validés ;
- **exécution distincte** : `FURRIX_STRIPE_PAID_REFUND_EXECUTION_ENABLED=true`
  et récepteur post-paiement de test activé/configuré (PR #121).
  Un secret configuré n'est pas preuve d'une destination Stripe fonctionnelle :
  vérifier la livraison signée en DEV avant toute activation.
- interface client : flag VITE_SITTING_TEST_PAID_CANCELLATION=true, URL DEV.
  Le flag de l'interface ne confère aucun droit.

Lecture participant : seuls les dossiers soumis sont partagés ; les devis
privés restent invisibles à l'autre personne. Liste opérateur bornée et
paginée, droits vérifiés, pas d'identité ni d'identifiant Stripe public.
Validation opérateur et exécution de test sont deux actions séparées.
L'état d'observation Stripe ne confirme jamais une annulation de la garde.

Recette actuelle : doubles Stripe, SQL PGlite isolé, tests route et UI.
Aucun déploiement, changement de secrets, migration distante ni appel Stripe
réel. La recette Deno et l'intégration sandbox hébergée restent à réaliser
après validation du montage Connect, du gel des versements et des règles.
