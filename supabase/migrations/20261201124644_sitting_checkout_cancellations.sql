-- Coordination serveur uniquement ; aucune route ni activation dans ce lot.
begin;
create table public.sitting_checkout_cancellations (
 attempt_id uuid primary key references public.sitting_payment_attempts(id),
 actor_id uuid not null references public.profiles(id),
 action text not null check(action in('withdraw','decline')),
 result text not null default 'pending' check(result in('pending','expired','review')),
 claim uuid, lease_until timestamptz,
 created_at timestamptz not null default clock_timestamp(),
 check((claim is null)=(lease_until is null))
);
create index sitting_checkout_cancellations_actor on public.sitting_checkout_cancellations(actor_id);
alter table public.sitting_checkout_cancellations enable row level security;
revoke all on public.sitting_checkout_cancellations from public,anon,authenticated,service_role;
grant select on public.sitting_checkout_cancellations to service_role;

create function public.guard_checkout_during_cancellation() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.claim is not null and new.claim is distinct from old.claim
  and exists(select 1 from public.sitting_checkout_cancellations where attempt_id=new.id) then
  raise exception 'Annulation en cours ou paiement à rapprocher' using errcode='55000';end if;
 return new;
end $$;
revoke all on function public.guard_checkout_during_cancellation() from public,anon,authenticated;
create trigger checkout_cancellation_claim before update of claim on public.sitting_payment_attempts
 for each row execute function public.guard_checkout_during_cancellation();

-- Un ancien appel réseau peut revenir après expiration de son bail : ne pas lui remettre un lien payable.
create function public.guard_checkout_attachment_during_cancellation() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.sitting_checkout_cancellations where attempt_id=new.id) then
  raise exception 'Annulation en cours ou paiement à rapprocher' using errcode='55000';end if;
 return new;
end $$;
revoke all on function public.guard_checkout_attachment_during_cancellation() from public,anon,authenticated;
create trigger checkout_cancellation_attachment before update of stripe_session_id on public.sitting_payment_attempts
 for each row execute function public.guard_checkout_attachment_during_cancellation();

