-- Contrôle AVANT installation de 20261218142649_account_deletion_closed_payments (fichier initial 20261202164042).
-- Lecture seule : aucune réparation. Toute divergence lève une exception et arrête la procédure.
-- Résultat : etat = 'a_installer' (base attendue, migration absente) ou 'deja_installee' (définitions installées reconnues :
-- exécuter alors le contrôle après installation, ne pas réappliquer). Aucun identifiant ni contenu personnel n'est affiché.
begin read only;
do $$
declare
 -- md5(replace(prosrc,E'\r\n',E'\n')) attendus : fonctions modifiées par la migration, avant / après.
 before_changed constant jsonb := '{
  "public.account_deletion_blockers()":"f7e7dbe2f91ddb625d4b4427e0d7a6e4",
  "public.account_deletion_files(uuid,uuid)":"6f712037d5621f4318908f8904a301fd",
  "public.guard_checkout_account_deletion()":"eb218eb4effdec2f4dd0075061ec4bd2",
  "public.guard_sitting_checkout_request()":"ae655781ef5fff5e5a0c3c92b2e9da05"}';
 after_changed constant jsonb := '{
  "public.account_deletion_blockers()":"d5cd0ad85410523dd76a866cc17a0ee2",
  "public.account_deletion_files(uuid,uuid)":"0a3c03421aefa578de8d4f35754b941d",
  "public.guard_checkout_account_deletion()":"d329fff5952bb8af164983ac33e749d0",
  "public.guard_sitting_checkout_request()":"b7f129424d2e754d8adae1d3e806acc3",
  "public.sitting_attempt_closed_unpaid(uuid)":"042462826d5660fe8af7d252ac70da80",
  "public.account_open_payment_attempts(uuid)":"5d550b58e51211810e10ffde691c8bc5",
  "public.require_account_deletion_financially_clear(uuid)":"7260b22ab57a19e7b342eeb09577e113",
  "public.guard_account_deletion_cleaning()":"6dec44ce7ade720c70657daa2591d05f"}';
 -- Fonctions dont la migration dépend sans les modifier : elles doivent être exactement celles revues.
 unchanged constant jsonb := '{
  "public.account_deletion_blockers_for(uuid)":"86660a9abd31a06a11d631e4b93115bc",
  "public.account_deletion_pending(uuid)":"22fe9d83d947179ae9f133980a7f553d",
  "public.request_account_deletion(uuid)":"3b3774923e04b21cd58a532f78f015b9",
  "public.claim_account_deletion()":"67aabce533548a201c8f00614bb11c4a",
  "public.clean_account_data(uuid,uuid)":"e4126eb334de614e48275f263102d2a8",
  "public.finish_account_deletion(uuid,uuid,boolean)":"92a384a9d2407342f6def2486a56a5c6",
  "public.guard_stripe_account_deletion()":"b03de0e02af8b4c8d8e392e754d59471",
  "public.close_rejected_sitting_checkout(uuid,uuid,uuid,jsonb)":"e1188c0aef6e32f88dbc496e3b4910d4"}';
 new_functions constant text[] := array['public.sitting_attempt_closed_unpaid(uuid)','public.account_open_payment_attempts(uuid)',
  'public.require_account_deletion_financially_clear(uuid)','public.guard_account_deletion_cleaning()'];
 k text; v text; actual text; present integer; trigger_present boolean; install_state text; expected jsonb;
 owner_role oid; t text; history boolean; busy integer;
