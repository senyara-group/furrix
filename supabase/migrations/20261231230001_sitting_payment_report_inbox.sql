-- Signalements financiers distincts des anomalies techniques. Aucune action sur le
-- signalement, la réservation, Stripe ou les remboursements. Droits opérateur existants.
begin;
create index idx_sitting_reports_payment_inbox on public.sitting_reports(id)
where category='paiement' and status in ('open','reviewing');

create function public.operator_sitting_payment_report_inbox(p_limit integer default 50,p_after_id bigint default null)
returns table(report_id bigint, attempt_id uuid, report_status text, payment_state text,
              sitting_status text, created_at timestamptz, amount_cents bigint)
language plpgsql stable security definer set search_path='' as $$
begin
 perform public.require_sitting_payment_operator(auth.uid(),public.sitting_payment_operator_session());
 if p_limit is null or p_limit<1 or p_limit>100 or (p_after_id is not null and p_after_id<1) then
  raise exception 'invalid_pagination' using errcode='22023';
 end if;
 return query
 select r.id,a.id,r.status,a.payment_state,s.status,r.created_at,a.amount_cents
 from public.sitting_reports r
 join public.sitting_requests s on s.id=r.sitting_id
 left join public.sitting_payment_attempts a on a.sitting_id=s.id
 where r.category='paiement' and r.status in ('open','reviewing')
 and (p_after_id is null or r.id>p_after_id)
 order by r.id limit p_limit;
end;
$$;
revoke all on function public.operator_sitting_payment_report_inbox(integer,bigint) from public,anon,authenticated,service_role;
grant execute on function public.operator_sitting_payment_report_inbox(integer,bigint) to authenticated;
commit;