-- Identité et session proviennent du jeton vérifié par la future fonction Edge, jamais du corps client.
create function public.prepare_sitting_checkout_cancellation(p_sitting uuid,p_actor uuid,p_session uuid,p_action text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.sitting_requests; a public.sitting_payment_attempts; c public.sitting_checkout_cancellations;
begin
 if p_action is null or p_action not in('withdraw','decline') then raise exception 'Action invalide' using errcode='22023';end if;
 select * into r from public.sitting_requests where id=p_sitting;
 if not found or p_actor is null or not((p_action='withdraw' and p_actor=r.owner_id) or (p_action='decline' and p_actor=r.sitter_id)) then
  raise exception 'Action non autorisée' using errcode='42501';end if;
 perform public.lock_meeting_owners(r.owner_id,r.sitter_id);
 perform pg_advisory_xact_lock(hashtextextended('sitting-schedule:'||r.sitter_id::text,0));
 perform 1 from public.profiles where id in(r.owner_id,r.sitter_id) order by id for share;
 select * into r from public.sitting_requests where id=p_sitting for update;
 if not found or not((p_action='withdraw' and p_actor=r.owner_id) or (p_action='decline' and p_actor=r.sitter_id)) then
  raise exception 'Action non autorisée' using errcode='42501';end if;
 perform 1 from auth.sessions where id=p_session and user_id=p_actor and (not_after is null or not_after>clock_timestamp()) for share;
 if not found then raise exception 'Session terminée' using errcode='42501';end if;
 if not public.meeting_member_active(p_actor) or public.account_deletion_pending(p_actor) then raise exception 'Accès refusé' using errcode='42501';end if;
 select * into a from public.sitting_payment_attempts where sitting_id=r.id for update;
 if not found then raise exception 'Aucune tentative de paiement' using errcode='22023';end if;
 select * into c from public.sitting_checkout_cancellations where attempt_id=a.id for update;
 if c.attempt_id is not null then
  if c.actor_id<>p_actor or c.action<>p_action then raise exception 'Une autre annulation est enregistrée' using errcode='55000';end if;
  if c.result='expired' then return jsonb_build_object('status','done');end if;
  if c.result='review' then return jsonb_build_object('status','review');end if;
 end if;
 if r.status<>'accepted' or a.payment_state in('paid','review') then raise exception 'Paiement à rapprocher' using errcode='55000';end if;
 -- Un appel Checkout déjà engagé doit finir ou perdre son bail avant de prendre en charge l'annulation.
 if a.lease_until>clock_timestamp() or c.lease_until>clock_timestamp() then raise exception 'Préparation en cours' using errcode='55P03';end if;
 if c.attempt_id is null then
  insert into public.sitting_checkout_cancellations(attempt_id,actor_id,action) values(a.id,p_actor,p_action) returning * into c;
 end if;
 update public.sitting_checkout_cancellations set claim=gen_random_uuid(),lease_until=clock_timestamp()+interval '2 minutes'
  where attempt_id=a.id returning * into c;
 return jsonb_build_object('status','prepared','claim',c.claim,'session',a.stripe_session_id,
  'saved',jsonb_build_object('id',a.id,'stripe_account',a.stripe_account,'commission_basis_points',a.commission_basis_points::text,
   'prepared_at',a.prepared_at,'expires_at',a.expires_at,'request',jsonb_build_object('owner_id',a.owner_id,'sitter_id',a.sitter_id,
    'status','accepted','starts_at',a.starts_at,'units',a.units,'unit_price_cents',a.unit_price_cents)));
end $$;
revoke all on function public.prepare_sitting_checkout_cancellation(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.prepare_sitting_checkout_cancellation(uuid,uuid,uuid,text) to service_role;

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
   if c.result='expired' and a.payment_state='expired' and new.status=(case when c.action='withdraw' then 'withdrawn' else 'declined' end) then
    expected.status:=new.status;
    if c.action='decline' then expected.responded_at:=new.responded_at;end if;
    if new is not distinct from expected then return new;end if;
   end if;
  end if;
  raise exception 'Paiement à rapprocher avant modification de la garde' using errcode='55000';
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;

create function public.finish_sitting_checkout_cancellation(p_attempt uuid,p_claim uuid,p_outcome text)
returns text language plpgsql security definer set search_path='' as $$
declare a public.sitting_payment_attempts; c public.sitting_checkout_cancellations; r public.sitting_requests;
begin
 if p_outcome is null or p_outcome not in('expired','payment_detected','in_progress','reconciliation_required') then
  raise exception 'Résultat invalide' using errcode='22023';end if;
 select * into a from public.sitting_payment_attempts where id=p_attempt;
 if not found then raise exception 'Tentative absente' using errcode='22023';end if;
 perform public.lock_meeting_owners(a.owner_id,a.sitter_id);
 perform pg_advisory_xact_lock(hashtextextended('sitting-schedule:'||a.sitter_id::text,0));
 perform 1 from public.profiles where id in(a.owner_id,a.sitter_id) order by id for share;
 select * into r from public.sitting_requests where id=a.sitting_id for update;
 select * into a from public.sitting_payment_attempts where id=p_attempt for update;
 select * into c from public.sitting_checkout_cancellations where attempt_id=p_attempt for update;
 if not found then raise exception 'Annulation absente' using errcode='22023';end if;
 if c.result='expired' then return 'done';end if;
 if c.result='review' then return 'review';end if;
 if p_claim is null or c.claim is distinct from p_claim then return 'stale';end if;
 if p_outcome<>'expired' or a.payment_state in('paid','review') or r.status<>'accepted' or a.stripe_session_id is null then
  update public.sitting_checkout_cancellations set result='review',claim=null,lease_until=null where attempt_id=p_attempt;
  if a.payment_state<>'paid' then update public.sitting_payment_attempts set payment_state='review' where id=p_attempt;end if;
  return 'review';
 end if;
 update public.sitting_payment_attempts set payment_state='expired' where id=p_attempt;
 update public.sitting_checkout_cancellations set result='expired',claim=null,lease_until=null where attempt_id=p_attempt;
 update public.sitting_requests set status=case when c.action='withdraw' then 'withdrawn' else 'declined' end,
  responded_at=case when c.action='decline' then clock_timestamp() else responded_at end,updated_at=clock_timestamp() where id=r.id;
 return 'done';
end $$;
revoke all on function public.finish_sitting_checkout_cancellation(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.finish_sitting_checkout_cancellation(uuid,uuid,text) to service_role;

create function public.release_sitting_checkout_cancellation(p_attempt uuid,p_claim uuid) returns void
language sql security definer set search_path='' as $$
 update public.sitting_checkout_cancellations set claim=null,lease_until=null where attempt_id=p_attempt and claim=p_claim and result='pending';
$$;
revoke all on function public.release_sitting_checkout_cancellation(uuid,uuid) from public,anon,authenticated;
grant execute on function public.release_sitting_checkout_cancellation(uuid,uuid) to service_role;

-- Conserver toutes les validations du récepteur et empêcher la confirmation si un retrait a déjà été réservé.
alter function public.record_sitting_payment(jsonb) rename to record_sitting_payment_core;
revoke all on function public.record_sitting_payment_core(jsonb) from public,anon,authenticated,service_role;
create function public.record_sitting_payment(p_receipt jsonb) returns text
language plpgsql security definer set search_path='' as $$
declare a public.sitting_payment_attempts;
begin
 select * into a from public.sitting_payment_attempts where id=(p_receipt->>'attempt')::uuid;
 if found and a.stripe_account=p_receipt->>'account' then
  perform public.lock_meeting_owners(a.owner_id,a.sitter_id);
  perform pg_advisory_xact_lock(hashtextextended('sitting-schedule:'||a.sitter_id::text,0));
  perform 1 from public.profiles where id in(a.owner_id,a.sitter_id) order by id for share;
  perform 1 from public.sitting_requests where id=a.sitting_id for update;
  select * into a from public.sitting_payment_attempts where id=a.id for update;
  if a.payment_state<>'paid' and p_receipt->>'paid_event'='true'
   and exists(select 1 from public.sitting_checkout_cancellations where attempt_id=a.id) then
   update public.sitting_payment_attempts set payment_state='review' where id=a.id;
   update public.sitting_checkout_cancellations set result='review',claim=null,lease_until=null where attempt_id=a.id;
  end if;
 end if;
 return public.record_sitting_payment_core(p_receipt);
end $$;
revoke all on function public.record_sitting_payment(jsonb) from public,anon,authenticated;
grant execute on function public.record_sitting_payment(jsonb) to service_role;
commit;
