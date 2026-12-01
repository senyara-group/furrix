-- Liste de diagnostic privée : aucune résolution ni écriture métier.
begin;
create index sitting_payment_attempts_review_order on public.sitting_payment_attempts(prepared_at,id);

create function public.list_sitting_payment_reviews(p_limit integer default 50,p_after_prepared_at bigint default null,p_after_id uuid default null)
returns table(attempt_id uuid,sitting_id uuid,payment_state text,cancellation_action text,cancellation_state text,
 reason text,prepared_at bigint,expires_at bigint,has_session boolean,checkout_busy boolean,cancellation_busy boolean)
language plpgsql stable security invoker set search_path='' as $$
declare stamp timestamptz:=statement_timestamp(); seconds bigint:=floor(extract(epoch from stamp));
begin
 if p_limit is null or p_limit not between 1 and 100
  or (p_after_prepared_at is null)<>(p_after_id is null)
  or p_after_prepared_at<0 then
  raise exception 'Pagination invalide' using errcode='22023';
 end if;
 return query
 select q.id,q.sitting_id,q.payment_state,q.action,q.result,q.reason,q.prepared_at,q.expires_at,
  q.stripe_session_id is not null,q.checkout_busy,q.cancellation_busy
 from (
  select a.id,a.sitting_id,a.payment_state,c.action,c.result,a.prepared_at,a.expires_at,a.stripe_session_id,
   coalesce(a.lease_until>stamp,false) checkout_busy,coalesce(c.lease_until>stamp,false) cancellation_busy,
   case
    when a.payment_state='review' or c.result='review' then 'review_required'
    when c.result='pending' and coalesce(a.lease_until<=stamp,true) and coalesce(c.lease_until<=stamp,true) then 'cancellation_interrupted'
    when a.payment_state='prepared' and a.stripe_session_id is null and (a.expires_at<=seconds or a.prepared_at<=seconds-23*3600)
     and coalesce(a.lease_until<=stamp,true) then 'creation_unknown'
    when a.payment_state='prepared' and a.stripe_session_id is not null and a.expires_at<=seconds
     and coalesce(a.lease_until<=stamp,true) then 'checkout_deadline_passed'
    when a.payment_state in('failed','expired') and r.status='accepted' then 'terminal_payment_unresolved'
   end reason
  from public.sitting_payment_attempts a
  join public.sitting_requests r on r.id=a.sitting_id
  left join public.sitting_checkout_cancellations c on c.attempt_id=a.id
  where p_after_prepared_at is null or (a.prepared_at,a.id)>(p_after_prepared_at,p_after_id)
 ) q
 where q.reason is not null
 order by q.prepared_at,q.id limit p_limit;
end $$;
revoke all on function public.list_sitting_payment_reviews(integer,bigint,uuid) from public,anon,authenticated,service_role;
grant execute on function public.list_sitting_payment_reviews(integer,bigint,uuid) to service_role;
comment on function public.list_sitting_payment_reviews(integer,bigint,uuid) is
 'Diagnostic privé en lecture seule. Pas de preuve Stripe ni autorisation de résolution ; pagination par date de préparation et identifiant.';
commit;
