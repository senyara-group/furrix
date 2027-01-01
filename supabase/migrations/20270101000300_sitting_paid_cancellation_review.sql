-- Circuit PRIVÉ de revue et commande de remboursement de test.
-- Aucune route, aucun accès Stripe, aucune transition de garde.
begin;
create table public.sitting_paid_cancellation_reviews (
 request_id uuid primary key references public.sitting_paid_cancellation_drafts(request_id),
 attempt_id uuid not null references public.sitting_payment_attempts(id),
 state text not null default 'submitted' check(state in('submitted','rejected','approved_for_sandbox','executing','stripe_observed','review_required')),
 submitted_at timestamptz not null default clock_timestamp(),
 operator_id uuid, decided_at timestamptz,
 claim uuid, lease_until timestamptz, first_claimed_at timestamptz, executor_id uuid,
 stripe_refund_id text unique check(stripe_refund_id ~ '^re_[A-Za-z0-9]{1,120}$'),
 stripe_status text check(stripe_status in('pending','requires_action','succeeded','failed','canceled','unknown')),
 stripe_observed_at timestamptz,
 check((state='submitted')=(operator_id is null and decided_at is null)),
 check((operator_id is null)=(decided_at is null)),
 check((claim is null)=(lease_until is null)),
 check(claim is null or (state='executing' and executor_id is not null)),
 check(state<>'executing' or first_claimed_at is not null),
 check((state='stripe_observed')=(stripe_refund_id is not null and stripe_status is not null and stripe_observed_at is not null)),
 check((stripe_refund_id is null)=(stripe_status is null) and (stripe_refund_id is null)=(stripe_observed_at is null))
);
-- Un refus avant engagement permet un nouveau dossier. Toute autre issue reste
-- exclusive : aucune seconde commande automatique même après un incident.
create unique index sitting_paid_cancellation_review_active on public.sitting_paid_cancellation_reviews(attempt_id) where state<>'rejected';
alter table public.sitting_paid_cancellation_reviews enable row level security;
revoke all on public.sitting_paid_cancellation_reviews from public,anon,authenticated,service_role;

create function public.sitting_cancellation_policy_matches(d public.sitting_paid_cancellation_drafts,p_policy jsonb)
returns boolean language sql stable set search_path='' as $$
 select coalesce(jsonb_typeof(p_policy)='object' and p_policy->'version'=to_jsonb(d.policy_version)
 and p_policy->d.actor_role->d.timing_band->'refund_basis_points'=to_jsonb(d.refund_basis_points)
 and p_policy->d.actor_role->d.timing_band->'refund_application_fee'=to_jsonb(d.refund_application_fee),false);
$$;
revoke all on function public.sitting_cancellation_policy_matches(public.sitting_paid_cancellation_drafts,jsonb) from public,anon,authenticated,service_role;

