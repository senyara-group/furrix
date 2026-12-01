-- Signal explicite pour le relais client vers la coordination, sans analyser un message humain.
begin;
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
  raise exception 'Paiement à rapprocher avant modification de la garde' using errcode='P7101';
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;

-- Projection limitée aux deux participants, pour conserver le suivi après rechargement.
drop function public.list_my_sittings(uuid);
create function public.list_my_sittings(p_id uuid default null)
returns table(id uuid, role text, owner_id uuid, sitter_id uuid, other_name text, sitter_kind text, sitter_city text,
 pet_id uuid, pet_name text, pet_species text, pet_breed text, pet_age text, pet_weight text, pet_photo text,
 service text, starts_at timestamptz, ends_at timestamptz, units integer, unit_price_cents integer, message text, status text,
 cancelled_by uuid, cancel_note text, responded_at timestamptz, paid_at timestamptz, created_at timestamptz, updated_at timestamptz,
 report_id bigint, report_status text, report_at timestamptz, sitter_photo text,cancellation_status text,cancellation_action text)
language plpgsql stable security definer set search_path='' as $$
declare uid uuid := public.require_sitting_beta();
begin
 return query
 select r.id,case when r.owner_id=uid then 'owner' else 'sitter' end,r.owner_id,r.sitter_id,
 pr.name,sp.kind,sp.city,p.id,p.name,p.species,p.breed,p.age,p.weight,
 case when r.owner_id=uid then p.photos[1] end,
 r.service,r.starts_at,r.ends_at,r.units,r.unit_price_cents,r.message,r.status,r.cancelled_by,r.cancel_note,
 r.responded_at,r.paid_at,r.created_at,r.updated_at,rep.id,rep.status,rep.created_at,sp.photo,c.result,c.action
 from public.sitting_requests r
 join public.pets p on p.id=r.pet_id
 join public.profiles pr on pr.id=case when r.owner_id=uid then r.sitter_id else r.owner_id end
 left join public.sitter_profiles sp on sp.user_id=r.sitter_id
 left join lateral(select x.id,x.status,x.created_at from public.sitting_reports x where x.sitting_id=r.id and x.reporter_id=uid order by x.id desc limit 1) rep on true
 left join public.sitting_payment_attempts a on a.sitting_id=r.id
 left join public.sitting_checkout_cancellations c on c.attempt_id=a.id
 where uid in(r.owner_id,r.sitter_id) and (p_id is null or r.id=p_id)
 order by r.starts_at desc,r.id limit 100;
end $$;
revoke all on function public.list_my_sittings(uuid) from public,anon,authenticated;
grant execute on function public.list_my_sittings(uuid) to authenticated;
commit;
