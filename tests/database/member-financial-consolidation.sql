\set ON_ERROR_STOP on
-- D5/D6 smoke and exact calendar checks. Disposable PostgreSQL only, not JWT evidence.
begin;
create or replace function pg_temp.ok(v boolean,label text)returns void language plpgsql as $$begin if v is distinct from true then raise exception 'FAIL: %',label;end if;raise notice 'ok - %',label;end$$;
select pg_temp.ok(private.financial_day('2026-04-01',31)='2026-04-30','31 clamps to April 30');
select pg_temp.ok(private.financial_day('2027-02-01',31)='2027-02-28','31 clamps nonleap February');
select pg_temp.ok(private.financial_day('2028-02-01',31)='2028-02-29','31 clamps leap February');
select pg_temp.ok(private.financial_day('2026-12-01',31)='2026-12-31'and private.financial_day('2027-01-01',31)='2027-01-31','December January boundaries');

select pg_temp.ok((select bool_and(private.financial_day(m,d)=expected)from(values
 ('2026-02-01'::date,1,'2026-02-01'::date),('2026-02-01',10,'2026-02-10'),('2026-02-01',15,'2026-02-15'),
 ('2026-02-01',28,'2026-02-28'),('2026-02-01',29,'2026-02-28'),('2026-02-01',30,'2026-02-28'),('2026-02-01',31,'2026-02-28'),
 ('2028-02-01',28,'2028-02-28'),('2028-02-01',29,'2028-02-29'),('2028-02-01',30,'2028-02-29'),('2028-02-01',31,'2028-02-29'),
 ('2026-04-01',30,'2026-04-30'),('2026-04-01',31,'2026-04-30'),('2026-12-01',31,'2026-12-31'),('2027-01-01',1,'2027-01-01')
 )as cases(m,d,expected)),'calendar grid covers cutoffs 1 10 15 28 29 30 31 and leap/year transitions');

select pg_temp.ok((select count(*)=0 from private.financial_cycle_settings)and(select count(*)=0 from private.financial_cycles)and(select count(*)=0 from private.financial_mode_events)and(select count(*)=0 from private.extra_revenues),'new migrations have no automatic financial data');
select pg_temp.ok((select bool_and(relrowsecurity)from pg_class where oid in('private.financial_cycle_settings'::regclass,'private.financial_cycles'::regclass,'private.financial_mode_events'::regclass,'private.extra_revenues'::regclass)),'new financial tables have RLS');
select pg_temp.ok(not has_table_privilege('authenticated','private.extra_revenues','SELECT,INSERT,UPDATE,DELETE'),'revenues have no direct client grants');
select pg_temp.ok(not has_function_privilege('authenticated','private.financial_operate(text,uuid,uuid,jsonb)','EXECUTE'),'new cycle implementation is not directly exposed');
select pg_temp.ok(not has_schema_privilege('app_executor','auth','USAGE')and not has_table_privilege('app_executor','auth.users','SELECT'),'no Auth privilege expansion');


