-- Intervention manuelle exceptionnelle : aucun accès applicatif, aucune preuve Stripe automatique.
begin;
create table public.sitting_checkout_refusal_closures (
 attempt_id uuid primary key references public.sitting_payment_attempts(id),
 operator_id uuid not null,
 operator_session_id uuid not null,
 stripe_request_id text not null unique check(stripe_request_id ~ '^req_[A-Za-z0-9]{1,100}$'),
 evidence_sha256 text not null check(evidence_sha256 ~ '^[0-9a-f]{64}$'),
 reason text not null check(reason='unsupported_payment_method_types'),
 action text not null check(action in('withdraw','decline')),
 reviewed_at timestamptz not null default clock_timestamp()
);
alter table public.sitting_checkout_refusal_closures enable row level security;
revoke all on public.sitting_checkout_refusal_closures from public,anon,authenticated,service_role;
-- Lecture de suivi serveur uniquement ; même service_role ne peut ni attester ni clôturer.
grant select on public.sitting_checkout_refusal_closures to service_role;
alter table public.sitting_checkout_cancellations drop constraint sitting_checkout_cancellations_result_check;
alter table public.sitting_checkout_cancellations add constraint sitting_checkout_cancellations_result_check
 check(result in('pending','expired','review','creation_rejected'));

create function public.close_rejected_sitting_checkout(p_attempt uuid,p_operator uuid,p_session uuid,p_evidence jsonb)
returns text language plpgsql security invoker set search_path='' as $$
declare a public.sitting_payment_attempts;r public.sitting_requests;c public.sitting_checkout_cancellations;
 audit public.sitting_checkout_refusal_closures;
begin
 -- Appel SQL administratif seulement. Ces attestations viennent d'une revue humaine des journaux.
 perform public.require_sitting_payment_operator(p_operator,p_session);
 if p_evidence is null or jsonb_typeof(p_evidence)<>'object' then raise exception 'Revue Stripe requise' using errcode='22023';end if;
 if (select count(*) from jsonb_object_keys(p_evidence))<>10
  or p_evidence->>'request_id' is null or (p_evidence->>'request_id') !~ '^req_[A-Za-z0-9]{1,100}$'
  or p_evidence->>'sha256' is null or (p_evidence->>'sha256') !~ '^[0-9a-f]{64}$'
  or p_evidence->'http_status' is distinct from '400'::jsonb
  or p_evidence->>'error_type' is distinct from 'invalid_request_error'
  or p_evidence->>'error_param' is distinct from 'payment_method_types'
  or p_evidence->'all_creation_requests_reviewed' is distinct from 'true'::jsonb
  or p_evidence->'no_session_created' is distinct from 'true'::jsonb
  or p_evidence->>'reason' is distinct from 'unsupported_payment_method_types'
 then raise exception 'Refus certain non attesté' using errcode='22023';end if;
 select * into a from public.sitting_payment_attempts where id=p_attempt;
 if not found then raise exception 'Tentative absente' using errcode='22023';end if;
 perform public.lock_meeting_owners(a.owner_id,a.sitter_id);
 perform pg_advisory_xact_lock(hashtextextended('sitting-schedule:'||a.sitter_id::text,0));
 perform 1 from public.profiles where id in(a.owner_id,a.sitter_id) order by id for share;
 select * into r from public.sitting_requests where id=a.sitting_id for update;
 select * into a from public.sitting_payment_attempts where id=p_attempt for update;
 select * into c from public.sitting_checkout_cancellations where attempt_id=p_attempt for update;
 -- Une révocation concurrente de l'opérateur ou de sa session interdit l'intervention.
 perform 1 from public.sitting_payment_operators where user_id=p_operator and active for share;
 if not found then raise exception 'Opérateur révoqué' using errcode='42501';end if;
 perform 1 from auth.sessions where id=p_session and user_id=p_operator and (not_after is null or not_after>clock_timestamp()) for share;
 if not found or public.account_deletion_pending(p_operator) then raise exception 'Session terminée' using errcode='42501';end if;
 if p_evidence->>'account' is distinct from a.stripe_account
  or p_evidence->>'idempotency_key' is distinct from 'furrix-sitting-checkout-v1-'||a.id::text
 then raise exception 'Preuve liée à une autre tentative' using errcode='22023';end if;
 select * into audit from public.sitting_checkout_refusal_closures where attempt_id=p_attempt;
 if found then
  if audit.operator_id<>p_operator or audit.stripe_request_id<>p_evidence->>'request_id'
   or audit.evidence_sha256<>p_evidence->>'sha256' then raise exception 'Revue différente' using errcode='22023';end if;
  if a.payment_state='failed' and a.stripe_session_id is null and a.payment_intent_id is null
   and r.paid_at is null and c.result='creation_rejected'
   and r.status=(case when c.action='withdraw' then 'withdrawn' else 'declined' end) then return 'closed';end if;
  raise exception 'État modifié après clôture' using errcode='55000';
 end if;
 if a.lease_until>clock_timestamp() or c.lease_until>clock_timestamp()
  or exists(select 1 from public.sitting_payment_resolutions where attempt_id=p_attempt and state='pending' and lease_until>clock_timestamp())
 then raise exception 'Traitement en cours' using errcode='55P03';end if;
 if a.stripe_session_id is not null or a.payment_intent_id is not null or a.paid_at is not null
  or a.payment_state not in('prepared','review') or r.paid_at is not null or r.status<>'accepted'
  or c.attempt_id is null or c.result not in('pending','review')
  or clock_timestamp()<=to_timestamp(a.expires_at)+interval '2 minutes'
  or exists(select 1 from public.sitting_payment_events where attempt_id=p_attempt)
 then raise exception 'Rapprochement nécessaire' using errcode='55000';end if;
 -- Ne pas créer une annulation au nom d'une personne : son intention doit préexister.
 if not((c.action='withdraw' and c.actor_id=a.owner_id) or (c.action='decline' and c.actor_id=a.sitter_id))
 then raise exception 'Intention non autorisée' using errcode='42501';end if;
 insert into public.sitting_checkout_refusal_closures(attempt_id,operator_id,operator_session_id,stripe_request_id,evidence_sha256,reason,action)
 values(a.id,p_operator,p_session,p_evidence->>'request_id',p_evidence->>'sha256','unsupported_payment_method_types',c.action);
 update public.sitting_payment_attempts set payment_state='failed',claim=null,lease_until=null where id=a.id;
 update public.sitting_checkout_cancellations set result='creation_rejected',claim=null,lease_until=null where attempt_id=a.id;
 update public.sitting_payment_resolutions set state='held',outcome='interrupted',claim=null,lease_until=null,finished_at=clock_timestamp()
 where attempt_id=a.id and state='pending';
 update public.sitting_requests set status=case when c.action='withdraw' then 'withdrawn' else 'declined' end,
  responded_at=case when c.action='decline' then clock_timestamp() else responded_at end,updated_at=clock_timestamp() where id=r.id;
 return 'closed';
