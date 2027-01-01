-- Projections et pont du parcours sandbox. Aucun nouveau droit client/écriture
-- sur les tables, aucun changement de réservation. Les appels viennent du
-- point d'entrée qui a vérifié le JWT et chargé sa politique serveur.
begin;
create function public.preview_sitting_paid_cancellation_sandbox(p_sitting uuid,p_actor uuid,p_session uuid,p_request uuid,p_policy jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare q jsonb; d public.sitting_paid_cancellation_drafts; r public.sitting_requests;
begin
 perform public.require_sitting_cancellation_actor(p_actor,p_session);
 q:=public.simulate_sitting_paid_cancellation(p_sitting,p_actor,p_request,p_policy);
 -- simulate a déjà verrouillé la tentative : une soumission concurrente ne
 -- peut pas créer un deuxième dossier actif entre ces deux contrôles.
 perform public.require_sitting_cancellation_actor(p_actor,p_session);
 select * into d from public.sitting_paid_cancellation_drafts where request_id=p_request and actor_id=p_actor;
 select * into r from public.sitting_requests where id=p_sitting;
 if d.request_id is null or d.phase<>'before' or r.starts_at<=clock_timestamp()
  or d.created_at<=clock_timestamp()-interval '10 minutes'
  or d.timing_band is distinct from public.sitting_paid_cancellation_band(r.starts_at,r.ends_at,clock_timestamp())
  or not public.sitting_cancellation_policy_matches(d,p_policy)
  or exists(select 1 from public.sitting_paid_cancellation_reviews v where v.attempt_id=d.attempt_id and v.state<>'rejected')
 then raise exception 'request_unavailable' using errcode='55000';end if;
 return q;
end;
$$;

create function public.read_sitting_paid_cancellation_sandbox(p_sitting uuid,p_actor uuid,p_session uuid,p_policy jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.sitting_payment_attempts; r public.sitting_requests; v public.sitting_paid_cancellation_reviews; d public.sitting_paid_cancellation_drafts;
 review jsonb:=null; role_name text; band_name text; can_quote boolean;
begin
 perform public.require_sitting_cancellation_actor(p_actor,p_session);
 select * into a from public.sitting_payment_attempts where sitting_id=p_sitting and p_actor in(owner_id,sitter_id);
 if not found or a.payment_state<>'paid' then raise exception 'request_unavailable' using errcode='42501';end if;
 select * into r from public.sitting_requests where id=p_sitting and owner_id=a.owner_id and sitter_id=a.sitter_id;
 if not found or r.status<>'confirmed' or r.paid_at is distinct from a.paid_at then raise exception 'request_unavailable' using errcode='42501';end if;
 role_name:=case when p_actor=a.owner_id then 'owner' else 'sitter' end;
 band_name:=public.sitting_paid_cancellation_band(r.starts_at,r.ends_at,clock_timestamp());
 can_quote:=r.starts_at>clock_timestamp() and jsonb_typeof(p_policy->role_name->band_name)='object';
 select * into v from public.sitting_paid_cancellation_reviews where attempt_id=a.id
 order by (state<>'rejected') desc,submitted_at desc,request_id desc limit 1;
 if found then
  select * into d from public.sitting_paid_cancellation_drafts where request_id=v.request_id;
  if v.state<>'rejected' then can_quote:=false;end if;
  -- Les deux participants voient la demande soumise, jamais une simulation
  -- privée, l'opérateur, le bail, un Stripe ID ni les identifiants de personnes.
  review:=jsonb_build_object('request_id',v.request_id,'state',v.state,'actor_role',d.actor_role,
   'proposed_refund_cents',d.proposed_refund_cents,'original_amount_cents',d.original_amount_cents,
   'submitted_at',v.submitted_at,'stripe_status',v.stripe_status);
 end if;
 return jsonb_build_object('can_quote',coalesce(can_quote,false),'review',review);
end;
$$;

-- Liste paginée : projection réservée aux opérateurs existants, sans PII ni
-- identifiants Stripe. Aucune action du compte partie à la garde autorisée.
create function public.list_sitting_paid_cancellation_operator_sandbox(p_operator uuid,p_session uuid,p_policy jsonb,
 p_limit integer default 50,p_after_at timestamptz default null,p_after_request uuid default null)
returns table(request_id uuid,attempt_id uuid,actor_role text,state text,timing_band text,policy_version text,
 original_amount_cents bigint,proposed_refund_cents bigint,refund_application_fee boolean,submitted_at timestamptz,
 stripe_status text,can_approve boolean,can_reject boolean,can_execute boolean)
language plpgsql security definer set search_path='' as $$
begin
 perform public.require_sitting_payment_operator(p_operator,p_session);
 if p_limit is null or p_limit<1 or p_limit>100 or (p_after_at is null)<>(p_after_request is null) then
  raise exception 'invalid_pagination' using errcode='22023';end if;
 return query select v.request_id,v.attempt_id,d.actor_role,v.state,d.timing_band,d.policy_version,
 d.original_amount_cents,d.proposed_refund_cents,d.refund_application_fee,v.submitted_at,v.stripe_status,
 (v.state='submitted' and p_operator not in(a.owner_id,a.sitter_id) and a.starts_at>clock_timestamp()
  and a.payment_state='paid' and r.status='confirmed' and public.sitting_cancellation_policy_matches(d,p_policy)),
 (v.state='submitted' and p_operator not in(a.owner_id,a.sitter_id)),
 (v.state in('approved_for_sandbox','executing') and p_operator not in(a.owner_id,a.sitter_id)
  and d.proposed_refund_cents>0 and a.starts_at>clock_timestamp()
  and a.payment_state='paid' and r.status='confirmed' and (v.lease_until is null or v.lease_until<=clock_timestamp())
  and (v.first_claimed_at is null or v.first_claimed_at>clock_timestamp()-interval '23 hours')
  and public.sitting_cancellation_policy_matches(d,p_policy))
 from public.sitting_paid_cancellation_reviews v join public.sitting_paid_cancellation_drafts d on d.request_id=v.request_id
 join public.sitting_payment_attempts a on a.id=v.attempt_id join public.sitting_requests r on r.id=a.sitting_id
 where v.state<>'rejected' and (p_after_at is null or (v.submitted_at,v.request_id)>(p_after_at,p_after_request))
 order by v.submitted_at,v.request_id limit p_limit;
end;
$$;
create index sitting_paid_cancellation_reviews_queue on public.sitting_paid_cancellation_reviews(submitted_at,request_id) where state<>'rejected';

revoke all on function public.preview_sitting_paid_cancellation_sandbox(uuid,uuid,uuid,uuid,jsonb),
 public.read_sitting_paid_cancellation_sandbox(uuid,uuid,uuid,jsonb),
 public.list_sitting_paid_cancellation_operator_sandbox(uuid,uuid,jsonb,integer,timestamptz,uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.preview_sitting_paid_cancellation_sandbox(uuid,uuid,uuid,uuid,jsonb),
 public.read_sitting_paid_cancellation_sandbox(uuid,uuid,uuid,jsonb),
 public.list_sitting_paid_cancellation_operator_sandbox(uuid,uuid,jsonb,integer,timestamptz,uuid) to service_role;
commit;
