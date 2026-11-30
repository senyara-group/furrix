-- Réception de test uniquement ; Checkout reste verrouillé et aucune migration n'est appliquée par ce fichier seul.
begin;
alter table public.sitting_payment_attempts
 add column payment_state text not null default 'prepared' check(payment_state in('prepared','paid','expired','failed','review')),
 add column payment_intent_id text unique check(payment_intent_id ~ '^pi_[A-Za-z0-9]+$'),
 add column paid_at timestamptz;
alter table public.sitting_payment_attempts add constraint sitting_payment_paid
 check((payment_state='paid')=(paid_at is not null) and (payment_state<>'paid' or payment_intent_id is not null));
create table public.sitting_payment_events (
 event_id text primary key check(event_id ~ '^evt_[A-Za-z0-9]+$'),
 attempt_id uuid not null references public.sitting_payment_attempts(id),
 stripe_account text not null,
 event_type text not null check(event_type in('checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.expired','checkout.session.async_payment_failed')),
 result text not null check(result in('paid','expired','failed','pending','review','duplicate')),
 received_at timestamptz not null default clock_timestamp()
);
create index sitting_payment_events_attempt on public.sitting_payment_events(attempt_id);
alter table public.sitting_payment_events enable row level security;
revoke all on public.sitting_payment_events from public,anon,authenticated,service_role;
grant select on public.sitting_payment_events to service_role;

-- Seule la transition exacte produite par le traitement atomique ci-dessous est autorisée.
create or replace function public.guard_sitting_checkout_request() returns trigger
language plpgsql security definer set search_path='' as $$
declare a public.sitting_payment_attempts; expected public.sitting_requests;
begin
 select * into a from public.sitting_payment_attempts where sitting_id=old.id;
 if found and (tg_op='DELETE' or new is distinct from old) then
  if tg_op='UPDATE' and old.status='accepted' and new.status='confirmed' and a.payment_state='paid'
   and new.paid_at=a.paid_at then
   expected:=old;expected.status:='confirmed';expected.paid_at:=a.paid_at;expected.updated_at:=new.updated_at;
   if new is not distinct from expected then return new;end if;
  end if;
  raise exception 'Paiement à rapprocher avant modification de la garde' using errcode='55000';
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;

-- Entrée normalisée uniquement par la fonction Edge après signature ET relecture Stripe.
-- Aucun événement brut, URL, e-mail ou texte libre n'est conservé.
create function public.record_sitting_payment(p_receipt jsonb) returns text
language plpgsql security definer set search_path='' as $$
declare a public.sitting_payment_attempts; r public.sitting_requests; e public.sitting_payment_events;
 result text; invalid boolean; paid_time timestamptz; event_time bigint; sp public.sitter_profiles; peak integer;
