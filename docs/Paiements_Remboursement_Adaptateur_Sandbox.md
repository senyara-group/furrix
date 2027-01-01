# Adaptateur de remboursement Stripe Connect — préparation sandbox

Primitive serveur sans endpoint ni appelant, testée exclusivement avec fetch
simulé. Ne pas activer avant validation du circuit de paiement/versement,
des conditions commerciales, des droits opérateur et de la recette DEV.
Elle exige la commande durable de revue (voir PR dépendant de #120), ainsi
qu'une callback de revalidation serveur du même bail ET de l'habilitation.

Le verrou accepte uniquement le projet Supabase DEV Furrix, une clé sk_test,
le compte plateforme sandbox attendu et une commande positive, bornée et
encore sous bail. GET du PaymentIntent et de sa charge capturée (carte, EUR,
montant et commission attendus, compte Connect exact), GET de la liste des
remboursements et des litiges. Si un quelconque antécédent existe, même clos
ou échoué, ou si la preuve est incohérente, arrêt pour revue humaine.
Ce choix conservateur n'est pas un barème ni une interdiction commerciale.

Le POST de test futur fixe explicitement le montant et le booléen
refund_application_fee, sans reverse_transfer (paiement direct Connect).
La clé d'idempotence dépend de la référence durable de commande, pas du
bail renouvelé. Relecture GET du même Refund avant projection du seul reçu
technique. Une réponse incertaine ne déclenche jamais une seconde opération
aveugle : réutiliser seulement la même commande bornée, en relisant les
antécédents. Si un objet a déjà été observé ou identifié, revue humaine.

Stripe peut retirer les clés d'idempotence après 24 h ; la fenêtre locale
maximale est 23 h. Les GET ne constituent pas un verrou atomique sur les
actions externes de l'utilisateur du compte connecté. Il faut résoudre ce
risque opérationnel (ainsi que la configuration du gel des versements) avant
d'activer un flux, même si Stripe protège le total remboursable. Un statut
succeeded du Refund ne prouve pas l'issue de la garde ni la commission
effectivement restituée. Aucun paiement, remboursement, transfert ou
déploiement n'a été exécuté dans ce lot.

Sources Stripe : https://docs.stripe.com/api/idempotent_requests ;
https://docs.stripe.com/api/refunds/create ;
https://docs.stripe.com/api/refunds/list ;
https://docs.stripe.com/api/disputes/list .

L'orchestrateur `sandboxRefundWorkflow` ne reçoit que la référence du
dossier et des callbacks serveur (claim/revalidate/finish). Environnement
fermé : même la prise de bail est interdite. Une réponse de fin perdue ne
déclenche pas de second POST dans cette invocation et ne confirme pas
l'observation ; seuls les états bornés de la base sont retournés.