\set ON_ERROR_STOP on
-- Isolated claims; not real Auth/HTTP.
create or replace function pg_temp.ok(v boolean,label text) returns void language plpgsql as $$begin if v is distinct from true then raise exception 'FAIL: %',label;end if;raise notice 'ok - %',label;end$$;
create or replace function pg_temp.denied(q text,wanted text,label text) returns void language plpgsql as $$declare code text;begin begin execute q;exception when others then get stacked diagnostics code=returned_sqlstate;end;if code is distinct from wanted then raise exception 'FAIL: %, wanted %, got %',label,wanted,code;end if;raise notice 'ok - %',label;end$$;
insert into auth.users(id,email,email_confirmed_at) select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'finance-'||n||'@example.invalid',now() from generate_series(701,706)n;
set session authorization authenticated;
do $$declare n int;begin for n in 701..706 loop perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-'||lpad(n::text,12,'0'),true);perform public.ensure_my_identity('Finance synthetic '||n);end loop;end$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000701',true);
select public.create_group('Finance synthetic A','finance-d-a') as ga \gset
select id as owner from public.players where user_id='00000000-0000-4000-8000-000000000701' \gset
-- Restore a legacy authenticated guest as a privileged fixture only, never a new product admission path.
reset session authorization;
select id as legacyguest from public.players where user_id='00000000-0000-4000-8000-000000000705' \gset
insert into public.group_members(group_id,player_id,role,status) values(:'ga',:'legacyguest','guest','active');
set session authorization authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000705',true);
select pg_temp.denied(format('select public.finance_command(''data'',%L)',:'ga'),'42501','authenticated legacy guest cannot read financial data');
select pg_temp.denied(format('select public.finance_command(''waive'',%L,gen_random_uuid(),%L::jsonb)',:'ga','{}'),'42501','authenticated legacy guest cannot administer finance');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000701',true);
select public.member_command('create_invitation',:'ga',gen_random_uuid(),jsonb_build_object('email','finance-703@example.invalid','token_hash',repeat('a',64),'delivery','manual'));
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000703',true);
select public.member_command('accept',null,gen_random_uuid(),jsonb_build_object('kind','individual','token_hash',repeat('a',64)));
select id as adminplayer from public.players where user_id='00000000-0000-4000-8000-000000000703' \gset
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000701',true);
select id as am from public.group_members where group_id=:'ga' and player_id=:'adminplayer' \gset
select public.set_member_role(:'ga',:'am','admin');
select public.member_command('create_invitation',:'ga',gen_random_uuid(),jsonb_build_object('email','finance-704@example.invalid','token_hash',repeat('b',64),'delivery','manual'));
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000704',true);
select public.member_command('accept',null,gen_random_uuid(),jsonb_build_object('kind','individual','token_hash',repeat('b',64)));
select id as player from public.players where user_id='00000000-0000-4000-8000-000000000704' \gset
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000702',true);
select public.create_group('Finance synthetic B','finance-d-b') as gb \gset
select pg_temp.denied(format('select public.finance_command(''data'',%L)',:'ga'),'42501','other tenant cannot read finance');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000701',true);

reset session authorization;
select id as foreignplayer from public.players where user_id='00000000-0000-4000-8000-000000000702' \gset
select id as foreignmember from public.group_members where group_id=:'gb'and player_id=:'foreignplayer' \gset
set session authorization authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000701',true);
select (clock_timestamp() at time zone 'America/Sao_Paulo')::date as today \gset