-- Les acteurs sont issus d'une session Auth vérifiée par le futur serveur.
create function public.require_sitting_cancellation_actor(p_actor uuid,p_session uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if p_actor is null or p_session is null or not exists(select 1 from auth.sessions s where s.id=p_session and s.user_id=p_actor
  and (s.not_after is null or s.not_after>clock_timestamp())) or public.account_deletion_pending(p_actor)
 then raise exception 'request_unavailable' using errcode='42501';end if;
end;
$$;
revoke all on function public.require_sitting_cancellation_actor(uuid,uuid) from public,anon,authenticated,service_role;

-- Ordre commun de verrous pour toutes les étapes. Aucun changement de garde.
create function public.lock_sitting_paid_cancellation_review(p_request uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare d public.sitting_paid_cancellation_drafts; a public.sitting_payment_attempts; r public.sitting_requests;
begin
 select * into d from public.sitting_paid_cancellation_drafts where request_id=p_request;
 if not found then raise exception 'request_unavailable' using errcode='42501';end if;
 select * into a from public.sitting_payment_attempts where id=d.attempt_id;
 if not found then raise exception 'request_unavailable' using errcode='42501';end if;
 perform public.lock_meeting_owners(a.owner_id,a.sitter_id);
 perform pg_advisory_xact_lock(hashtextextended('sitting-schedule:'||a.sitter_id::text,0));
 perform 1 from public.profiles where id in(a.owner_id,a.sitter_id) order by id for share;
 select * into r from public.sitting_requests where id=a.sitting_id for update;
 select * into a from public.sitting_payment_attempts where id=d.attempt_id for update;
 if not found or r.id is null or r.owner_id<>a.owner_id or r.sitter_id<>a.sitter_id
  or r.status<>'confirmed' or a.payment_state<>'paid' or a.paid_at is null or r.paid_at is distinct from a.paid_at
  or a.payment_intent_id is null or a.stripe_session_id is null or r.units<>a.units or r.unit_price_cents<>a.unit_price_cents
  or r.starts_at<>a.starts_at or d.actor_id not in(a.owner_id,a.sitter_id)
  or d.original_amount_cents<>a.amount_cents or public.account_deletion_pending(a.owner_id) or public.account_deletion_pending(a.sitter_id)
 then raise exception 'request_unavailable' using errcode='42501';end if;
 return a.id;
end;
$$;
revoke all on function public.lock_sitting_paid_cancellation_review(uuid) from public,anon,authenticated,service_role;

create function public.submit_sitting_paid_cancellation_review(p_request uuid,p_actor uuid,p_session uuid,p_policy jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare d public.sitting_paid_cancellation_drafts; a_id uuid; r public.sitting_requests; v public.sitting_paid_cancellation_reviews; stamp timestamptz;
begin
 perform public.require_sitting_cancellation_actor(p_actor,p_session);
 select * into d from public.sitting_paid_cancellation_drafts where request_id=p_request and actor_id=p_actor;
 if not found then raise exception 'request_unavailable' using errcode='42501';end if;
 a_id:=public.lock_sitting_paid_cancellation_review(p_request);
 perform public.require_sitting_cancellation_actor(p_actor,p_session);
 select * into v from public.sitting_paid_cancellation_reviews where request_id=p_request;
 if found then return v.state;end if;
 select r0.* into r from public.sitting_requests r0 join public.sitting_payment_attempts a on a.sitting_id=r0.id where a.id=a_id;
 stamp:=clock_timestamp();
 -- Devis de test valable 10 minutes uniquement ; aucune pénalisation ultérieure
 -- du client si l'opérateur met du temps à examiner un dossier soumis à temps.
 if d.created_at>stamp or d.created_at<=stamp-interval '10 minutes' or d.phase<>'before'
  or d.timing_band is distinct from public.sitting_paid_cancellation_band(r.starts_at,r.ends_at,stamp)
  or not public.sitting_cancellation_policy_matches(d,p_policy)
 then raise exception 'new_simulation_required' using errcode='55000';end if;
 if exists(select 1 from public.sitting_paid_cancellation_reviews x where x.attempt_id=a_id and x.state<>'rejected') then
  raise exception 'review_already_exists' using errcode='55000';end if;
 insert into public.sitting_paid_cancellation_reviews(request_id,attempt_id,submitted_at) values(p_request,a_id,stamp);
 return 'submitted';
end;
$$;

create function public.decide_sitting_paid_cancellation_review(p_request uuid,p_operator uuid,p_session uuid,p_decision text,p_policy jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare a public.sitting_payment_attempts; d public.sitting_paid_cancellation_drafts; v public.sitting_paid_cancellation_reviews; a_id uuid;
begin
 perform public.require_sitting_payment_operator(p_operator,p_session);
 if p_decision is null or p_decision not in('approve','reject') then raise exception 'invalid_decision' using errcode='22023';end if;
 a_id:=public.lock_sitting_paid_cancellation_review(p_request);
 perform public.require_sitting_payment_operator(p_operator,p_session);
 select * into a from public.sitting_payment_attempts where id=a_id;
 if p_operator in(a.owner_id,a.sitter_id) then raise exception 'conflict_of_interest' using errcode='42501';end if;
 select * into d from public.sitting_paid_cancellation_drafts where request_id=p_request;
 select * into v from public.sitting_paid_cancellation_reviews where request_id=p_request for update;
 if not found then raise exception 'request_unavailable' using errcode='42501';end if;
 if v.state<>'submitted' then
  if v.operator_id=p_operator and ((p_decision='reject' and v.state='rejected') or
   (p_decision='approve' and v.state in('approved_for_sandbox','executing','stripe_observed','review_required'))) then return v.state;end if;
  raise exception 'decision_already_recorded' using errcode='55000';
 end if;
 if p_decision='approve' and (not public.sitting_cancellation_policy_matches(d,p_policy) or a.starts_at<=clock_timestamp())
 then raise exception 'manual_review_required' using errcode='55000';end if;
 update public.sitting_paid_cancellation_reviews set state=case when p_decision='approve' then 'approved_for_sandbox' else 'rejected' end,
  operator_id=p_operator,decided_at=clock_timestamp() where request_id=p_request returning * into v;
 return v.state;
end;
$$;

-- Aucun appel Stripe dans cette fonction. Une commande de test n'est émise que
-- pour un dossier déjà approuvé, par un opérateur non partie à la garde.
create function public.claim_sitting_paid_refund_sandbox(p_request uuid,p_operator uuid,p_session uuid,p_policy jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.sitting_payment_attempts; d public.sitting_paid_cancellation_drafts; v public.sitting_paid_cancellation_reviews; a_id uuid; stamp timestamptz;
begin
 perform public.require_sitting_payment_operator(p_operator,p_session);
 a_id:=public.lock_sitting_paid_cancellation_review(p_request);
 perform public.require_sitting_payment_operator(p_operator,p_session);
 select * into a from public.sitting_payment_attempts where id=a_id;
 if p_operator in(a.owner_id,a.sitter_id) then raise exception 'conflict_of_interest' using errcode='42501';end if;
 select * into d from public.sitting_paid_cancellation_drafts where request_id=p_request;
 select * into v from public.sitting_paid_cancellation_reviews where request_id=p_request for update;
 if not found or v.state not in('approved_for_sandbox','executing','stripe_observed','review_required') then
  raise exception 'request_unavailable' using errcode='42501';end if;
 if v.state in('stripe_observed','review_required') then return jsonb_build_object('state',v.state);end if;
 stamp:=clock_timestamp();
 if v.lease_until>stamp then raise exception 'execution_busy' using errcode='55P03';end if;
 if not public.sitting_cancellation_policy_matches(d,p_policy) or a.starts_at<=stamp
  or (v.first_claimed_at is not null and v.first_claimed_at<=stamp-interval '23 hours') then
  update public.sitting_paid_cancellation_reviews set state='review_required',claim=null,lease_until=null where request_id=p_request;
  return jsonb_build_object('state','review_required');
 end if;
 if d.proposed_refund_cents=0 then return jsonb_build_object('state','zero_refund_no_command');end if;
 update public.sitting_paid_cancellation_reviews set state='executing',executor_id=p_operator,claim=gen_random_uuid(),
  first_claimed_at=coalesce(first_claimed_at,stamp),lease_until=stamp+interval '2 minutes' where request_id=p_request returning * into v;
 return jsonb_build_object('state','sandbox_command','request_id',p_request,'attempt_id',a.id,'claim',v.claim,
  'stripe_account',a.stripe_account,'payment_intent',a.payment_intent_id,'original_amount_cents',a.amount_cents,
  'refund_amount_cents',d.proposed_refund_cents,'refund_application_fee',d.refund_application_fee,
  'application_fee_cents',a.application_fee_cents,'first_claimed_at',v.first_claimed_at,'lease_until',v.lease_until);
end;
$$;

-- Dernière revalidation après les GET Stripe, immédiatement avant le POST.
-- Le serveur transmet le bail de la commande qu'il vient de lire. Aucun nouveau bail.
create function public.revalidate_sitting_paid_refund_sandbox(p_request uuid,p_claim uuid,p_operator uuid,p_session uuid,p_policy jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare a public.sitting_payment_attempts; d public.sitting_paid_cancellation_drafts; v public.sitting_paid_cancellation_reviews; a_id uuid; stamp timestamptz;
begin
 perform public.require_sitting_payment_operator(p_operator,p_session);
 a_id:=public.lock_sitting_paid_cancellation_review(p_request);
 perform public.require_sitting_payment_operator(p_operator,p_session);
 select * into a from public.sitting_payment_attempts where id=a_id;
 if p_operator in(a.owner_id,a.sitter_id) then raise exception 'conflict_of_interest' using errcode='42501';end if;
 select * into d from public.sitting_paid_cancellation_drafts where request_id=p_request;
 select * into v from public.sitting_paid_cancellation_reviews where request_id=p_request for update;
 if not found then return false;end if;
 stamp:=clock_timestamp();
 return coalesce(v.state='executing' and v.executor_id=p_operator and p_claim is not null and v.claim=p_claim
  and v.lease_until>stamp and v.first_claimed_at>stamp-interval '23 hours' and a.starts_at>stamp
  and d.proposed_refund_cents>0 and public.sitting_cancellation_policy_matches(d,p_policy),false);
end;
$$;

-- Reçu projeté après POST puis GET du même Refund. Ne change jamais le paiement
-- initial ou la réservation ; la preuve signée et le traitement métier sont un autre lot.
create function public.finish_sitting_paid_refund_sandbox(p_request uuid,p_claim uuid,p_operator uuid,p_session uuid,p_outcome text,p_receipt jsonb default null)
returns text language plpgsql security definer set search_path='' as $$
declare a_id uuid; a public.sitting_payment_attempts; d public.sitting_paid_cancellation_drafts; v public.sitting_paid_cancellation_reviews;
begin
 perform public.require_sitting_payment_operator(p_operator,p_session);
 if p_outcome is null or p_outcome not in('observed','retry_required','review_required') then raise exception 'invalid_outcome' using errcode='22023';end if;
 a_id:=public.lock_sitting_paid_cancellation_review(p_request);
 perform public.require_sitting_payment_operator(p_operator,p_session);
 select * into a from public.sitting_payment_attempts where id=a_id;
 if p_operator in(a.owner_id,a.sitter_id) then raise exception 'conflict_of_interest' using errcode='42501';end if;
 select * into v from public.sitting_paid_cancellation_reviews where request_id=p_request for update;
 if not found or v.state<>'executing' or v.executor_id is distinct from p_operator
  or p_claim is null or v.claim is distinct from p_claim or v.lease_until<=clock_timestamp() then return 'stale';end if;
 if p_outcome='observed' then
  select * into d from public.sitting_paid_cancellation_drafts where request_id=p_request;
  if jsonb_typeof(p_receipt) is distinct from 'object' or p_receipt->'livemode' is distinct from 'false'::jsonb
   or p_receipt->>'request_id' is distinct from p_request::text or p_receipt->>'account' is distinct from a.stripe_account
   or p_receipt->>'intent' is distinct from a.payment_intent_id or p_receipt->>'currency' is distinct from 'eur'
   or p_receipt->'amount' is distinct from to_jsonb(d.proposed_refund_cents)
   or coalesce(p_receipt->>'refund_id','') !~ '^re_[A-Za-z0-9]{1,120}$'
   or coalesce(p_receipt->>'status','') not in('pending','requires_action','succeeded','failed','canceled','unknown')
  then raise exception 'invalid_refund_receipt' using errcode='22023';end if;
  update public.sitting_paid_cancellation_reviews set state='stripe_observed',stripe_refund_id=p_receipt->>'refund_id',
   stripe_status=p_receipt->>'status',stripe_observed_at=clock_timestamp(),claim=null,lease_until=null where request_id=p_request;
  return 'stripe_observed';
 end if;
 if p_receipt is not null then raise exception 'invalid_refund_receipt' using errcode='22023';end if;
 if p_outcome='review_required' or v.first_claimed_at<=clock_timestamp()-interval '23 hours' then
  update public.sitting_paid_cancellation_reviews set state='review_required',claim=null,lease_until=null where request_id=p_request;
  return 'review_required';
 end if;
 update public.sitting_paid_cancellation_reviews set claim=null,lease_until=null where request_id=p_request;
 return 'retry_required';
end;
$$;

revoke all on function public.submit_sitting_paid_cancellation_review(uuid,uuid,uuid,jsonb),public.decide_sitting_paid_cancellation_review(uuid,uuid,uuid,text,jsonb),
 public.claim_sitting_paid_refund_sandbox(uuid,uuid,uuid,jsonb),public.revalidate_sitting_paid_refund_sandbox(uuid,uuid,uuid,uuid,jsonb),public.finish_sitting_paid_refund_sandbox(uuid,uuid,uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.submit_sitting_paid_cancellation_review(uuid,uuid,uuid,jsonb),public.decide_sitting_paid_cancellation_review(uuid,uuid,uuid,text,jsonb),
 public.claim_sitting_paid_refund_sandbox(uuid,uuid,uuid,jsonb),public.revalidate_sitting_paid_refund_sandbox(uuid,uuid,uuid,uuid,jsonb),public.finish_sitting_paid_refund_sandbox(uuid,uuid,uuid,uuid,text,jsonb) to service_role;
commit;
