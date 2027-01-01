-- Journal append-only de rapprochement, non une comptabilité ou un état de remboursement.
-- Aucune transition de garde, aucune décision de litige, aucune action sur Stripe.
begin;
create table public.sitting_post_payment_observations (
 event_id text primary key check(event_id ~ '^evt_[A-Za-z0-9]{1,120}$'),
 attempt_id uuid not null references public.sitting_payment_attempts(id),
 object_id text not null,
 kind text not null check(kind in('refund','dispute')),
 event_type text not null,
 current_status text not null,
 amount_cents bigint not null check(amount_cents between 1 and 99999999),
 event_created_at timestamptz not null,
 observed_at timestamptz not null default clock_timestamp(),
 dispute_due_at timestamptz,
 check((kind='refund' and object_id ~ '^re_[A-Za-z0-9]{1,120}$' and event_type in('refund.created','refund.updated','refund.failed')
   and current_status in('pending','requires_action','succeeded','failed','canceled','unknown') and dispute_due_at is null)
  or (kind='dispute' and object_id ~ '^du_[A-Za-z0-9]{1,120}$' and event_type in('charge.dispute.created','charge.dispute.updated','charge.dispute.closed','charge.dispute.funds_withdrawn','charge.dispute.funds_reinstated')
   and current_status in('warning_needs_response','warning_under_review','warning_closed','needs_response','under_review','appeal_needs_response','appeal_under_review','won','lost','prevented')))
);
create index sitting_post_payment_observations_attempt on public.sitting_post_payment_observations(attempt_id,observed_at desc,event_id desc);
create index sitting_post_payment_observations_recent on public.sitting_post_payment_observations(observed_at desc,event_id desc);
alter table public.sitting_post_payment_observations enable row level security;
revoke all on public.sitting_post_payment_observations from public,anon,authenticated,service_role;
grant select on public.sitting_post_payment_observations to service_role;
comment on table public.sitting_post_payment_observations is 'Observations actuelles après relecture Stripe par livraison signée ; ne pas sommer les lignes ni déduire un état courant de l’ordre des événements.';

create function public.record_sitting_post_payment_observation(p_receipt jsonb) returns text
language plpgsql security definer set search_path='' as $$
declare a public.sitting_payment_attempts; old_event public.sitting_post_payment_observations;
 event_time bigint; amount bigint; deadline bigint; original bigint; hint uuid;