end $$;
-- Ni utilisateur, ni fonction Edge : exécution réservée au propriétaire de la fonction (administration SQL).
revoke all on function public.close_rejected_sitting_checkout(uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;

create or replace function public.guard_sitting_checkout_request() returns trigger
language plpgsql security definer set search_path='' as $$
declare a public.sitting_payment_attempts; c public.sitting_checkout_cancellations; expected public.sitting_requests;
begin
 select * into a from public.sitting_payment_attempts where sitting_id=old.id;
 if found and (tg_op='DELETE' or new is distinct from old) then
  if tg_op='UPDATE' and old.status='accepted' then
   expected:=old;expected.updated_at:=new.updated_at;
   if new.status='confirmed' and a.payment_state='paid' and new.paid_at=a.paid_at then
    expected.status:='confirmed';expected.paid_at:=a.paid_at;
    if new is not distinct from expected then return new;end if;
   end if;
   select * into c from public.sitting_checkout_cancellations where attempt_id=a.id;
   if ((c.result='expired' and a.payment_state='expired') or
    (c.result='creation_rejected' and a.payment_state='failed' and a.stripe_session_id is null and a.payment_intent_id is null
     and exists(select 1 from public.sitting_checkout_refusal_closures x where x.attempt_id=a.id and x.action=c.action))) and new.status=(case when c.action='withdraw' then 'withdrawn' else 'declined' end) then
    expected.status:=new.status;
    if c.action='decline' then expected.responded_at:=new.responded_at;end if;
    if new is not distinct from expected then return new;end if;
   end if;
  end if;
  raise exception 'Paiement à rapprocher avant modification de la garde' using errcode='P7101';
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;

commit;
