-- Gel métier calculé en lecture seule. Aucun gel financier Stripe ni versement.
-- Aucun client ne peut autoriser un transfert ; le contrôle PSP n'est pas démontré.
begin;
create function public.sitting_payout_business_review(p_attempt uuid)
returns jsonb language plpgsql stable set search_path='' as $$
declare a public.sitting_payment_attempts; r public.sitting_requests;
 reasons text[]:=array[]::text[]; deadline timestamptz;
begin
 select * into a from public.sitting_payment_attempts where id=p_attempt;
 if not found then raise exception 'missing_attempt' using errcode='22023';end if;
 select * into r from public.sitting_requests where id=a.sitting_id;
 deadline:=r.ends_at+interval '48 hours';
 if a.payment_state<>'paid' or a.paid_at is null or a.payment_intent_id is null or a.stripe_session_id is null then
  reasons:=array_append(reasons,'payment_unconfirmed');
 end if;
 if r.id is null or r.status<>'confirmed' or r.paid_at is distinct from a.paid_at
  or r.owner_id<>a.owner_id or r.sitter_id<>a.sitter_id or r.starts_at<>a.starts_at
  or r.units<>a.units or r.unit_price_cents<>a.unit_price_cents then
  reasons:=array_append(reasons,'booking_inconsistent');
 end if;
 if deadline is null or statement_timestamp()<deadline then
  reasons:=array_append(reasons,'service_or_window_in_progress');
 end if;
 -- Toute catégorie de signalement peut affecter le versement, pas seulement paiement.
 -- Une clôture administrative ne constitue pas un rapprochement financier.
 if exists(select 1 from public.sitting_reports s where s.sitting_id=a.sitting_id and s.status in('open','reviewing')) then
  reasons:=array_append(reasons,'open_report');
 elsif exists(select 1 from public.sitting_reports s where s.sitting_id=a.sitting_id) then
  reasons:=array_append(reasons,'report_history');
 end if;
 if exists(select 1 from public.sitting_paid_cancellation_reviews c where c.attempt_id=a.id and c.state<>'rejected') then
  reasons:=array_append(reasons,'paid_cancellation_review');
 end if;
 -- Les observations sont historiques, non un solde ni l'état courant d'un objet.
 if exists(select 1 from public.sitting_post_payment_observations o where o.attempt_id=a.id and o.kind='refund') then
  reasons:=array_append(reasons,'refund_observed');
 end if;
 if exists(select 1 from public.sitting_post_payment_observations o where o.attempt_id=a.id and o.kind='dispute') then
  reasons:=array_append(reasons,'dispute_observed');
 end if;
 if public.account_deletion_pending(a.owner_id) or public.account_deletion_pending(a.sitter_id) then
  reasons:=array_append(reasons,'account_review');
 end if;
 return jsonb_build_object('attempt_id',a.id,'review_not_before',deadline,'reasons',to_jsonb(reasons),
  'business_state',case when cardinality(reasons)>0 then 'held' else 'window_elapsed_review' end,
  -- La garde terminée par le calendrier n'est pas une preuve de bonne exécution.
  -- L'absence de signalement local n'est pas preuve d'absence de litige Stripe.
  'provider_control','unverified','release_permitted',false);
end;
$$;
revoke all on function public.sitting_payout_business_review(uuid) from public,anon,authenticated,service_role;

create function public.operator_sitting_payout_hold(p_attempt uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform public.require_sitting_payment_operator(auth.uid(),public.sitting_payment_operator_session());
 return public.sitting_payout_business_review(p_attempt);
end;
$$;
create function public.operator_sitting_payout_hold_queue(p_limit integer default 50,p_after_id uuid default null)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform public.require_sitting_payment_operator(auth.uid(),public.sitting_payment_operator_session());
 if p_limit is null or p_limit<1 or p_limit>100 then
  raise exception 'invalid_pagination' using errcode='22023';end if;
 return query select public.sitting_payout_business_review(a.id) from public.sitting_payment_attempts a
 where (a.payment_state='paid' or a.paid_at is not null) and (p_after_id is null or a.id>p_after_id)
 order by a.id limit p_limit+1;
end;
$$;
revoke all on function public.operator_sitting_payout_hold(uuid),public.operator_sitting_payout_hold_queue(integer,uuid) from public,anon,authenticated,service_role;
grant execute on function public.operator_sitting_payout_hold(uuid),public.operator_sitting_payout_hold_queue(integer,uuid) to authenticated;
commit;
