-- Contrôle APRÈS installation de 20261218142649_account_deletion_closed_payments (fichier initial 20261202164042).
-- Lecture seule. Définitions comparées par empreinte canonique du corps (md5 de prosrc, fins de ligne normalisées),
-- signatures, configuration, droits, déclencheurs, puis cohérence des dossiers sans afficher d'identifiant ni de texte.
-- Les comptages ne sont jamais des conditions : une base avec paiements, clôtures ou suppressions passe si elle est cohérente.
begin read only;
do $$
declare
 -- Signature exacte, type de retour, langage, volatilité et empreinte attendus.
 expected constant jsonb := '{
  "public.account_deletion_blockers()":["TABLE(section text, total integer)","plpgsql","s","d5cd0ad85410523dd76a866cc17a0ee2"],
  "public.account_deletion_files(uuid,uuid)":["TABLE(bucket text, path text)","plpgsql","v","0a3c03421aefa578de8d4f35754b941d"],
  "public.guard_checkout_account_deletion()":["trigger","plpgsql","v","d329fff5952bb8af164983ac33e749d0"],
  "public.guard_sitting_checkout_request()":["trigger","plpgsql","v","b7f129424d2e754d8adae1d3e806acc3"],
  "public.sitting_attempt_closed_unpaid(uuid)":["boolean","sql","s","042462826d5660fe8af7d252ac70da80"],
  "public.account_open_payment_attempts(uuid)":["integer","sql","s","5d550b58e51211810e10ffde691c8bc5"],
  "public.require_account_deletion_financially_clear(uuid)":["void","plpgsql","v","7260b22ab57a19e7b342eeb09577e113"],
  "public.guard_account_deletion_cleaning()":["trigger","plpgsql","v","6dec44ce7ade720c70657daa2591d05f"],
  "public.account_deletion_blockers_for(uuid)":["TABLE(section text, total integer)","sql","s","86660a9abd31a06a11d631e4b93115bc"],
  "public.account_deletion_pending(uuid)":["boolean","sql","s","22fe9d83d947179ae9f133980a7f553d"],
  "public.request_account_deletion(uuid)":["void","plpgsql","v","3b3774923e04b21cd58a532f78f015b9"],
  "public.claim_account_deletion()":["TABLE(user_id uuid, claim uuid)","plpgsql","v","67aabce533548a201c8f00614bb11c4a"],
  "public.clean_account_data(uuid,uuid)":["void","plpgsql","v","e4126eb334de614e48275f263102d2a8"],
  "public.finish_account_deletion(uuid,uuid,boolean)":["void","plpgsql","v","92a384a9d2407342f6def2486a56a5c6"],
  "public.guard_stripe_account_deletion()":["trigger","plpgsql","v","b03de0e02af8b4c8d8e392e754d59471"]}';
 -- Fonctions internes : aucune exécution applicative, même service_role.
 helpers constant text[] := array['public.sitting_attempt_closed_unpaid(uuid)','public.account_open_payment_attempts(uuid)',
  'public.require_account_deletion_financially_clear(uuid)','public.guard_account_deletion_cleaning()'];
 k text; v jsonb; p record; t text; r text; n integer; u uuid; shown integer; real_total integer;
