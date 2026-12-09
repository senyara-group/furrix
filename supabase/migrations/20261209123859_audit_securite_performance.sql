-- Audit du 9 décembre 2026 : points remontés par les conseillers Supabase (sécurité et performance).
-- Aucun changement de comportement : mêmes droits, mêmes règles, seulement plus sûr et plus rapide.
begin;

-- 1. Sécurité ─────────────────────────────────────────────────────────────────────────────
-- handle_new_user est une fonction de déclencheur (création du profil à l'inscription).
-- Elle n'a pas à être appelée par l'API (/rest/v1/rpc/handle_new_user) : le déclencheur
-- on_auth_user_created continue de l'exécuter, le droit EXECUTE n'est pas vérifié pour un déclencheur.
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- touch_updated_at : search_path fixe (seul now(), du catalogue, est utilisé).
alter function public.touch_updated_at() set search_path = '';

-- 2. Performance des règles d'accès ───────────────────────────────────────────────────────
-- (select auth.uid()) est évalué une fois par requête au lieu d'une fois par ligne.
-- ALTER POLICY ne change que les expressions : rôles, commandes et noms restent identiques.
alter policy "modifier son profil" on public.profiles using ((select auth.uid()) = id);
alter policy "gérer ses pets" on public.pets with check ((select auth.uid()) = owner_id);
alter policy "maj ses pets" on public.pets using ((select auth.uid()) = owner_id);
alter policy "suppr ses pets" on public.pets using ((select auth.uid()) = owner_id);
alter policy "ses rdv" on public.appointments using ((select auth.uid()) = user_id);
alter policy "poster" on public.posts with check ((select auth.uid()) = author_id);
alter policy "modo supprime" on public.posts using (
  (select auth.uid()) = author_id
  or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = any (array['moderator', 'admin']))
);
alter policy "s'inscrire" on public.event_participants with check ((select auth.uid()) = user_id);
alter policy "lire ses points" on public.rewards_ledger using ((select auth.uid()) = user_id);
alter policy "lire son historique" on public.rewards_transactions using ((select auth.uid()) = user_id);
alter policy "lire son abo" on public.subscriptions using ((select auth.uid()) = user_id);
alter policy "signaler" on public.reports with check ((select auth.uid()) = reporter_id);
alter policy "modo lit" on public.reports using (
  exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = any (array['moderator', 'admin']))
);
alter policy "gérer ses tokens" on public.push_tokens using ((select auth.uid()) = user_id);

-- 3. Index des clés étrangères ────────────────────────────────────────────────────────────
-- Accélèrent les jointures et surtout les suppressions en cascade (suppression de compte).
create index if not exists idx_android_push_jobs_device on public.android_push_jobs (device_id);
create index if not exists idx_appointments_pet on public.appointments (pet_id);
create index if not exists idx_appointments_user on public.appointments (user_id);
create index if not exists idx_appointments_vet on public.appointments (vet_id);
create index if not exists idx_event_participants_user on public.event_participants (user_id);
create index if not exists idx_local_notifications_alert on public.local_notifications (alert_id);
create index if not exists idx_lost_alert_reports_alert on public.lost_alert_reports (alert_id);
create index if not exists idx_lost_pets_reporter on public.lost_pets (reporter_id);
create index if not exists idx_lost_sightings_observer on public.lost_sightings (observer_id);
create index if not exists idx_matches_ended_by on public.matches (ended_by);
create index if not exists idx_posts_author on public.posts (author_id);
create index if not exists idx_reports_reporter on public.reports (reporter_id);

commit;
