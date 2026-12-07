-- Empreintes des dossiers financiers et de suppression, à exécuter juste AVANT puis juste APRÈS l'installation.
-- Lecture seule, aucune table de sauvegarde. Seuls des comptages et des md5 sont affichés (aucun identifiant ni texte).
-- La migration ne modifie aucune ligne : les deux exécutions doivent être identiques. Une différence impose de l'expliquer
-- (activité réelle entre les deux exécutions) avant de poursuivre.
begin read only;
select 'sitting_payment_attempts' as dossier,count(*) as lignes,md5(coalesce(string_agg(md5(row_to_json(t)::text),'' order by t.id::text),'')) as empreinte from public.sitting_payment_attempts t
union all select 'sitting_checkout_cancellations',count(*),md5(coalesce(string_agg(md5(row_to_json(t)::text),'' order by t.attempt_id::text),'')) from public.sitting_checkout_cancellations t
union all select 'sitting_checkout_refusal_closures',count(*),md5(coalesce(string_agg(md5(row_to_json(t)::text),'' order by t.attempt_id::text),'')) from public.sitting_checkout_refusal_closures t
union all select 'sitting_payment_events',count(*),md5(coalesce(string_agg(md5(row_to_json(t)::text),'' order by t.event_id),'')) from public.sitting_payment_events t
union all select 'sitting_payment_resolutions',count(*),md5(coalesce(string_agg(md5(row_to_json(t)::text),'' order by t.id::text),'')) from public.sitting_payment_resolutions t
union all select 'sitting_payment_operators',count(*),md5(coalesce(string_agg(md5(row_to_json(t)::text),'' order by t.user_id::text),'')) from public.sitting_payment_operators t
union all select 'sitting_requests_avec_tentative',count(*),md5(coalesce(string_agg(md5(row_to_json(t)::text),'' order by t.id::text),'')) from public.sitting_requests t
 where exists(select 1 from public.sitting_payment_attempts a where a.sitting_id=t.id)
union all select 'account_deletions',count(*),md5(coalesce(string_agg(md5(row_to_json(t)::text),'' order by t.user_id::text),'')) from public.account_deletions t
union all select 'sitter_stripe_accounts',count(*),md5(coalesce(string_agg(md5(row_to_json(t)::text),'' order by t.user_id::text),'')) from public.sitter_stripe_accounts t
order by 1;
rollback;