-- New D5/D6 paths under actual authenticated SQL roles, not real JWT.
select public.finance_command('cycle_set',:'ga',gen_random_uuid(),jsonb_build_object('competence',(date_trunc('month',:'today'::date)+interval '1 month')::date,'cut_day',10,'due_day',15)) as cyclecfg \gset
select public.finance_command('mode_set',:'ga','51000000-0000-4000-8000-000000000001',jsonb_build_object('id',:'am','type','monthly','from',:'today')) as modecfg \gset
select pg_temp.ok(public.finance_command('mode_set',:'ga','51000000-0000-4000-8000-000000000001',jsonb_build_object('id',:'am','type','monthly','from',:'today'))=:'modecfg'::jsonb,'modality replay stable');
select pg_temp.ok((select x->>'type'='monthly' from jsonb_array_elements(public.finance_command('data',:'ga')->'currentModes')x where x->>'member'=:'am'),'today monthly mode effective immediately');
select pg_temp.ok((select x->>'billing'='monthly' from jsonb_array_elements(public.member_command('data',:'ga')->'members')x where x->>'id'=:'am'),'member projection uses same real-time modality');
select pg_temp.denied(format('select public.finance_command(''mode_set'',%L,gen_random_uuid(),%L::jsonb)',:'ga',jsonb_build_object('id',:'am','type','monthly','from',:'today'::date-1)),'23514','no retroactive modality rewrite');
select pg_temp.denied(format('select public.finance_command(''cycle_set'',%L,gen_random_uuid(),%L::jsonb)',:'ga',jsonb_build_object('competence',(date_trunc('month',:'today'::date)-interval '1 month')::date,'cut_day',10,'due_day',15)),'23514','no retroactive cycle');
select pg_temp.denied(format('select public.finance_command(''cycle_set'',%L,gen_random_uuid(),%L::jsonb)',:'ga',jsonb_build_object('competence',(date_trunc('month',:'today'::date)+interval '1 month')::date,'cut_day',10,'due_day',15,'monthly_amount_cents',1)),'22023','date command cannot change price');
select pg_temp.denied(format('select public.finance_command(''cycle_set'',%L,gen_random_uuid(),%L::jsonb)',:'ga',jsonb_build_object('competence',(date_trunc('month',:'today'::date)+interval '1 month')::date,'cut_day',10,'due_day',15)),'P4090','optimistic revision required');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000703',true);
select public.finance_command('cycle_set',:'ga',gen_random_uuid(),jsonb_build_object('competence',(date_trunc('month',:'today'::date)+interval '1 month')::date,'cut_day',11,'due_day',16,'expected',:'cyclecfg'::jsonb->>'id')) as cycle2 \gset
select pg_temp.ok(jsonb_array_length(public.finance_command('data',:'ga')->'cycleSettings')=2,'admin appends configuration without deleting history');
select pg_temp.denied(format('select public.finance_command(''price'',%L,gen_random_uuid(),%L::jsonb)',:'ga',jsonb_build_object('from',:'today','monthly_enabled',true,'monthly_amount_cents',1,'due_day',1,'casual_enabled',false)),'42501','admin dates permission does not grant prices');
select public.finance_command('revenue_create',:'ga','51000000-0000-4000-8000-000000000002',jsonb_build_object('description','Synthetic contribution','amount',4000,'received',:'today','category','contribution')) as income \gset
select pg_temp.ok(public.finance_command('revenue_create',:'ga','51000000-0000-4000-8000-000000000002',jsonb_build_object('description','Synthetic contribution','amount',4000,'received',:'today','category','contribution'))=:'income'::jsonb,'receipt retry does not duplicate revenue');
select public.finance_command('revenue_create',:'ga',gen_random_uuid(),jsonb_build_object('description','Synthetic donation','amount',2500,'received',:'today','category','donation','player',:'player'));
select pg_temp.ok(public.finance_command('revenues',:'ga',null,jsonb_build_object('from',:'today','until',:'today'))->>'total_cents'='6500','exact aggregate revenue total');
select pg_temp.ok(public.finance_command('revenues',:'ga',null,jsonb_build_object('from',:'today','until',:'today','category','donation'))->>'total_cents'='2500','category filter totals only matching rows');
select pg_temp.ok((public.finance_command('revenues',:'ga',null,jsonb_build_object('from',:'today','until',:'today','limit',1))->>'has_more')::boolean,'revenue pagination with total over full filter');
select pg_temp.denied(format('select public.finance_command(''revenue_create'',%L,gen_random_uuid(),%L::jsonb)',:'ga',jsonb_build_object('description','Synthetic invalid','amount',0,'received',:'today','category','other')),'23514','zero revenue rejected');
select pg_temp.denied(format('select public.finance_command(''revenue_create'',%L,gen_random_uuid(),%L::jsonb)',:'ga',jsonb_build_object('description','Synthetic invalid','amount',-1,'received',:'today','category','other')),'23514','negative revenue rejected');
select pg_temp.denied(format('select public.finance_command(''revenue_create'',%L,gen_random_uuid(),%L::jsonb)',:'ga',jsonb_build_object('description','Synthetic invalid','amount',null,'received',:'today','category','other')),'23502','missing revenue amount rejected');
select pg_temp.denied(format('select public.finance_command(''revenue_create'',%L,gen_random_uuid(),%L::jsonb)',:'ga',jsonb_build_object('description','Synthetic future','amount',100,'received',:'today'::date+1,'category','other')),'23514','future receipt rejected');
select pg_temp.denied(format('select public.finance_command(''revenue_create'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('description','Synthetic foreign','amount',100,'received',:'today','category','other')),'42501','foreign group blocked');
select pg_temp.denied(format('select public.finance_command(''revenue_create'',%L,gen_random_uuid(),%L::jsonb)',:'ga',jsonb_build_object('description','Synthetic guest','amount',100,'received',:'today','category','other','player',:'legacyguest')),'42501','legacy guest cannot be referenced as permanent member');
select pg_temp.denied(format('select public.finance_command(''revenue_create'',%L,gen_random_uuid(),%L::jsonb)',:'ga',jsonb_build_object('description','Synthetic invalid','amount',100,'received',:'today','category','other','paid',true)),'22023','revenue cannot request payment settlement');

