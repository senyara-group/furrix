-- Opérations financières de test : liste d'opérateurs vide par défaut, historique privé.
begin;
create table public.sitting_payment_operators (
 user_id uuid primary key references public.profiles(id) on delete cascade,
 active boolean not null default false
);
create table public.sitting_payment_resolutions (
 id uuid primary key,
 attempt_id uuid not null references public.sitting_payment_attempts(id),
 operator_id uuid not null, -- Référence historique, conservée si le compte opérateur est supprimé.
 state text not null default 'pending' check(state in('pending','done','held')),
 outcome text check(outcome in('open','expired','payment_detected','in_progress','reconciliation_required','interrupted')),
 claim uuid,lease_until timestamptz,
 created_at timestamptz not null default clock_timestamp(),finished_at timestamptz,
 check((claim is null)=(lease_until is null)),
 check((state='pending')=(finished_at is null)),
 check((state='pending')=(outcome is null))
);
create unique index sitting_payment_resolution_pending on public.sitting_payment_resolutions(attempt_id) where state='pending';
create index sitting_payment_resolution_history on public.sitting_payment_resolutions(attempt_id,created_at,id);
alter table public.sitting_payment_operators enable row level security;
alter table public.sitting_payment_resolutions enable row level security;
revoke all on public.sitting_payment_operators,public.sitting_payment_resolutions from public,anon,authenticated,service_role;
grant select on public.sitting_payment_operators,public.sitting_payment_resolutions to service_role;

