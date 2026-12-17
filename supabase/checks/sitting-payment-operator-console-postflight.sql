-- Contrôle APRÈS installation de sitting_payment_operator_console (espace de suivi des paiements).
-- Lecture seule : aucune réparation. Toute divergence lève une exception. Aucun identifiant ni contenu personnel affiché.
-- Résultat attendu : une ligne etat = 'installee'.
begin read only;
do $$
declare
 -- md5(replace(prosrc,E'\r\n',E'\n')) attendus, calculés sur le fichier de migration.
 expected constant jsonb := '{
  "public.sitting_payment_operator_session()":"0d2dba991b7525443f7af8acec19cc18",
  "public.is_sitting_payment_operator()":"03f8b5ae7c35887b701330f7477a33af",
  "public.operator_sitting_payment_reviews(integer,bigint,uuid)":"7888bd58331fef613166024b8d7f78ba",
  "public.operator_sitting_payment_dossier(uuid)":"4dc40f8d2f8483675d68ed797fd09521"}';
 k text; v text; actual text; r text; history integer;
begin
 for k,v in select * from jsonb_each_text(expected) loop
  if to_regprocedure(k) is null then raise exception 'Fonction absente : %',k;end if;
  select md5(replace(prosrc,E'\r\n',E'\n')) into actual from pg_proc where oid=to_regprocedure(k);
  if actual is distinct from v then raise exception 'Définition inattendue de % (empreinte %, attendue %)',k,actual,v;end if;
  if not exists(select 1 from pg_proc where oid=to_regprocedure(k) and coalesce(proconfig @> array['search_path=""'],false)) then
   raise exception 'search_path non figé sur %',k;end if;
  -- Jamais exécutable par PUBLIC ni anon ; service_role n'en a pas besoin.
  if has_function_privilege('anon',k,'EXECUTE') or has_function_privilege('service_role',k,'EXECUTE')
   or exists(select 1 from pg_proc p,aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where p.oid=to_regprocedure(k) and a.grantee=0) then
   raise exception 'Exécution trop large sur %',k;end if;
 end loop;
 -- La lecture de la session reste interne ; les trois lectures opérateur sont ouvertes à authenticated et revérifient le rôle.
 if has_function_privilege('authenticated','public.sitting_payment_operator_session()','EXECUTE') then
  raise exception 'La session opérateur ne doit pas être exécutable par authenticated';end if;
 foreach r in array array['public.is_sitting_payment_operator()','public.operator_sitting_payment_reviews(integer,bigint,uuid)','public.operator_sitting_payment_dossier(uuid)'] loop
  if not has_function_privilege('authenticated',r,'EXECUTE') then raise exception 'Exécution absente pour authenticated : %',r;end if;
  if not exists(select 1 from pg_proc where oid=to_regprocedure(r) and prosecdef) then raise exception 'SECURITY DEFINER attendu : %',r;end if;
  if (select prosrc from pg_proc where oid=to_regprocedure(r)) not like '%require_sitting_payment_operator(auth.uid(),public.sitting_payment_operator_session())%' then
   raise exception 'Contrôle opérateur absent dans %',r;end if;
 end loop;
 -- Aucune table ajoutée ni droit élargi sur les registres financiers.
 foreach r in array array['public.sitting_payment_attempts','public.sitting_checkout_cancellations','public.sitting_checkout_refusal_closures',
  'public.sitting_payment_events','public.sitting_payment_resolutions','public.sitting_payment_operators'] loop
  if has_table_privilege('anon',r,'SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('authenticated',r,'SELECT,INSERT,UPDATE,DELETE') then
   raise exception 'Accès applicatif excessif sur %',r;end if;
 end loop;
 if to_regclass('supabase_migrations.schema_migrations') is not null then
  execute $q$select count(*) from supabase_migrations.schema_migrations where name='sitting_payment_operator_console'$q$ into history;
  if history<>1 then raise exception 'Historique : % enregistrement(s) de sitting_payment_operator_console',history;end if;
 end if;
end $$;
select 'installee' as etat,
 (select count(*) from public.sitting_payment_operators where active) as operateurs_actifs,
 (select count(*) from public.list_sitting_payment_reviews(100,null,null)) as dossiers_a_verifier;
rollback;