begin
 if p_receipt is null or jsonb_typeof(p_receipt)<>'object'
  or coalesce(p_receipt->>'event','') !~ '^evt_[A-Za-z0-9]+$'
  or coalesce(p_receipt->>'session','') !~ '^cs_test_[A-Za-z0-9]+$'
  or coalesce(p_receipt->>'account','') !~ '^acct_[A-Za-z0-9]+$'
  or coalesce(p_receipt->>'type','') not in('checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.expired','checkout.session.async_payment_failed')
 then raise exception 'Événement invalide' using errcode='22023';end if;
 select * into a from public.sitting_payment_attempts where id=(p_receipt->>'attempt')::uuid;
 if not found or a.stripe_account<>p_receipt->>'account' then return 'ignored';end if;
 select * into r from public.sitting_requests where id=a.sitting_id;
 perform public.lock_meeting_owners(a.owner_id,a.sitter_id);
 perform pg_advisory_xact_lock(hashtextextended('sitting-schedule:'||a.sitter_id::text,0));
 perform 1 from public.profiles where id in(a.owner_id,a.sitter_id) order by id for share;
 select * into r from public.sitting_requests where id=a.sitting_id for update;
 select * into a from public.sitting_payment_attempts where id=a.id for update;
 -- Le compte complet du gardien peut créer d'autres sessions avec des métadonnées.
 -- Seule la session enregistrée après notre propre appel Checkout est autorisée.
 if a.stripe_session_id is null then raise exception 'Session Stripe non rattachée' using errcode='55P03';end if;
 select * into e from public.sitting_payment_events where event_id=p_receipt->>'event';
 if found then
  if e.attempt_id<>a.id or e.stripe_account<>a.stripe_account then raise exception 'Événement incohérent' using errcode='22023';end if;
  return 'duplicate';
 end if;
 event_time:=(p_receipt->>'created')::bigint;
 invalid:=coalesce(
  p_receipt->>'livemode'<>'false' or p_receipt->>'mode'<>'payment' or p_receipt->>'currency'<>'eur'
  or (p_receipt->>'amount')::bigint<>a.amount_cents or (p_receipt->>'expires')::bigint<>a.expires_at
  or (p_receipt->>'reference')::uuid<>a.id or (p_receipt->>'attempt')::uuid<>a.id
  or (a.stripe_session_id is not null and a.stripe_session_id<>p_receipt->>'session')
  or event_time<a.prepared_at or event_time>floor(extract(epoch from clock_timestamp()))+300
  or r.owner_id<>a.owner_id or r.sitter_id<>a.sitter_id or r.units<>a.units
  or r.unit_price_cents<>a.unit_price_cents or r.starts_at<>a.starts_at,true);
 if invalid then result:='review';
 elsif a.payment_state='paid' then result:='duplicate';
 elsif a.payment_state='review' then result:='review';
 elsif p_receipt->>'session_status'='complete' and p_receipt->>'payment_status'='paid' and p_receipt->>'paid_event'='true' then
  invalid:=coalesce(p_receipt->>'intent_status'<>'succeeded' or p_receipt->>'intent_livemode'<>'false' or p_receipt->>'charge_ok'<>'true'
   or coalesce(p_receipt->>'intent','') !~ '^pi_[A-Za-z0-9]+$' or p_receipt->>'intent_currency'<>'eur'
   or (p_receipt->>'intent_amount')::bigint<>a.amount_cents or (p_receipt->>'received')::bigint<>a.amount_cents
   or (p_receipt->>'fee')::bigint<>a.application_fee_cents or (p_receipt->>'intent_attempt')::uuid<>a.id
   or event_time>a.expires_at or r.status<>'accepted' or r.starts_at<=clock_timestamp()
   or public.account_deletion_pending(a.owner_id) or public.account_deletion_pending(a.sitter_id)
   or not public.meeting_member_active(a.owner_id) or not public.meeting_member_active(a.sitter_id)
   or public.meeting_blocked(a.owner_id,a.sitter_id)
   or exists(select 1 from public.sitting_payment_attempts x where x.payment_intent_id=p_receipt->>'intent' and x.id<>a.id)
   or not exists(select 1 from public.sitter_stripe_accounts x where x.user_id=a.sitter_id and x.stripe_account_id=a.stripe_account)
   or not exists(select 1 from public.pets x where x.id=r.pet_id and x.owner_id=a.owner_id and x.archived_at is null),true);
  select * into sp from public.sitter_profiles where user_id=a.sitter_id for share;
  select coalesce(max((select count(*) from public.sitting_requests x where x.sitter_id=r.sitter_id
   and (x.status='confirmed' or (x.status='accepted' and x.starts_at>clock_timestamp()))
   and x.starts_at<=pt.x and x.ends_at>pt.x)),0)::integer into peak
  from (select greatest(x.starts_at,r.starts_at) x from public.sitting_requests x
   where x.sitter_id=r.sitter_id and x.starts_at<r.ends_at and x.ends_at>r.starts_at
   and (x.status='confirmed' or (x.status='accepted' and x.starts_at>clock_timestamp()))
   union all select r.starts_at) pt;
  if invalid or sp.user_id is null or not sp.active or peak>sp.capacity
   or exists(select 1 from generate_series((r.starts_at at time zone 'Europe/Paris')::date::timestamp,
    ((r.ends_at-interval '1 second') at time zone 'Europe/Paris')::date::timestamp,interval '1 day') d
    where not(extract(isodow from d)::smallint=any(sp.weekdays)))
   or exists(select 1 from public.sitter_unavailability u where u.sitter_id=r.sitter_id
    and u.starts_on<=((r.ends_at-interval '1 second') at time zone 'Europe/Paris')::date
    and u.ends_on>=(r.starts_at at time zone 'Europe/Paris')::date)
  then result:='review';
  else
   paid_time:=to_timestamp(event_time);
   update public.sitting_payment_attempts set payment_state='paid',paid_at=paid_time,
    payment_intent_id=p_receipt->>'intent' where id=a.id;
   update public.sitting_requests set status='confirmed',paid_at=paid_time,updated_at=clock_timestamp() where id=r.id;
   result:='paid';
  end if;
 elsif p_receipt->>'session_status'='expired' and p_receipt->>'payment_status'='unpaid'
  and coalesce(p_receipt->>'intent_status','')<>'succeeded' then result:='expired';
 elsif p_receipt->>'type'='checkout.session.async_payment_failed' and p_receipt->>'payment_status'='unpaid'
  and coalesce(p_receipt->>'intent_status','')<>'succeeded' then result:='failed';
 else result:='pending';end if;
 -- Ne jamais dégrader une garde déjà confirmée, même si un ancien événement arrive ensuite.
 if a.payment_state<>'paid' and result in('review','expired','failed') then
  update public.sitting_payment_attempts set payment_state=result where id=a.id;
 end if;
 insert into public.sitting_payment_events(event_id,attempt_id,stripe_account,event_type,result)
  values(p_receipt->>'event',a.id,a.stripe_account,p_receipt->>'type',result);
 return result;
end $$;
revoke all on function public.record_sitting_payment(jsonb) from public,anon,authenticated;
grant execute on function public.record_sitting_payment(jsonb) to service_role;
commit;
