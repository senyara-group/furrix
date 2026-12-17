-- Prestations des professionnels : identifiant unique et stable au lieu du nom.
-- - chaque prestation existante reçoit un identifiant (les rendez-vous existants gardent leur copie nom/unité/tarif) ;
-- - l'enregistrement conserve les identifiants envoyés, en crée pour les nouvelles prestations,
--   et refuse deux prestations au même nom ou au même identifiant ;
-- - une demande de rendez-vous désigne la prestation par son identifiant (le nom reste accepté pour les anciennes versions de l'app).
-- Retour arrière : supabase/operations/rollback_professional_service_ids.sql
begin;

update public.professional_profiles p set services=(
  select coalesce(jsonb_agg(case when x ? 'id' then x else x||jsonb_build_object('id',gen_random_uuid()) end order by o),'[]'::jsonb)
  from jsonb_array_elements(p.services) with ordinality t(x,o))
where exists(select 1 from jsonb_array_elements(p.services) x where not x ? 'id');

alter table public.professional_appointments add column service_id uuid;
-- Rattachement des rendez-vous existants quand le nom désigne encore une seule prestation (simple référence : la copie fait foi).
update public.professional_appointments a set service_id=(x->>'id')::uuid
from public.professional_profiles p cross join lateral jsonb_array_elements(p.services) x
where p.user_id=a.professional_id and x->>'name'=a.service_name
 and (select count(*) from jsonb_array_elements(p.services) y where y->>'name'=a.service_name)=1;

create or replace function public.save_professional_profile(p_name text,p_category text,p_city text,p_lat numeric,p_lng numeric,p_bio text,p_species text[],p_hours text,p_accessibility text,p_phone text,p_website text,p_services jsonb,p_active boolean)
returns public.professional_profiles language plpgsql volatile security definer set search_path='' as $$
declare uid uuid:=auth.uid(); item jsonb; result public.professional_profiles; clean jsonb:='[]'; cents numeric; sid uuid; ids uuid[]:='{}'; names text[]:='{}';
begin
 if uid is null or not public.can_use_private_beta() then raise exception 'Accès bêta requis' using errcode='42501';end if;
 if p_services is null or jsonb_typeof(p_services)<>'array' then raise exception 'Prestations invalides' using errcode='22023';end if;
 if jsonb_array_length(p_services) not between 1 and 20 then raise exception 'Une à vingt prestations requises' using errcode='22023';end if;
 for item in select value from jsonb_array_elements(p_services) loop
  if jsonb_typeof(item)<>'object' or jsonb_typeof(item->'name') is distinct from 'string' or char_length(btrim(item->>'name')) not between 2 and 100
   or jsonb_typeof(item->'unit') is distinct from 'string' or char_length(btrim(item->>'unit')) not between 1 and 30 then raise exception 'Prestation invalide' using errcode='22023';end if;
  cents:=null;
  if item ? 'price_cents' and item->'price_cents'<>'null'::jsonb then
   if jsonb_typeof(item->'price_cents')<>'number' then raise exception 'Tarif invalide' using errcode='22023';end if;
   cents:=(item->>'price_cents')::numeric;
   if cents<0 or cents>1000000 or cents<>trunc(cents) then raise exception 'Tarif invalide' using errcode='22023';end if;
  end if;
  if item ? 'id' and item->'id'<>'null'::jsonb then
   if jsonb_typeof(item->'id')<>'string' or (item->>'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'Prestation invalide' using errcode='22023';end if;
   sid:=(item->>'id')::uuid;
  else
   sid:=gen_random_uuid();
  end if;
  if sid=any(ids) then raise exception 'Prestation en double' using errcode='23505';end if;
  if lower(btrim(item->>'name'))=any(names) then raise exception 'Deux prestations portent le même nom' using errcode='23505';end if;
  ids:=ids||sid; names:=names||lower(btrim(item->>'name'));
  clean:=clean||jsonb_build_array(jsonb_build_object('id',sid,'name',btrim(item->>'name'),'unit',btrim(item->>'unit'),'price_cents',cents));
 end loop;
 perform pg_advisory_xact_lock(hashtextextended('professional:'||uid::text,0));
 insert into public.professional_profiles(user_id,name,category,city,latitude,longitude,bio,species,hours,accessibility,phone,website,services,active)
 values(uid,btrim(p_name),p_category,btrim(p_city),round(p_lat,2),round(p_lng,2),btrim(p_bio),p_species,btrim(coalesce(p_hours,'')),btrim(coalesce(p_accessibility,'')),nullif(btrim(p_phone),''),nullif(btrim(p_website),''),clean,p_active)
 on conflict(user_id) do update set name=excluded.name,category=excluded.category,city=excluded.city,latitude=excluded.latitude,longitude=excluded.longitude,bio=excluded.bio,species=excluded.species,hours=excluded.hours,accessibility=excluded.accessibility,phone=excluded.phone,website=excluded.website,services=excluded.services,active=excluded.active,updated_at=now()
 returning * into result;
 return result;
end $$;

drop function public.request_professional_appointment(uuid,uuid,text,text,boolean,uuid);
create function public.request_professional_appointment(p_slot uuid,p_pet uuid,p_service text,p_message text,p_share boolean,p_request uuid,p_service_id uuid default null) returns uuid
language plpgsql volatile security definer set search_path='' as $$
declare uid uuid:=auth.uid();s public.professional_slots;old public.professional_appointments;item jsonb;matches integer;
begin
 if uid is null or not public.can_use_private_beta() then raise exception 'Accès bêta requis' using errcode='42501';end if;
 select * into s from public.professional_slots where id=p_slot;
 if s.id is null or s.professional_id=uid then raise exception 'Créneau indisponible' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('professional-calendar:'||s.professional_id::text,0));
 perform pg_advisory_xact_lock(hashtextextended('professional-request:'||uid::text,0));
 if not public.can_use_private_beta() then raise exception 'Accès bêta requis' using errcode='42501';end if;
 select * into old from public.professional_appointments where owner_id=uid and request_id=p_request;
 if old.id is not null then
  if old.requested_slot_id is distinct from p_slot or old.pet_id is distinct from p_pet or old.message is distinct from nullif(btrim(p_message),'') or old.share_pet is distinct from p_share
   or (p_service_id is not null and old.service_id is distinct from p_service_id)
   or (p_service_id is null and old.service_name is distinct from btrim(p_service)) then raise exception 'Requête différente' using errcode='23505';end if;
  return old.id;
 end if;
 select * into s from public.professional_slots where id=p_slot;
 if not s.active or s.starts_at<=now() or not exists(select 1 from public.professional_profiles where user_id=s.professional_id and active and public.private_beta_member_active(user_id)) then raise exception 'Créneau indisponible' using errcode='42501';end if;
 if not exists(select 1 from public.pets where id=p_pet and owner_id=uid) then raise exception 'Animal non autorisé' using errcode='42501';end if;
 if p_request is null or p_share is null or char_length(coalesce(p_message,''))>1000 or (p_service is null and p_service_id is null) then raise exception 'Demande invalide' using errcode='22023';end if;
 if p_service_id is not null then
  select count(*),min(x::text)::jsonb into matches,item from public.professional_profiles p cross join lateral jsonb_array_elements(p.services) x where p.user_id=s.professional_id and x->>'id'=p_service_id::text;
 else
  select count(*),min(x::text)::jsonb into matches,item from public.professional_profiles p cross join lateral jsonb_array_elements(p.services) x where p.user_id=s.professional_id and x->>'name'=btrim(p_service);
 end if;
 if matches<>1 then raise exception 'Prestation indisponible' using errcode='22023';end if;
 if exists(select 1 from public.professional_appointments where slot_id=p_slot and status='confirmed') then raise exception 'Créneau déjà confirmé' using errcode='23505';end if;
 if exists(select 1 from public.professional_appointments where owner_id=uid and requested_slot_id=p_slot and status in ('pending','countered','confirmed')) then raise exception 'Une demande est déjà en cours' using errcode='23505';end if;
 if (select count(*) from public.professional_appointments where owner_id=uid and created_at>now()-interval '1 day')>=20 then raise exception 'Trop de demandes aujourd’hui' using errcode='P0001';end if;
 insert into public.professional_appointments(owner_id,professional_id,pet_id,requested_slot_id,slot_id,service_id,service_name,unit,price_cents,message,share_pet,request_id)
 values(uid,s.professional_id,p_pet,p_slot,p_slot,(item->>'id')::uuid,item->>'name',item->>'unit',(item->>'price_cents')::integer,nullif(btrim(p_message),''),p_share,p_request) returning * into old;
 return old.id;
end $$;
revoke all on function public.request_professional_appointment(uuid,uuid,text,text,boolean,uuid,uuid) from public,anon,authenticated;
grant execute on function public.request_professional_appointment(uuid,uuid,text,text,boolean,uuid,uuid) to authenticated;

commit;