select pg_temp.denied(format('select public.finance_command(''mode_set'',%L,gen_random_uuid(),%L::jsonb)',:'ga',jsonb_build_object('id',:'foreignmember','type','monthly','from',:'today')),'42501','member identifier cannot cross tenants');
select pg_temp.denied(format('select public.finance_command(''revenue_create'',%L,gen_random_uuid(),%L::jsonb)',:'ga',jsonb_build_object('description','Synthetic foreign reference','amount',100,'received',:'today','category','other','player',:'foreignplayer')),'42501','optional revenue player cannot cross tenants');
select pg_temp.ok(jsonb_array_length(public.finance_command('data',:'ga')->'obligations')=0,'revenue and modality do not constitute debts');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000704',true);
select pg_temp.ok(jsonb_array_length(public.finance_command('data',:'ga')->'modeHistory')=0,'player cannot see another member mode revisions');
select pg_temp.ok(jsonb_array_length(public.finance_command('data',:'ga')->'cycleSettings')=0 and jsonb_array_length(public.finance_command('data',:'ga')->'audit')=0,'player cannot see configuration audit');
select pg_temp.denied(format('select public.finance_command(''revenues'',%L,null,%L::jsonb)',:'ga',jsonb_build_object('from',:'today','until',:'today')),'42501','player cannot read administrative revenue');
select pg_temp.denied(format('select public.finance_command(''mode_set'',%L,gen_random_uuid(),%L::jsonb)',:'ga',jsonb_build_object('id',:'am','type','casual','from',:'today')),'42501','player cannot change modalities');
select pg_temp.denied('select * from private.extra_revenues','42501','Data API cannot read private revenue table directly');
set session authorization anon;
select pg_temp.denied(format('select public.finance_command(''revenues'',%L,null,%L::jsonb)',:'ga',jsonb_build_object('from',:'today','until',:'today')),'42501','anonymous revenue denied');
reset session authorization;
select pg_temp.ok((select count(*)=2 from private.extra_revenues where group_id=:'ga'),'denied operations persisted no new revenues');
select pg_temp.ok((select count(*)=1 from private.financial_mode_events where group_id=:'ga'),'mode receipt has exactly one append event');
select pg_temp.ok((select count(*)=0 from private.financial_obligations where group_id=:'ga'),'independence from obligations');
select pg_temp.denied(format('update private.extra_revenues set description=''changed'' where group_id=%L',:'ga'),'42501','even privileged update cannot rewrite revenue');
select pg_temp.denied(format('delete from private.extra_revenues where group_id=%L',:'ga'),'42501','no destructive revenue deletion');
select pg_temp.denied(format('delete from private.financial_mode_events where group_id=%L',:'ga'),'42501','mode journal immutable');

