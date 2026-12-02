-- Retour arrière de 20261202164042_account_deletion_closed_payments : toute tentative redevient bloquante.
-- Plus prudent que l'état migré ; aucune donnée n'est modifiée. Ne pas utiliser db push.
-- Un compte déjà accepté grâce à une clôture reste en suppression : le vérifier avant exécution.
begin;
drop trigger account_deletion_financial_cleaning on public.account_deletions;
drop function public.guard_account_deletion_cleaning();
create or replace function public.account_deletion_files(p_user uuid,p_claim uuid) returns table(bucket text,path text)
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.account_deletions where user_id=p_user and claim=p_claim and lease_until>now() and completed_at is null) then raise exception 'Bail expiré' using errcode='42501';end if;
 return query select o.bucket_id,o.name from storage.objects o where o.owner_id=p_user::text or split_part(o.name,'/',1)=p_user::text order by o.bucket_id,o.name limit 100;
end $$;
revoke all on function public.account_deletion_files(uuid,uuid) from public,anon,authenticated;
grant execute on function public.account_deletion_files(uuid,uuid) to service_role;
drop function public.require_account_deletion_financially_clear(uuid);
create or replace function public.guard_checkout_account_deletion() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.sitting_payment_attempts where owner_id=new.user_id or sitter_id=new.user_id) then
  raise exception 'Paiement à rapprocher avec l’équipe' using errcode='23503';end if;return new;
end $$;
revoke all on function public.guard_checkout_account_deletion() from public,anon,authenticated;
create or replace function public.account_deletion_blockers() returns table(section text,total integer)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Connexion requise' using errcode='42501';end if;
 return query select * from public.account_deletion_blockers_for(auth.uid());
 return query select 'paiement'::text,count(*)::integer from (
  select user_id::text ref from public.sitter_stripe_accounts where user_id=auth.uid()
  union all select id::text from public.sitting_payment_attempts where owner_id=auth.uid() or sitter_id=auth.uid()
 ) x having count(*)>0;
end $$;
revoke all on function public.account_deletion_blockers() from public,anon,authenticated;
grant execute on function public.account_deletion_blockers() to authenticated;
drop function public.account_open_payment_attempts(uuid);
drop function public.sitting_attempt_closed_unpaid(uuid);
commit;
