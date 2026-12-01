-- À lancer uniquement par un opérateur autorisé, après application séparée des migrations.
-- Observation à l'instant de lecture : aucun appel Stripe et aucune résolution métier.
begin read only;
select * from public.list_sitting_payment_reviews(50);
rollback;
