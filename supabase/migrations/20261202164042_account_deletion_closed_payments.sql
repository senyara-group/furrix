-- Suppression de compte : une tentative impayée n'est plus un blocage financier
-- seulement si sa clôture « refus certain » (20261202142831) est établie, cohérente et terminale.
-- Un état failed ou expired seul ne suffit jamais. Le compte Stripe gardien lié reste bloquant
-- (guard_stripe_account_deletion, inchangé). Aucun historique n'est supprimé.
begin;

-- Seul cas où aucune écriture financière ultérieure n'est possible en base :
-- pas de session (record_sitting_payment refuse sans session ; attach refusé tant qu'une annulation existe),
-- garde retirée ou refusée (prepare_sitting_checkout, l'annulation et la résolution refusent hors 'accepted'),
-- et garde verrouillée par guard_sitting_checkout_request après cette transition.
create function public.sitting_attempt_closed_unpaid(p_attempt uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from public.sitting_payment_attempts a
  join public.sitting_requests r on r.id=a.sitting_id
  join public.sitting_checkout_cancellations c on c.attempt_id=a.id
  join public.sitting_checkout_refusal_closures x on x.attempt_id=a.id
  where a.id=p_attempt
   and a.payment_state='failed' and a.stripe_session_id is null and a.payment_intent_id is null and a.paid_at is null
   and a.claim is null and a.lease_until is null
   and c.result='creation_rejected' and c.action=x.action and c.claim is null and c.lease_until is null
   and c.actor_id=case c.action when 'withdraw' then a.owner_id else a.sitter_id end
   and x.reason='unsupported_payment_method_types'
   and r.owner_id=a.owner_id and r.sitter_id=a.sitter_id and r.paid_at is null
   and r.status=case c.action when 'withdraw' then 'withdrawn' else 'declined' end
   and not exists(select 1 from public.sitting_payment_events e where e.attempt_id=a.id)
   and not exists(select 1 from public.sitting_payment_resolutions o where o.attempt_id=a.id
    and (o.state='pending' or o.outcome in('payment_detected','in_progress'))));
$$;
revoke all on function public.sitting_attempt_closed_unpaid(uuid) from public,anon,authenticated,service_role;

-- Tentatives qui bloquent encore la suppression du compte.
create function public.account_open_payment_attempts(p_user uuid) returns integer
language sql stable security definer set search_path='' as $$
 select count(*)::integer from public.sitting_payment_attempts a
 where (a.owner_id=p_user or a.sitter_id=p_user) and not public.sitting_attempt_closed_unpaid(a.id);
$$;
revoke all on function public.account_open_payment_attempts(uuid) from public,anon,authenticated,service_role;

-- Contrôle réel à l'acceptation : request_account_deletion tient déjà le profil FOR UPDATE ;
-- les producteurs financiers prennent ce profil FOR SHARE et sont donc validés ou en attente.
create or replace function public.guard_checkout_account_deletion() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if public.account_open_payment_attempts(new.user_id)>0 then
  raise exception 'Paiement à rapprocher avec l’équipe' using errcode='23503';end if;return new;
end $$;
revoke all on function public.guard_checkout_account_deletion() from public,anon,authenticated;

-- Diagnostic visible au titulaire : même règle que le contrôle réel, aucun détail financier exposé.
create or replace function public.account_deletion_blockers() returns table(section text,total integer)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Connexion requise' using errcode='42501';end if;
 return query select * from public.account_deletion_blockers_for(auth.uid());
 return query select 'paiement'::text,count(*)::integer from (
  select user_id::text ref from public.sitter_stripe_accounts where user_id=auth.uid()
  union all select id::text from public.sitting_payment_attempts where (owner_id=auth.uid() or sitter_id=auth.uid())
   and not public.sitting_attempt_closed_unpaid(id)
 ) x having count(*)>0;
end $$;
revoke all on function public.account_deletion_blockers() from public,anon,authenticated;
grant execute on function public.account_deletion_blockers() to authenticated;

-- Worker : avant chaque étape irréversible, un signal financier apparu depuis l'acceptation arrête la suppression.
-- Le profil est verrouillé comme le font les producteurs financiers ; l'erreur laisse la demande en reprise.
create function public.require_account_deletion_financially_clear(p_user uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.profiles where id=p_user for update;
 if public.account_open_payment_attempts(p_user)>0
  or exists(select 1 from public.sitter_stripe_accounts where user_id=p_user) then
  raise exception 'Paiement à rapprocher avec l’équipe' using errcode='23503';end if;
end $$;
revoke all on function public.require_account_deletion_financially_clear(uuid) from public,anon,authenticated,service_role;

-- Anonymisation : clean_account_data termine par cleaned_at dans la même transaction ; un refus l'annule entièrement.
create function public.guard_account_deletion_cleaning() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.cleaned_at is not null and old.cleaned_at is null then
  perform public.require_account_deletion_financially_clear(new.user_id);end if;
 return new;
end $$;
revoke all on function public.guard_account_deletion_cleaning() from public,anon,authenticated,service_role;
create trigger account_deletion_financial_cleaning before update of cleaned_at on public.account_deletions
 for each row execute function public.guard_account_deletion_cleaning();

-- Fichiers puis identité Auth : le worker relit cette liste avant chaque lot et juste avant l'effacement d'identité.
create or replace function public.account_deletion_files(p_user uuid,p_claim uuid) returns table(bucket text,path text)
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.account_deletions where user_id=p_user and claim=p_claim and lease_until>now() and completed_at is null) then raise exception 'Bail expiré' using errcode='42501';end if;
 perform public.require_account_deletion_financially_clear(p_user);
 return query select o.bucket_id,o.name from storage.objects o where o.owner_id=p_user::text or split_part(o.name,'/',1)=p_user::text order by o.bucket_id,o.name limit 100;
end $$;
revoke all on function public.account_deletion_files(uuid,uuid) from public,anon,authenticated;
grant execute on function public.account_deletion_files(uuid,uuid) to service_role;
commit;
