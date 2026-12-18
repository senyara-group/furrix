-- Espace de suivi des paiements : lecture seule pour les opérateurs déjà autorisés.
-- Aucun opérateur ajouté, aucune écriture, aucun identifiant Stripe, nom ou message exposé.
begin;

-- Session courante du jeton vérifié par PostgREST ; jamais fournie par le corps de la requête.
create function public.sitting_payment_operator_session() returns uuid
language sql stable set search_path='' as $$
 select case when s ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then s::uuid end
 from (select nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'session_id' s) x
$$;
revoke all on function public.sitting_payment_operator_session() from public,anon,authenticated,service_role;

-- Pour afficher ou non l'entrée de l'espace : false pour tout compte non autorisé, sans autre détail.
create function public.is_sitting_payment_operator() returns boolean
language plpgsql stable security definer set search_path='' as $$
begin
 perform public.require_sitting_payment_operator(auth.uid(),public.sitting_payment_operator_session());
 return true;
exception when insufficient_privilege then return false;
end $$;
revoke all on function public.is_sitting_payment_operator() from public,anon,authenticated,service_role;
grant execute on function public.is_sitting_payment_operator() to authenticated;

-- Liste des dossiers : mêmes motifs que la liste serveur, avec le contexte utile pour comprendre le cas.
create function public.operator_sitting_payment_reviews(p_limit integer default 50,p_after_prepared_at bigint default null,p_after_id uuid default null)
returns table(attempt_id uuid,sitting_id uuid,reason text,payment_state text,cancellation_action text,cancellation_state text,
 sitting_status text,service text,starts_at timestamptz,amount_cents bigint,prepared_at bigint,expires_at bigint,
 has_session boolean,checkout_busy boolean,cancellation_busy boolean,resolution_busy boolean,last_event_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 perform public.require_sitting_payment_operator(auth.uid(),public.sitting_payment_operator_session());
 return query
 select l.attempt_id,l.sitting_id,l.reason,l.payment_state,l.cancellation_action,l.cancellation_state,
  r.status,r.service,r.starts_at,a.amount_cents,l.prepared_at,l.expires_at,l.has_session,l.checkout_busy,l.cancellation_busy,
  exists(select 1 from public.sitting_payment_resolutions o where o.attempt_id=l.attempt_id and o.state='pending' and o.lease_until>clock_timestamp()),
  (select max(e.received_at) from public.sitting_payment_events e where e.attempt_id=l.attempt_id)
 from public.list_sitting_payment_reviews(p_limit,p_after_prepared_at,p_after_id) l
 join public.sitting_payment_attempts a on a.id=l.attempt_id
 join public.sitting_requests r on r.id=l.sitting_id
 order by l.prepared_at,l.attempt_id;
end $$;
revoke all on function public.operator_sitting_payment_reviews(integer,bigint,uuid) from public,anon,authenticated,service_role;
grant execute on function public.operator_sitting_payment_reviews(integer,bigint,uuid) to authenticated;

-- Dossier détaillé : chronologie technique d'une tentative, sans preuve financière ni décision.
create function public.operator_sitting_payment_dossier(p_attempt uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare a public.sitting_payment_attempts;r public.sitting_requests;c public.sitting_checkout_cancellations;why text;
begin
 perform public.require_sitting_payment_operator(auth.uid(),public.sitting_payment_operator_session());
 select * into a from public.sitting_payment_attempts where id=p_attempt;
 if not found then raise exception 'Dossier absent' using errcode='22023';end if;
 select * into r from public.sitting_requests where id=a.sitting_id;
 select * into c from public.sitting_checkout_cancellations where attempt_id=a.id;
 -- Motif courant recalculé par la liste serveur (curseur placé juste avant la tentative).
 select l.reason into why from public.list_sitting_payment_reviews(100,a.prepared_at-1,'ffffffff-ffff-ffff-ffff-ffffffffffff') l where l.attempt_id=a.id;
 return jsonb_build_object(
  'attempt_id',a.id,'sitting_id',a.sitting_id,'reason',why,'payment_state',a.payment_state,
  'amount_cents',a.amount_cents,'application_fee_cents',a.application_fee_cents,'commission_basis_points',a.commission_basis_points,
  'units',a.units,'unit_price_cents',a.unit_price_cents,'prepared_at',a.prepared_at,'expires_at',a.expires_at,'paid_at',a.paid_at,
  'has_session',a.stripe_session_id is not null,'has_payment_intent',a.payment_intent_id is not null,
  'checkout_busy',coalesce(a.lease_until>clock_timestamp(),false),
  'sitting',jsonb_build_object('status',r.status,'service',r.service,'starts_at',r.starts_at,'ends_at',r.ends_at,'paid_at',r.paid_at),
  'cancellation',case when c.attempt_id is null then null else jsonb_build_object('action',c.action,'result',c.result,
   'by',case when c.actor_id=a.owner_id then 'owner' when c.actor_id=a.sitter_id then 'sitter' else 'other' end,
   'created_at',c.created_at,'busy',coalesce(c.lease_until>clock_timestamp(),false)) end,
  'events',coalesce((select jsonb_agg(jsonb_build_object('type',e.event_type,'result',e.result,'received_at',e.received_at) order by e.received_at,e.event_id)
   from public.sitting_payment_events e where e.attempt_id=a.id),'[]'::jsonb),
  'resolutions',coalesce((select jsonb_agg(jsonb_build_object('state',o.state,'outcome',o.outcome,'created_at',o.created_at,'finished_at',o.finished_at,
   'busy',o.state='pending' and coalesce(o.lease_until>clock_timestamp(),false)) order by o.created_at,o.id)
   from public.sitting_payment_resolutions o where o.attempt_id=a.id),'[]'::jsonb),
  'closure',(select jsonb_build_object('reason',x.reason,'action',x.action,'reviewed_at',x.reviewed_at)
   from public.sitting_checkout_refusal_closures x where x.attempt_id=a.id)
 );
end $$;
revoke all on function public.operator_sitting_payment_dossier(uuid) from public,anon,authenticated,service_role;
grant execute on function public.operator_sitting_payment_dossier(uuid) to authenticated;

comment on function public.operator_sitting_payment_dossier(uuid) is
 'Lecture opérateur seulement. Observation des registres, jamais une preuve d''encaissement ni une autorisation de clôture.';
commit;
