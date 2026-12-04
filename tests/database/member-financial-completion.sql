\set ON_ERROR_STOP on
-- D8-D10 pure calendar/ACL checks. Synthetic fixture; privileged setup is NOT an authorization proof.
begin;
create or replace function pg_temp.ok(v boolean,label text)returns void language plpgsql as $$begin if v is distinct from true then raise exception 'FAIL: %',label;end if;raise notice 'ok - %',label;end$$;
insert into auth.users(id,email,email_confirmed_at) values('00000000-0000-4000-8000-000000001401','completion-1401@example.invalid',clock_timestamp());
set session authorization authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000001401',true);
select public.ensure_my_identity('Completion synthetic calendar');
select public.create_group('Completion synthetic calendar','completion-calendar-d')as g \gset
reset session authorization;
do $$declare g uuid;r record;n int:=0;actual record;begin select id into g from public.groups where slug='completion-calendar-d';
 for r in select *from(values
 ('2026-12-01'::date,10,15,'2026-12-10'::date,'2026-12-15'::date),
 ('2026-12-01',10,10,'2026-12-10','2027-01-10'),
 ('2026-12-01',20,10,'2026-12-20','2027-01-10'),
 ('2027-01-01',31,31,'2027-01-31','2027-02-28'),
 ('2027-02-01',31,31,'2027-02-28','2027-03-31'),
 ('2028-02-01',31,31,'2028-02-29','2028-03-31'),
 ('2027-04-01',30,31,'2027-04-30','2027-05-31'),
 ('2027-02-01',29,30,'2027-02-28','2027-03-30'),
 ('2028-02-01',29,28,'2028-02-29','2028-03-28')
 )as x(m,c,d,cut,due)loop n:=n+1;
 insert into private.financial_cycle_settings(group_id,effective_competence,revision,cut_day,due_day,timezone,actor)
 values(g,r.m,n,r.c,r.d,'America/Sao_Paulo','00000000-0000-4000-8000-000000001401');
 select *into actual from private.financial_cycle_plan(g,r.m);
 perform pg_temp.ok(actual.cut_on=r.cut and actual.due_on=r.due and actual.due_on>actual.cut_on,'resolved calendar example '||n);
 end loop;
end$$;

insert into private.financial_cycle_settings(group_id,effective_competence,revision,cut_day,due_day,timezone,actor)values(:'g','2029-11-01',1,4,15,'America/New_York','00000000-0000-4000-8000-000000001401');
select pg_temp.ok((select closes_at=('2029-11-05 00:00:00'::timestamp at time zone 'America/New_York')from private.financial_cycle_plan(:'g','2029-11-01')),'cutoff closes in saved timezone across DST calendar');
select pg_temp.ok(not has_function_privilege('authenticated','private.financial_cycle_window(uuid,date)','EXECUTE')and not has_function_privilege('anon','private.financial_monthly_windows(uuid,timestamptz)','EXECUTE'),'new window helpers remain private');
select pg_temp.ok((select bool_and(pg_get_userbyid(proowner)='app_executor'and not prosecdef and proconfig=array['search_path=""'])from pg_proc where oid in('private.financial_cycle_window(uuid,date)'::regprocedure,'private.financial_assert_monthly_window(uuid,date)'::regprocedure,'private.financial_monthly_windows(uuid,timestamptz)'::regprocedure)),'window helpers preserve invoker ownership and empty search path');
select pg_temp.ok(not has_schema_privilege('app_executor','auth','USAGE')and not has_table_privilege('app_executor','auth.users','SELECT'),'no additional Auth privileges');
select pg_temp.ok((select count(*)=0 from private.financial_obligations where group_id=:'g')and(select count(*)=0 from private.extra_revenues where group_id=:'g'),'calendar resolution never constitutes obligations or revenue');
select pg_temp.ok((select opens_at<ends_at from private.financial_cycle_window(:'g','2027-01-01')),'window is nonempty with next competence configuration');

-- Actual anon/authenticated SQL sessions AFTER the complementary migration, in both bases.
create or replace function pg_temp.denied(q text,wanted text,label text)returns void language plpgsql as $$declare code text;begin begin execute q;exception when others then get stacked diagnostics code=returned_sqlstate;end;if code is distinct from wanted then raise exception 'FAIL: %, wanted %, got %',label,wanted,code;end if;raise notice 'ok - %',label;end$$;
insert into auth.users(id,email,email_confirmed_at)select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'completion-'||n||'@example.invalid',clock_timestamp()from generate_series(1402,1404)n;
set session authorization authenticated;
do $$declare n int;begin for n in 1402..1404 loop perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-'||lpad(n::text,12,'0'),true);perform public.ensure_my_identity('Completion synthetic '||n);end loop;end$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000001401',true);
select pg_temp.ok((public.finance_command('data',:'g')->>'cycleCompletionReady')::boolean,'owner authorized after D8');
select encode(sha256(convert_to('completion-1402'||:'g','UTF8')),'hex')as h \gset
select public.member_command('create_invitation',:'g',gen_random_uuid(),jsonb_build_object('email','completion-1402@example.invalid','token_hash',:'h','delivery','manual'));
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000001402',true);
select public.member_command('accept',null,gen_random_uuid(),jsonb_build_object('kind','individual','token_hash',:'h'));
select pg_temp.ok(public.finance_command('data',:'g')->'monthlyWindows'='[]'::jsonb and public.finance_command('data',:'g')->'audit'='[]'::jsonb,'player has no historical administrative projection');
select pg_temp.denied(format('select public.finance_command(''cycle_close'',%L,gen_random_uuid(),jsonb_build_object(''competence'',''2026-12-01''))',:'g'),'42501','player cannot seal a cycle after D8');
select pg_temp.denied('select *from private.financial_cycles','42501','private cycle table remains inaccessible to client SQL');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000001403',true);
select pg_temp.denied(format('select public.finance_command(''data'',%L)',:'g'),'42501','foreign user cannot inspect new cycle windows');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000001401',true);
select id as m from public.group_members where group_id=:'g'and player_id=(select id from public.players where user_id='00000000-0000-4000-8000-000000001402') \gset
select public.set_member_role(:'g',:'m','admin');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000001402',true);
select pg_temp.ok((public.finance_command('data',:'g')->>'cycleCompletionReady')::boolean,'admin authorized for complementary cycle projection');
select public.finance_command('cycle_set',:'g',gen_random_uuid(),jsonb_build_object('competence','2031-01-01','cut_day',31,'due_day',31));
select pg_temp.denied(format('select public.finance_command(''price'',%L,gen_random_uuid(),jsonb_build_object(''from'',''2031-01-01'',''monthly_enabled'',false,''casual_enabled'',false))',:'g'),'42501','admin dates permission cannot change prices');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000001401',true);
select public.set_member_role(:'g',:'m','player');
select public.set_member_status(:'g',:'m','suspended');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000001402',true);
select pg_temp.denied(format('select public.finance_command(''data'',%L)',:'g'),'42501','inactivation still blocks the principal after D8');
reset session authorization;
insert into public.group_members(group_id,player_id,role,status)select :'g',id,'guest','active'from public.players where user_id='00000000-0000-4000-8000-000000001404';
set session authorization authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000001404',true);
select pg_temp.denied(format('select public.finance_command(''data'',%L)',:'g'),'42501','legacy guest cannot access financial windows');
reset session authorization;
set session authorization anon;
select pg_temp.denied(format('select public.finance_command(''data'',%L)',:'g'),'42501','anonymous role has no new financial access');
reset session authorization;

rollback;