begin
 foreach t in array array['public.profiles','public.account_deletions','public.sitting_requests','public.sitting_payment_attempts',
  'public.sitting_checkout_cancellations','public.sitting_checkout_refusal_closures','public.sitting_payment_events',
  'public.sitting_payment_resolutions','public.sitting_payment_operators','public.sitter_stripe_accounts','storage.objects','auth.users'] loop
  if to_regclass(t) is null then raise exception 'Prérequis absent : table %',t;end if;
 end loop;
 if not exists(select 1 from pg_constraint where conrelid='public.sitting_checkout_cancellations'::regclass
  and conname='sitting_checkout_cancellations_result_check' and pg_get_constraintdef(oid) like '%creation_rejected%') then
  raise exception 'Prérequis absent : clôture 20261202142831 non installée (contrainte creation_rejected)';end if;
 for k,v in select * from jsonb_each_text(unchanged) loop
  if to_regprocedure(k) is null then raise exception 'Prérequis absent : fonction %',k;end if;
  select md5(replace(prosrc,E'\r\n',E'\n')) into actual from pg_proc where oid=to_regprocedure(k);
  if actual is distinct from v then raise exception 'Définition inattendue de % (empreinte %, attendue %)',k,actual,v;end if;
 end loop;

 select count(*) into present from unnest(new_functions) f where to_regprocedure(f) is not null;
 trigger_present:=exists(select 1 from pg_trigger where tgrelid='public.account_deletions'::regclass and tgname='account_deletion_financial_cleaning' and not tgisinternal);
 if present=0 and not trigger_present then install_state:='a_installer';expected:=before_changed;
 elsif present=cardinality(new_functions) and trigger_present then install_state:='deja_installee';expected:=after_changed;
 else raise exception 'Installation partielle : % fonction(s) nouvelle(s) sur %, déclencheur %',present,cardinality(new_functions),
  case when trigger_present then 'présent' else 'absent' end;end if;
 for k,v in select * from jsonb_each_text(expected) loop
  if to_regprocedure(k) is null then raise exception 'Fonction absente : %',k;end if;
  select md5(replace(prosrc,E'\r\n',E'\n')) into actual from pg_proc where oid=to_regprocedure(k);
  if actual is distinct from v then raise exception 'Définition inattendue de % pour l''état % (empreinte %, attendue %)',k,install_state,actual,v;end if;
 end loop;

 -- Historique des migrations (absent des bases locales jetables).
 if to_regclass('supabase_migrations.schema_migrations') is not null then
  execute $q$select exists(select 1 from supabase_migrations.schema_migrations where version='20261202142831')$q$ into history;
  if not history then raise exception 'Historique : version 20261202142831 absente';end if;
  execute $q$select exists(select 1 from supabase_migrations.schema_migrations where version='20261202164042' or name='account_deletion_closed_payments')$q$ into history;
  if install_state='a_installer' and history then raise exception 'Historique : migration enregistrée alors que ses définitions sont absentes';end if;
  if install_state='deja_installee' and not history then raise exception 'Historique : définitions installées sans migration enregistrée';end if;
 end if;

 -- Propriétaire unique des objets remplacés ; le rôle exécutant doit pouvoir les remplacer et créer le déclencheur.
 select relowner into owner_role from pg_class where oid='public.account_deletions'::regclass;
 if exists(select 1 from pg_proc where oid in(select to_regprocedure(x) from jsonb_object_keys(before_changed||unchanged) x) and proowner<>owner_role)
  or (select relowner from pg_class where oid='public.sitting_requests'::regclass)<>owner_role then
  raise exception 'Propriétaires différents entre fonctions et tables de suppression';end if;
 if not pg_has_role(current_user,owner_role,'MEMBER') then
  raise exception 'Le rôle % ne peut pas remplacer les objets de %',current_user,pg_get_userbyid(owner_role);end if;

 -- Droits des fonctions existantes (identiques avant et après) ; jamais d'exécution par PUBLIC.
 if has_function_privilege('anon','public.account_deletion_blockers()','EXECUTE')
  or not has_function_privilege('authenticated','public.account_deletion_blockers()','EXECUTE')
  or has_function_privilege('anon','public.account_deletion_files(uuid,uuid)','EXECUTE')
  or has_function_privilege('authenticated','public.account_deletion_files(uuid,uuid)','EXECUTE')
  or not has_function_privilege('service_role','public.account_deletion_files(uuid,uuid)','EXECUTE') then
  raise exception 'Droits inattendus sur le diagnostic ou les fichiers de suppression';end if;
 for k in select x from jsonb_object_keys(before_changed||unchanged) x loop
  if has_function_privilege('anon',k,'EXECUTE')
   or (k<>'public.account_deletion_blockers()' and has_function_privilege('authenticated',k,'EXECUTE'))
   or exists(select 1 from pg_proc p,aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where p.oid=to_regprocedure(k) and a.grantee=0) then
   raise exception 'Exécution applicative ou PUBLIC ouverte sur %',k;end if;
 end loop;
 foreach t in array array['public.sitting_payment_attempts','public.sitting_checkout_cancellations','public.sitting_checkout_refusal_closures',
  'public.sitting_payment_events','public.sitting_payment_resolutions','public.sitting_payment_operators'] loop
  if has_table_privilege('anon',t,'SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('authenticated',t,'SELECT,INSERT,UPDATE,DELETE')
   or has_table_privilege('service_role',t,'INSERT,UPDATE,DELETE') then raise exception 'Accès applicatif excessif sur %',t;end if;
 end loop;
 if has_table_privilege('anon','public.account_deletions','INSERT,UPDATE,DELETE')
  or has_table_privilege('authenticated','public.account_deletions','INSERT,UPDATE,DELETE') then
  raise exception 'Écriture applicative sur account_deletions';end if;

 -- Déclencheurs conservés : présents, actifs, même table, même fonction, même événement (BEFORE, ligne).
 if (select count(*) from pg_trigger where not tgisinternal and tgenabled='O' and tgqual is null and (
   (tgrelid='public.account_deletions'::regclass and tgname='checkout_account_deletion' and tgfoid='public.guard_checkout_account_deletion()'::regprocedure and tgtype=7)
   or (tgrelid='public.account_deletions'::regclass and tgname='stripe_account_deletion' and tgfoid='public.guard_stripe_account_deletion()'::regprocedure and tgtype=7)
   or (tgrelid='public.sitting_requests'::regclass and tgname='sitting_checkout_request' and tgfoid='public.guard_sitting_checkout_request()'::regprocedure and tgtype=27)))<>3 then
  raise exception 'Déclencheur de suppression ou de garde absent, désactivé ou modifié';end if;

 -- Activité en cours : attendre la fin des baux plutôt que remplacer une garde pendant un traitement.
 select (select count(*) from public.account_deletions where completed_at is null and lease_until>now())
  +(select count(*) from public.sitting_payment_attempts where lease_until>clock_timestamp())
  +(select count(*) from public.sitting_checkout_cancellations where lease_until>clock_timestamp())
  +(select count(*) from public.sitting_payment_resolutions where state='pending' and lease_until>clock_timestamp())
  +(select count(*) from public.sitter_stripe_accounts where lease_until>clock_timestamp()) into busy;
 if busy>0 then raise exception 'Traitement en cours (% bail/baux actif(s)) : attendre puis relancer le contrôle',busy;end if;
 perform set_config('furrix.preflight_state',install_state,true);
end $$;
select current_setting('furrix.preflight_state') as etat,
 (select count(*) from public.sitting_payment_attempts) as tentatives,
 (select count(*) from public.sitting_payment_attempts where payment_state='paid') as tentatives_payees,
 (select count(*) from public.sitting_checkout_refusal_closures) as clotures_attestees,
 (select count(*) from public.sitting_payment_events) as evenements_stripe,
 (select count(*) from public.sitting_payment_resolutions where state='pending') as resolutions_en_attente,
 (select count(*) from public.account_deletions where completed_at is null) as suppressions_en_attente,
 (select count(*) from public.account_deletions where completed_at is not null) as suppressions_terminees,
 (select count(*) from public.sitter_stripe_accounts) as comptes_stripe_gardiens;
rollback;
