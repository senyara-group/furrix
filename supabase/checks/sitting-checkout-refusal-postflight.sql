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
end $$;
select count(*) as clotures_attestees from public.sitting_checkout_refusal_closures;
rollback;