begin
 if jsonb_typeof(p_receipt) is distinct from 'object' or p_receipt->'livemode' is distinct from 'false'::jsonb
  or coalesce(p_receipt->>'event','') !~ '^evt_[A-Za-z0-9]{1,120}$'
  or coalesce(p_receipt->>'account','') !~ '^acct_[A-Za-z0-9]{1,120}$'
  or p_receipt->>'account'='acct_1UfdgzLRlPFxqD3K'
  or coalesce(p_receipt->>'intent','') !~ '^pi_[A-Za-z0-9]{1,120}$'
  or coalesce(p_receipt->>'charge','') !~ '^ch_[A-Za-z0-9]{1,120}$'
  or p_receipt->>'currency' is distinct from 'eur'
  or jsonb_typeof(p_receipt->'amount') is distinct from 'number'
  or coalesce(p_receipt->>'amount','') !~ '^[1-9][0-9]{0,7}$'
  or jsonb_typeof(p_receipt->'original_amount') is distinct from 'number'
  or coalesce(p_receipt->>'original_amount','') !~ '^[1-9][0-9]{0,7}$'
  or jsonb_typeof(p_receipt->'created') is distinct from 'number'
  or coalesce(p_receipt->>'created','') !~ '^[1-9][0-9]{0,9}$'
  or not coalesce(p_receipt->>'kind'='refund' and p_receipt->>'object' ~ '^re_[A-Za-z0-9]{1,120}$'
   and p_receipt->>'type' in('refund.created','refund.updated','refund.failed')
   and p_receipt->>'status' in('pending','requires_action','succeeded','failed','canceled','unknown')
   and p_receipt->>'due_by' is null
   or p_receipt->>'kind'='dispute' and p_receipt->>'object' ~ '^du_[A-Za-z0-9]{1,120}$'
   and p_receipt->>'type' in('charge.dispute.created','charge.dispute.updated','charge.dispute.closed','charge.dispute.funds_withdrawn','charge.dispute.funds_reinstated')
   and p_receipt->>'status' in('warning_needs_response','warning_under_review','warning_closed','needs_response','under_review','appeal_needs_response','appeal_under_review','won','lost','prevented'),false)
 then raise exception 'invalid_post_payment_observation' using errcode='22023';end if;
 event_time:=(p_receipt->>'created')::bigint;amount:=(p_receipt->>'amount')::bigint;original:=(p_receipt->>'original_amount')::bigint;
 if p_receipt->>'due_by' is not null then
  if jsonb_typeof(p_receipt->'due_by') is distinct from 'number' or p_receipt->>'due_by' !~ '^[1-9][0-9]{0,9}$' then
   raise exception 'invalid_deadline' using errcode='22023';
  end if;
  deadline:=(p_receipt->>'due_by')::bigint;
  if deadline>4102444800 then raise exception 'invalid_deadline' using errcode='22023';end if;
 end if;
 if event_time>floor(extract(epoch from clock_timestamp()))+300 or (p_receipt->>'kind'='refund' and amount>original)
 then raise exception 'invalid_post_payment_observation' using errcode='22023';end if;
 if p_receipt->>'attempt_hint' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then hint:=(p_receipt->>'attempt_hint')::uuid;end if;
 -- Autorité : le PaymentIntent déjà enregistré localement, jamais la seule métadonnée Stripe.
 select * into a from public.sitting_payment_attempts where payment_intent_id=p_receipt->>'intent' and stripe_account=p_receipt->>'account' for share;
 if not found then
  -- Stripe peut livrer le remboursement avant Checkout : garder la livraison réessayable
  -- si la métadonnée désigne une tentative Furrix non encore rapprochée sur le bon compte.
  if hint is not null and exists(select 1 from public.sitting_payment_attempts x where x.id=hint
    and x.stripe_account=p_receipt->>'account' and x.payment_intent_id is null) then
   raise exception 'payment_not_linked' using errcode='55P03';
  end if;
  return 'ignored';
 end if;
 if a.payment_state<>'paid' or original<>a.amount_cents or event_time<a.prepared_at
  or (hint is not null and hint<>a.id)
 then raise exception 'inconsistent_post_payment_observation' using errcode='22023';end if;
 -- Même événement rejoué avec un état Stripe plus récent : ne pas écraser l'observation initiale.
 perform pg_advisory_xact_lock(hashtextextended('sitting-post-payment:'||(p_receipt->>'event'),0));
 select * into old_event from public.sitting_post_payment_observations where event_id=p_receipt->>'event';
 if found then
  if old_event.attempt_id<>a.id or old_event.object_id<>p_receipt->>'object' or old_event.event_type<>p_receipt->>'type'
   or old_event.event_created_at<>to_timestamp(event_time)
  then raise exception 'event_conflict' using errcode='22023';end if;
  return 'duplicate';
 end if;
 insert into public.sitting_post_payment_observations(event_id,attempt_id,object_id,kind,event_type,current_status,amount_cents,event_created_at,dispute_due_at)
 values(p_receipt->>'event',a.id,p_receipt->>'object',p_receipt->>'kind',p_receipt->>'type',p_receipt->>'status',amount,to_timestamp(event_time),to_timestamp(deadline));
 return 'recorded';
end;
$$;
revoke all on function public.record_sitting_post_payment_observation(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.record_sitting_post_payment_observation(jsonb) to service_role;
-- Projection distincte du dossier technique : historique, pas état actuel ni somme.
-- Une ligne supplémentaire indique que l'historique est partiel.
create function public.operator_sitting_post_payment_history(p_attempt uuid default null,p_limit integer default 50)
returns table(attempt_id uuid,kind text,event_type text,current_status text,amount_cents bigint,event_created_at timestamptz,observed_at timestamptz,dispute_due_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 perform public.require_sitting_payment_operator(auth.uid(),public.sitting_payment_operator_session());
 if p_limit is null or p_limit<1 or p_limit>100 then
  raise exception 'invalid_history_request' using errcode='22023';
 end if;
 if p_attempt is not null and not exists(select 1 from public.sitting_payment_attempts a where a.id=p_attempt) then
  raise exception 'missing_attempt' using errcode='22023';
 end if;
 return query select o.attempt_id,o.kind,o.event_type,o.current_status,o.amount_cents,o.event_created_at,o.observed_at,o.dispute_due_at
 from public.sitting_post_payment_observations o where (p_attempt is null or o.attempt_id=p_attempt)
 order by o.observed_at desc,o.event_id desc limit p_limit+1;
end;
$$;
revoke all on function public.operator_sitting_post_payment_history(uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.operator_sitting_post_payment_history(uuid,integer) to authenticated;
commit;
