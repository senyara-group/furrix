-- Socle de simulation : aucun devis n'autorise une annulation ou un remboursement.
-- Pas de règle commerciale implicite, pas de route cliente, pas d'appel Stripe.
begin;
create table public.sitting_paid_cancellation_drafts (
 request_id uuid primary key,
 attempt_id uuid not null references public.sitting_payment_attempts(id),
 actor_id uuid not null references public.profiles(id),
 actor_role text not null check(actor_role in('owner','sitter')),
 phase text not null check(phase in('before','during','after')),
 timing_band text not null check(timing_band in('over_7_days','7_days_to_48h','under_48h','during','after')),
 check((phase='before' and timing_band in('over_7_days','7_days_to_48h','under_48h')) or (phase=timing_band and phase in('during','after'))),
 policy_version text not null check(policy_version ~ '^[A-Za-z0-9_.-]{1,80}$'),
 refund_basis_points integer not null check(refund_basis_points between 0 and 10000),
 original_amount_cents bigint not null check(original_amount_cents between 1 and 99999999),
 proposed_refund_cents bigint not null check(proposed_refund_cents between 0 and original_amount_cents),
 refund_application_fee boolean not null,
 created_at timestamptz not null default clock_timestamp(),
 check(proposed_refund_cents=(original_amount_cents*refund_basis_points+5000)/10000)
);
create index sitting_paid_cancellation_drafts_attempt on public.sitting_paid_cancellation_drafts(attempt_id);
alter table public.sitting_paid_cancellation_drafts enable row level security;
revoke all on public.sitting_paid_cancellation_drafts from public,anon,authenticated,service_role;

-- Durées écoulées (168 h et 48 h), pas des dates calendaires locales.
create function public.sitting_paid_cancellation_band(p_start timestamptz,p_end timestamptz,p_at timestamptz)
returns text language sql stable strict set search_path='' as $$
 select case when p_at>=p_end then 'after' when p_at>=p_start then 'during'
  when p_at<p_start-interval '168 hours' then 'over_7_days'
  when p_at<=p_start-interval '48 hours' then '7_days_to_48h'
  else 'under_48h' end;
$$;
revoke all on function public.sitting_paid_cancellation_band(timestamptz,timestamptz,timestamptz) from public,anon,authenticated,service_role;