create function public.require_sitting_payment_operator(p_operator uuid,p_session uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 -- Contrôle serveur renouvelé à chaque étape, notamment après la lecture Stripe.
 perform 1 from public.sitting_payment_operators where user_id=p_operator and active;
 if not found or p_operator is null or p_session is null then raise exception 'Opérateur non autorisé' using errcode='42501';end if;
 perform 1 from auth.sessions where id=p_session and user_id=p_operator and (not_after is null or not_after>clock_timestamp());
 if not found or public.account_deletion_pending(p_operator) then raise exception 'Session terminée' using errcode='42501';end if;
end $$;
revoke all on function public.require_sitting_payment_operator(uuid,uuid) from public,anon,authenticated,service_role;

create function public.prepare_sitting_payment_resolution(p_attempt uuid,p_request uuid,p_operator uuid,p_session uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.sitting_payment_attempts;r public.sitting_requests;c public.sitting_checkout_cancellations;o public.sitting_payment_resolutions;
begin
 perform public.require_sitting_payment_operator(p_operator,p_session);
 if p_request is null then raise exception 'Référence requise' using errcode='22023';end if;
 select * into a from public.sitting_payment_attempts where id=p_attempt;
 if not found then raise exception 'Tentative absente' using errcode='22023';end if;
 perform public.lock_meeting_owners(a.owner_id,a.sitter_id);
 perform pg_advisory_xact_lock(hashtextextended('sitting-schedule:'||a.sitter_id::text,0));
 perform 1 from public.profiles where id in(a.owner_id,a.sitter_id) order by id for share;
 select * into r from public.sitting_requests where id=a.sitting_id for update;
 select * into a from public.sitting_payment_attempts where id=p_attempt for update;
 select * into c from public.sitting_checkout_cancellations where attempt_id=p_attempt for update;
 select * into o from public.sitting_payment_resolutions where id=p_request for update;
 if found then
  if o.attempt_id<>p_attempt or o.operator_id<>p_operator then raise exception 'Référence non autorisée' using errcode='42501';end if;
  if o.state<>'pending' then return jsonb_build_object('status',case when o.state='done' and a.payment_state='expired' and c.result='expired' then 'done' else 'held' end);end if;
 end if;
 if a.payment_state='paid' or r.status<>'accepted' or c.result='expired' then raise exception 'Traitement indisponible' using errcode='55000';end if;
 if a.lease_until>clock_timestamp() or c.lease_until>clock_timestamp()
  or exists(select 1 from public.sitting_payment_resolutions where attempt_id=p_attempt and state='pending' and lease_until>clock_timestamp()) then
  raise exception 'Traitement en cours' using errcode='55P03';end if;
 if o.id is null then
  update public.sitting_payment_resolutions set state='held',outcome='interrupted',claim=null,lease_until=null,finished_at=clock_timestamp()
   where attempt_id=p_attempt and state='pending';
  insert into public.sitting_payment_resolutions(id,attempt_id,operator_id) values(p_request,p_attempt,p_operator) returning * into o;
 end if;
 -- Une ancienne réponse d'annulation ne pourra pas terminer après la reprise par l'opérateur.
 update public.sitting_checkout_cancellations set claim=null,lease_until=null where attempt_id=p_attempt and result='pending';
 update public.sitting_payment_resolutions set claim=gen_random_uuid(),lease_until=clock_timestamp()+interval '2 minutes' where id=p_request returning * into o;
 return jsonb_build_object('status','prepared','id',o.id,'claim',o.claim,'operator_id',o.operator_id,
  'can_expire',coalesce(c.result in('pending','review'),false),'session',a.stripe_session_id,
  'saved',jsonb_build_object('id',a.id,'stripe_account',a.stripe_account,'commission_basis_points',a.commission_basis_points::text,
   'prepared_at',a.prepared_at,'expires_at',a.expires_at,'request',jsonb_build_object('owner_id',a.owner_id,'sitter_id',a.sitter_id,'status','accepted',
   'starts_at',a.starts_at,'units',a.units,'unit_price_cents',a.unit_price_cents)));
end $$;

create function public.finish_sitting_payment_resolution(p_request uuid,p_claim uuid,p_operator uuid,p_session uuid,p_outcome text)
returns text language plpgsql security definer set search_path='' as $$
declare a public.sitting_payment_attempts;r public.sitting_requests;c public.sitting_checkout_cancellations;o public.sitting_payment_resolutions; answer text:='held';
begin
 perform public.require_sitting_payment_operator(p_operator,p_session);
 if p_outcome is null or p_outcome not in('open','expired','payment_detected','in_progress','reconciliation_required') then raise exception 'Résultat invalide' using errcode='22023';end if;
 select * into o from public.sitting_payment_resolutions where id=p_request;
 if not found or o.operator_id<>p_operator then raise exception 'Intervention non autorisée' using errcode='42501';end if;
 select * into a from public.sitting_payment_attempts where id=o.attempt_id;
 perform public.lock_meeting_owners(a.owner_id,a.sitter_id);
 perform pg_advisory_xact_lock(hashtextextended('sitting-schedule:'||a.sitter_id::text,0));
 perform 1 from public.profiles where id in(a.owner_id,a.sitter_id) order by id for share;
 select * into r from public.sitting_requests where id=a.sitting_id for update;
 select * into a from public.sitting_payment_attempts where id=a.id for update;
 select * into c from public.sitting_checkout_cancellations where attempt_id=a.id for update;
 select * into o from public.sitting_payment_resolutions where id=p_request for update;
 if o.state<>'pending' then return case when o.state='done' and a.payment_state='expired' and c.result='expired' then 'done' else 'held' end;end if;
 if p_claim is null or o.claim is distinct from p_claim or o.lease_until<=clock_timestamp() then return 'stale';end if;
 if p_outcome='expired' and a.payment_state<>'paid' and a.stripe_session_id is not null and r.status='accepted' and c.result in('pending','review')
  and not exists(select 1 from public.sitting_payment_events e where e.attempt_id=a.id and e.event_type in('checkout.session.completed','checkout.session.async_payment_succeeded') and e.result in('paid','review')) then
  update public.sitting_payment_attempts set payment_state='expired' where id=a.id;
  update public.sitting_checkout_cancellations set result='expired',claim=null,lease_until=null where attempt_id=a.id;
  update public.sitting_requests set status=case when c.action='withdraw' then 'withdrawn' else 'declined' end,
   responded_at=case when c.action='decline' then clock_timestamp() else responded_at end,updated_at=clock_timestamp() where id=r.id;
  answer:='done';
 end if;
 if answer='held' and p_outcome<>'open' then
  if a.payment_state<>'paid' then update public.sitting_payment_attempts set payment_state='review' where id=a.id;end if;
  update public.sitting_checkout_cancellations set result='review',claim=null,lease_until=null where attempt_id=a.id;
 end if;
 update public.sitting_payment_resolutions set state=answer,outcome=p_outcome,claim=null,lease_until=null,finished_at=clock_timestamp() where id=p_request;
 return answer;
end $$;

create function public.release_sitting_payment_resolution(p_request uuid,p_claim uuid,p_operator uuid,p_session uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform public.require_sitting_payment_operator(p_operator,p_session);
 update public.sitting_payment_resolutions set claim=null,lease_until=null where id=p_request and operator_id=p_operator and claim=p_claim and state='pending';
end $$;
revoke all on function public.prepare_sitting_payment_resolution(uuid,uuid,uuid,uuid),public.finish_sitting_payment_resolution(uuid,uuid,uuid,uuid,text),public.release_sitting_payment_resolution(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.prepare_sitting_payment_resolution(uuid,uuid,uuid,uuid),public.finish_sitting_payment_resolution(uuid,uuid,uuid,uuid,text),public.release_sitting_payment_resolution(uuid,uuid,uuid,uuid) to service_role;

-- Ne pas remettre un ancien lien payable pendant qu'un encaissement est à rapprocher.
create function public.guard_checkout_payment_review() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.payment_state='review' and (tg_argv[0]='attachment' or (new.claim is not null and new.claim is distinct from old.claim)) then
  raise exception 'Paiement à rapprocher' using errcode='55000';end if;
 return new;
end $$;
revoke all on function public.guard_checkout_payment_review() from public,anon,authenticated,service_role;
create trigger checkout_payment_review_claim before update of claim on public.sitting_payment_attempts
 for each row execute function public.guard_checkout_payment_review('claim');
create trigger checkout_payment_review_attachment before update of stripe_session_id on public.sitting_payment_attempts
 for each row execute function public.guard_checkout_payment_review('attachment');
commit;