begin
 for k in select x from jsonb_object_keys(expected) x loop
  if to_regprocedure(k) is null then raise exception 'Fonction absente ou signature différente : %',k;end if;
 end loop;
 for k,v in select * from jsonb_each(expected) loop
  select pg_get_function_result(x.oid) res,l.lanname,x.provolatile::text vol,x.prosecdef,x.proconfig,md5(replace(x.prosrc,E'\r\n',E'\n')) body
   into p from pg_proc x join pg_language l on l.oid=x.prolang where x.oid=to_regprocedure(k);
  if p.res is distinct from v->>0 or p.lanname is distinct from v->>1 or p.vol is distinct from v->>2 then
   raise exception 'Signature, langage ou volatilité inattendus : %',k;end if;
  if p.body is distinct from v->>3 then raise exception 'Définition inattendue de % (empreinte %)',k,p.body;end if;
  if not p.prosecdef or p.proconfig is distinct from array['search_path=""'] then raise exception 'Configuration inattendue de %',k;end if;
  if has_function_privilege('anon',k,'EXECUTE')
   or exists(select 1 from pg_proc x,aclexplode(coalesce(x.proacl,acldefault('f',x.proowner))) a where x.oid=to_regprocedure(k) and a.grantee=0) then
   raise exception 'Exécution anonyme ou PUBLIC ouverte sur %',k;end if;
 end loop;
 foreach k in array helpers loop
  foreach r in array array['anon','authenticated','service_role'] loop
   if has_function_privilege(r,k,'EXECUTE') then raise exception 'Fonction interne % exécutable par %',k,r;end if;
  end loop;
 end loop;
 for k in select x from jsonb_object_keys(expected) x where x<>'public.account_deletion_blockers()' loop
  if has_function_privilege('authenticated',k,'EXECUTE') then raise exception 'Fonction % exécutable par un client',k;end if;
 end loop;
 if not has_function_privilege('authenticated','public.account_deletion_blockers()','EXECUTE') then
  raise exception 'Diagnostic de suppression inaccessible au titulaire';end if;
 foreach k in array array['public.account_deletion_files(uuid,uuid)','public.request_account_deletion(uuid)','public.claim_account_deletion()',
  'public.clean_account_data(uuid,uuid)','public.finish_account_deletion(uuid,uuid,boolean)'] loop
  if not has_function_privilege('service_role',k,'EXECUTE') then raise exception 'Accès serveur retiré : %',k;end if;
 end loop;
 foreach t in array array['public.sitting_payment_attempts','public.sitting_checkout_cancellations','public.sitting_checkout_refusal_closures',
  'public.sitting_payment_events','public.sitting_payment_resolutions','public.sitting_payment_operators'] loop
  if has_table_privilege('anon',t,'SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('authenticated',t,'SELECT,INSERT,UPDATE,DELETE')
   or has_table_privilege('service_role',t,'INSERT,UPDATE,DELETE') or not has_table_privilege('service_role',t,'SELECT') then
   raise exception 'Accès inattendu sur %',t;end if;
 end loop;
 if has_table_privilege('anon','public.account_deletions','INSERT,UPDATE,DELETE')
  or has_table_privilege('authenticated','public.account_deletions','INSERT,UPDATE,DELETE') then
  raise exception 'Écriture applicative sur account_deletions';end if;

 -- Déclencheurs : nouveau contrôle du nettoyage (BEFORE UPDATE OF cleaned_at, ligne) et blocages conservés, tous actifs.
 if (select count(*) from pg_trigger where not tgisinternal and tgenabled='O' and tgqual is null and (
   (tgrelid='public.account_deletions'::regclass and tgname='account_deletion_financial_cleaning'
    and tgfoid='public.guard_account_deletion_cleaning()'::regprocedure and tgtype=19
    and tgattr::text=(select attnum::text from pg_attribute where attrelid='public.account_deletions'::regclass and attname='cleaned_at'))
   or (tgrelid='public.account_deletions'::regclass and tgname='checkout_account_deletion' and tgfoid='public.guard_checkout_account_deletion()'::regprocedure and tgtype=7)
   or (tgrelid='public.account_deletions'::regclass and tgname='stripe_account_deletion' and tgfoid='public.guard_stripe_account_deletion()'::regprocedure and tgtype=7)
   or (tgrelid='public.sitting_requests'::regclass and tgname='sitting_checkout_request' and tgfoid='public.guard_sitting_checkout_request()'::regprocedure and tgtype=27)))<>4
  or exists(select 1 from pg_trigger where not tgisinternal and tgrelid='public.account_deletions'::regclass
   and tgname='account_deletion_financial_cleaning' and tgfoid<>'public.guard_account_deletion_cleaning()'::regprocedure) then
  raise exception 'Déclencheur de suppression ou de garde absent, désactivé ou modifié';end if;

 -- Historique : la migration doit être enregistrée (version attribuée libre, nom attendu).
 if to_regclass('supabase_migrations.schema_migrations') is not null then
  execute $q$select count(*) from supabase_migrations.schema_migrations where version='20261202164042' or name='account_deletion_closed_payments'$q$ into n;
  if n<>1 then raise exception 'Historique : % enregistrement(s) de la migration au lieu de 1',n;end if;
 end if;

 -- Cohérence des dossiers.
 if exists(select 1 from public.sitting_checkout_refusal_closures x where not public.sitting_attempt_closed_unpaid(x.attempt_id)) then
  raise exception 'Clôture attestée qui ne satisfait plus la preuve de clôture impayée';end if;
 if exists(select 1 from public.sitting_payment_attempts a where public.sitting_attempt_closed_unpaid(a.id)
  and not exists(select 1 from public.sitting_checkout_refusal_closures x where x.attempt_id=a.id)) then
  raise exception 'Tentative reconnue close sans audit';end if;
 if exists(select 1 from public.sitting_payment_attempts a join public.sitting_requests q on q.id=a.sitting_id
  where a.payment_state='paid' and (q.status<>'confirmed' or q.paid_at is distinct from a.paid_at)) then
  raise exception 'Paiement encaissé incohérent';end if;
 -- Une suppression acceptée et non terminée ne doit porter aucun blocage financier (sinon le worker resterait bloqué).
 if exists(select 1 from public.account_deletions d where d.completed_at is null
  and (public.account_open_payment_attempts(d.user_id)>0 or exists(select 1 from public.sitter_stripe_accounts s where s.user_id=d.user_id))) then
  raise exception 'Suppression acceptée malgré un blocage financier';end if;
 -- Diagnostic du titulaire : même décompte « paiement » que le contrôle réel, pour chaque participant concerné.
 shown:=0;
 for u in select x from (select owner_id x from public.sitting_payment_attempts union select sitter_id from public.sitting_payment_attempts
   union select user_id from public.sitter_stripe_accounts) y order by x limit 1000 loop
  perform set_config('request.jwt.claim.sub',u::text,true);
  select coalesce(sum(b.total),0) into n from public.account_deletion_blockers() b where b.section='paiement';
  real_total:=public.account_open_payment_attempts(u)+(select count(*) from public.sitter_stripe_accounts s where s.user_id=u);
  if n<>real_total then raise exception 'Diagnostic « paiement » différent du contrôle réel pour un participant';end if;
  shown:=shown+1;
 end loop;
 perform set_config('request.jwt.claim.sub','',true);
 perform set_config('furrix.postflight_diagnostics',shown::text,true);
end $$;
select (select count(*) from public.sitting_payment_attempts) as tentatives,
 (select count(*) from public.sitting_payment_attempts where payment_state='paid') as tentatives_payees,
 (select count(*) from public.sitting_payment_attempts a where public.sitting_attempt_closed_unpaid(a.id)) as tentatives_closes_prouvees,
 (select count(*) from public.sitting_payment_attempts a where not public.sitting_attempt_closed_unpaid(a.id)) as tentatives_bloquantes,
 (select count(*) from public.sitting_checkout_refusal_closures) as clotures_attestees,
 (select count(*) from public.account_deletions where completed_at is null) as suppressions_en_attente,
 current_setting('furrix.postflight_diagnostics')::integer as diagnostics_compares;
rollback;