-- Le canal futur devra vérifier la session et charger une politique versionnée,
-- approuvée côté serveur (jamais issue du corps de requête). Aucun endpoint aujourd'hui.
-- Une règle absente ou nulle interdit la simulation ; les valeurs ne sont pas choisies ici.
create function public.simulate_sitting_paid_cancellation(p_sitting uuid,p_actor uuid,p_request uuid,p_policy jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.sitting_payment_attempts; r public.sitting_requests; d public.sitting_paid_cancellation_drafts;
 role_name text; phase_name text; band_name text; rule jsonb; version_name text; bps integer; fee boolean; stamp timestamptz;
begin
 if p_sitting is null or p_actor is null or p_request is null then
  raise exception 'invalid_cancellation_draft' using errcode='22023';
 end if;
 select * into a from public.sitting_payment_attempts where sitting_id=p_sitting;
 if not found or p_actor not in(a.owner_id,a.sitter_id) then
  raise exception 'request_unavailable' using errcode='42501';
 end if;
 perform public.lock_meeting_owners(a.owner_id,a.sitter_id);
 perform pg_advisory_xact_lock(hashtextextended('sitting-schedule:'||a.sitter_id::text,0));
 perform 1 from public.profiles where id in(a.owner_id,a.sitter_id) order by id for share;
 -- Même ordre de verrous que record_sitting_payment.
 select * into r from public.sitting_requests where id=p_sitting for update;
 select * into a from public.sitting_payment_attempts where id=a.id for update;
 if not found or r.id is null or r.owner_id<>a.owner_id or r.sitter_id<>a.sitter_id
  or r.status<>'confirmed' or a.payment_state<>'paid' or a.paid_at is null
  or r.paid_at is distinct from a.paid_at or a.payment_intent_id is null or a.stripe_session_id is null
  or r.units<>a.units or r.unit_price_cents<>a.unit_price_cents or r.starts_at<>a.starts_at
  or p_actor not in(a.owner_id,a.sitter_id)
  or public.account_deletion_pending(a.owner_id) or public.account_deletion_pending(a.sitter_id)
 then raise exception 'request_unavailable' using errcode='42501';end if;
 -- Sérialise aussi une référence réutilisée sur une autre tentative.
 perform pg_advisory_xact_lock(hashtextextended('sitting-paid-cancel-draft:'||p_request::text,0));
 select * into d from public.sitting_paid_cancellation_drafts where request_id=p_request;
 if found then
  if d.attempt_id<>a.id or d.actor_id<>p_actor then raise exception 'request_unavailable' using errcode='42501';end if;
  -- Réponse immuable en cas de perte réseau : pas de recalcul sur une nouvelle règle.
 else
  stamp:=clock_timestamp();
  role_name:=case when p_actor=a.owner_id then 'owner' else 'sitter' end;
  phase_name:=case when stamp<r.starts_at then 'before' when stamp<r.ends_at then 'during' else 'after' end;
  -- Cadrage produit 25/12 : > 7 jours, de 7 jours à 48 h inclus, < 48 h.
  -- Durées écoulées (168 h et 48 h), pas des dates calendaires locales.
  band_name:=public.sitting_paid_cancellation_band(r.starts_at,r.ends_at,stamp);
  version_name:=p_policy->>'version';
  rule:=p_policy->role_name->band_name;
  if jsonb_typeof(p_policy) is distinct from 'object' or coalesce(version_name,'') !~ '^[A-Za-z0-9_.-]{1,80}$'
   or jsonb_typeof(p_policy->'version') is distinct from 'string'
   or jsonb_typeof(rule) is distinct from 'object'
   or jsonb_typeof(rule->'refund_basis_points') is distinct from 'number'
   or coalesce(rule->>'refund_basis_points','') !~ '^(0|[1-9][0-9]{0,3}|10000)$'
   or jsonb_typeof(rule->'refund_application_fee') is distinct from 'boolean'
  then raise exception 'cancellation_policy_unconfigured' using errcode='22023';end if;
  bps:=(rule->>'refund_basis_points')::integer;
  fee:=(rule->>'refund_application_fee')::boolean;
  if fee and (a.amount_cents*bps+5000)/10000=0 then
   raise exception 'cancellation_policy_unconfigured' using errcode='22023';end if;
  insert into public.sitting_paid_cancellation_drafts(request_id,attempt_id,actor_id,actor_role,phase,timing_band,policy_version,
   refund_basis_points,original_amount_cents,proposed_refund_cents,refund_application_fee,created_at)
  values(p_request,a.id,p_actor,role_name,phase_name,band_name,version_name,bps,a.amount_cents,
   (a.amount_cents*bps+5000)/10000,fee,stamp)
  returning * into d;
 end if;
 -- Ce montant concerne le prix initial. Avant tout devis contractuel, il faudra
 -- relire Stripe, les remboursements externes et les litiges : ce n'est pas le solde remboursable.
 return jsonb_build_object('request_id',d.request_id,'state','simulation_only','policy_version',d.policy_version,
  'actor_role',d.actor_role,'phase',d.phase,'timing_band',d.timing_band,'currency','eur','original_amount_cents',d.original_amount_cents,
  'proposed_refund_cents',d.proposed_refund_cents,'refund_application_fee',d.refund_application_fee,'created_at',d.created_at);
end;
$$;
revoke all on function public.simulate_sitting_paid_cancellation(uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.simulate_sitting_paid_cancellation(uuid,uuid,uuid,jsonb) to service_role;
commit;