-- Post-D5 regressions: permanent/occasional charges use modality AT the match, not current UI state.
set session authorization authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000701',true);
select public.finance_command('price',:'ga',gen_random_uuid(),jsonb_build_object('from',:'today','monthly_enabled',false,'monthly_amount_cents',null,'casual_enabled',true,'casual_amount_cents',2500));
select public.finance_command('guest_price',:'ga',gen_random_uuid(),jsonb_build_object('from',:'today','amount',3500));
insert into public.matches(group_id,title,starts_at,ends_at,capacity)values(:'ga','Synthetic post-D5 first match',clock_timestamp(),clock_timestamp()+interval'1 hour',5)returning id as m1 \gset
insert into public.match_attendance(group_id,match_id,player_id,status)values(:'ga',:'m1',:'player','confirmed')returning id as a1 \gset
insert into public.match_attendance(group_id,match_id,player_id,status)values(:'ga',:'m1',:'adminplayer','confirmed')returning id as a2 \gset
select public.sport_command('quick',:'ga',:'m1',gen_random_uuid(),'{"name":"Synthetic post-D5 occasional"}') as occasional \gset
select public.sport_command('complete',:'ga',:'m1',gen_random_uuid());
select pg_temp.denied(format('select public.finance_command(''issue_match'',%L,gen_random_uuid(),%L::jsonb)',:'ga',jsonb_build_object('match',:'m1','attendance',:'a2','kind','casual','due',:'today')),'23514','monthly at match time is not automatically billed as casual');
select public.finance_command('issue_match',:'ga',gen_random_uuid(),jsonb_build_object('match',:'m1','attendance',:'a1','kind','casual','due',:'today')) as casual1 \gset
select public.finance_command('issue_match',:'ga',gen_random_uuid(),jsonb_build_object('match',:'m1','attendance',:'occasional'::jsonb->>'id','kind','guest','due',:'today')) as guest1 \gset
select pg_temp.ok(public.finance_command('issue_match',:'ga',gen_random_uuid(),jsonb_build_object('match',:'m1','attendance',:'occasional'::jsonb->>'id','kind','guest','due',:'today'))=:'guest1'::jsonb,'post-D5 guest participation remains idempotent');

select pg_temp.ok(
 (select x->>'amount'='2500'from jsonb_array_elements(public.finance_command('data',:'ga')->'obligations')x where x->>'id'=:'casual1'::jsonb->>'id')and
 (select x->>'amount'='3500'from jsonb_array_elements(public.finance_command('data',:'ga')->'obligations')x where x->>'id'=:'guest1'::jsonb->>'id'),
 'post-D5 legacy casual and occasional participants retain independent exact prices');
select public.finance_command('mode_set',:'ga',gen_random_uuid(),jsonb_build_object('id',:'am','type','casual','from',:'today'));
select pg_temp.denied(format('select public.finance_command(''issue_match'',%L,gen_random_uuid(),%L::jsonb)',:'ga',jsonb_build_object('match',:'m1','attendance',:'a2','kind','casual','due',:'today')),'23514','later casual revision does not reclassify earlier monthly participation');
insert into public.matches(group_id,title,starts_at,ends_at,capacity)values(:'ga','Synthetic post-D5 revised match',clock_timestamp(),clock_timestamp()+interval'1 hour',5)returning id as m2 \gset
insert into public.match_attendance(group_id,match_id,player_id,status)values(:'ga',:'m2',:'adminplayer','confirmed')returning id as a3 \gset
select public.sport_command('complete',:'ga',:'m2',gen_random_uuid());
select public.finance_command('issue_match',:'ga',gen_random_uuid(),jsonb_build_object('match',:'m2','attendance',:'a3','kind','casual','due',:'today')) as casual2 \gset
select pg_temp.ok((select x->>'amount'='2500'from jsonb_array_elements(public.finance_command('data',:'ga')->'obligations')x where x->>'id'=:'casual2'::jsonb->>'id'),'explicit current casual revision uses exact match price');
reset session authorization;
select pg_temp.ok((select term_id is null and mode_event_id is not null from private.financial_obligations where id=(:'casual2'::jsonb->>'id')::uuid),'new casual charge preserves journal source instead of fabricating a legacy term');
select pg_temp.ok((select count(*)=3 from private.financial_obligations where group_id=:'ga'),'rejected/repeated match commands create no duplicate debt');
select pg_temp.ok((select count(*)=0 from public.group_members where group_id=:'ga'and player_id=(:'occasional'::jsonb->>'player')::uuid),'occasional billing does not admit a permanent member');

rollback;
