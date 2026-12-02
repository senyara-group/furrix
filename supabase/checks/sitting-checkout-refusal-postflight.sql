begin read only;
do $$
declare role_name text;
begin
 if not exists(select 1 from pg_class where oid='public.sitting_checkout_refusal_closures'::regclass and relrowsecurity) then
  raise exception 'RLS absente';end if;
 foreach role_name in array array['anon','authenticated','service_role'] loop
  if has_function_privilege(role_name,'public.close_rejected_sitting_checkout(uuid,uuid,uuid,jsonb)','EXECUTE')
   or has_table_privilege(role_name,'public.sitting_checkout_refusal_closures','INSERT')
   or has_table_privilege(role_name,'public.sitting_checkout_refusal_closures','UPDATE')
   or has_table_privilege(role_name,'public.sitting_checkout_refusal_closures','DELETE') then
   raise exception 'Accès applicatif excessif : %',role_name;end if;
 end loop;
 if exists(select 1 from pg_proc where oid='public.close_rejected_sitting_checkout(uuid,uuid,uuid,jsonb)'::regprocedure
  and (prosecdef or not coalesce(proconfig @> array['search_path=""'],false))) then raise exception 'Configuration de fonction invalide';end if;
 if has_table_privilege('anon','public.sitting_checkout_refusal_closures','SELECT')
  or has_table_privilege('authenticated','public.sitting_checkout_refusal_closures','SELECT') then raise exception 'Audit exposé';end if;
 -- Les deux autres changements de la migration : état d'annulation et garde de la demande.
 if not exists(select 1 from pg_constraint where conrelid='public.sitting_checkout_cancellations'::regclass
  and conname='sitting_checkout_cancellations_result_check' and pg_get_constraintdef(oid) like '%creation_rejected%') then
  raise exception 'Contrainte d''annulation non mise à jour';end if;
 if not exists(select 1 from pg_proc where oid='public.guard_sitting_checkout_request()'::regprocedure
  and prosecdef and proconfig @> array['search_path=""'] and prosrc like '%creation_rejected%'
  and prosrc like '%sitting_checkout_refusal_closures%' and prosrc like '%P7101%') then
  raise exception 'Garde de demande non mise à jour';end if;
 -- Paiements déjà encaissés : garde confirmée, même date de paiement, jamais clôturés.
 if exists(select 1 from public.sitting_payment_attempts a join public.sitting_requests r on r.id=a.sitting_id
  where a.payment_state='paid' and (r.status<>'confirmed' or r.paid_at is distinct from a.paid_at
   or exists(select 1 from public.sitting_checkout_refusal_closures x where x.attempt_id=a.id))) then
  raise exception 'Paiement encaissé incohérent';end if;
 -- Chaque clôture attestée correspond exactement à l'état terminal attendu.
 if exists(select 1 from public.sitting_checkout_refusal_closures x
  join public.sitting_payment_attempts a on a.id=x.attempt_id join public.sitting_requests r on r.id=a.sitting_id
  left join public.sitting_checkout_cancellations c on c.attempt_id=a.id
  where a.payment_state<>'failed' or a.stripe_session_id is not null or a.payment_intent_id is not null or a.paid_at is not null
   or r.paid_at is not null or c.result is distinct from 'creation_rejected' or c.action is distinct from x.action
   or r.status<>(case when x.action='withdraw' then 'withdrawn' else 'declined' end)
   or exists(select 1 from public.sitting_payment_events e where e.attempt_id=a.id)
   or exists(select 1 from public.sitting_payment_resolutions o where o.attempt_id=a.id and o.state='pending')) then
  raise exception 'Clôture incohérente';end if;
end $$;
select count(*) as clotures_attestees from public.sitting_checkout_refusal_closures;
select count(*) filter(where payment_state='paid') as paiements_encaisses,
 count(*) filter(where payment_state='failed') as tentatives_echouees from public.sitting_payment_attempts;
rollback;
