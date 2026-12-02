# Diagnostics des appels Stripe de paiement

Le module serveur partagé sitting-stripe-diagnostics.ts fournit une projection d'erreur fermée pour les appels de création Checkout, d'inspection, d'expiration et de relecture d'un événement signé. Les quatre points d'entrée serveur raccordent cette projection au journal Supabase. L'inscription gardien conserve son diagnostic distinct.

## Champs du journal

- event : sitting_stripe_error ;
- operation : platform, create_session, read_session ou expire_session ;
- http_status : statut HTTP ou null si aucune réponse ;
- code : code Stripe dans une liste fermée, sinon type d'erreur dans une liste fermée, sinon stripe_error ; network_error pour une coupure, invalid_response pour un corps illisible ou non objet ;
- request_id : en-tête Stripe Request-Id seulement s'il respecte le format req_ et la limite de longueur, sinon null.

Aucune clé, URL, référence de garde, compte Connect, identifiant de session Checkout, montant, contenu de webhook, message libre, paramètre d'erreur, corps de réponse ou exception brute n'est journalisé. Les réponses réussies ne produisent pas de journal dans ce module. Une erreur de journalisation est absorbée sans changer le résultat métier.

Le nom de la fonction Supabase qui produit le journal permet de distinguer Checkout, annulation, intervention opérateur et réception des événements, même quand elles relisent toutes une session Stripe.

## Interprétation et limites

Un diagnostic n'est **jamais une preuve financière**. Un HTTP 400, invalid_request_error ou l'absence de session dans Furrix n'autorise ni clôture ni nouvelle création. La procédure exceptionnelle de revue humaine reste celle de Paiements_Refus_Creation.md. Les clés d'idempotence, montants, échéances et règles d'accès ne changent pas.

La réponse publique reste générique ; le diagnostic est exclusivement serveur. Un POST d'expiration dont la réponse est perdue est toujours suivi de la relecture existante ; il n'est pas rejoué par le module de diagnostic. Une panne de journal n'empêche pas cette relecture.

Couverture limitée aux erreurs réseau, HTTP et de décodage des appels raccordés. Ce lot ne journalise pas les refus d'authentification, les échecs de signature webhook, les erreurs SQL, les incohérences métier d'une réponse JSON valide ni tous les appels d'inscription/capacités gardien. Aucun journal ne doit être interprété comme une liste exhaustive des tentatives Stripe.

Référence de consultation : [journaux des fonctions Supabase](https://supabase.com/docs/guides/functions/logging).

## Livraison

Pas de migration, dépendance ou configuration ajoutée. Aucun déploiement ni activation effectué par ce développement. Après fusion, les quatre fonctions concernées pourront être déployées depuis la même révision, en conservant leurs réglages JWT et interrupteurs actuels. La réception des événements signés doit rester disponible pour les livraisons tardives.

Validation locale : suite applicative 832 tests, dont 22 scénarios de diagnostic ; TypeScript et build réussis ; vérification Deno des quatre points d'entrée et lint des huit fichiers serveur réussis. Les deux derniers ajustements ne concernent que les types des tests, avec recontrôle TypeScript et des 22 scénarios. SQL et concurrence non relancés : aucune modification SQL. Aucun appel Stripe réel ni essai sur appareil.
