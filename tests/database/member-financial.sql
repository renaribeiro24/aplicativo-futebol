\set ON_ERROR_STOP on
-- Isolated claims; not real Auth/HTTP.
begin;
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
select (clock_timestamp() at time zone 'America/Sao_Paulo')::date as today \gset
select public.finance_command('price',:'ga',gen_random_uuid(),jsonb_build_object('from',:'today','monthly_enabled',true,'monthly_amount_cents',8000,'due_day',31,'casual_enabled',true,'casual_amount_cents',2500)) as pol \gset
select public.finance_command('guest_price',:'ga','40000000-0000-4000-8000-000000000001',jsonb_build_object('from',:'today','amount',3500)) as gp \gset
select pg_temp.ok(public.finance_command('guest_price',:'ga','40000000-0000-4000-8000-000000000001',jsonb_build_object('from',:'today','amount',3500))=:'gp'::jsonb,'price request retry stable');
select pg_temp.denied(format('select public.finance_command(''guest_price'',%L,gen_random_uuid(),%L::jsonb)',:'ga',jsonb_build_object('from',:'today','amount',-1)),'23514','negative guest price denied');
select pg_temp.denied(format('select public.finance_command(''guest_price'',%L,gen_random_uuid(),%L::jsonb)',:'ga',jsonb_build_object('from',:'today','amount',1)),'23P01','overlapping guest price denied');
select public.sport_command('matches',:'ga');
insert into public.matches(group_id,title,starts_at,ends_at,capacity) values(:'ga','Finance synthetic current match',clock_timestamp(),clock_timestamp()+interval '1 hour',5) returning id as match \gset
insert into public.match_attendance(group_id,match_id,player_id,status) values(:'ga',:'match',:'owner','confirmed') returning id as oa \gset
insert into public.match_attendance(group_id,match_id,player_id,status) values(:'ga',:'match',:'player','confirmed') returning id as pa \gset
select public.sport_command('quick',:'ga',:'match',gen_random_uuid(),'{"name":"Finance synthetic guest"}') as guest \gset
select public.sport_command('complete',:'ga',:'match',gen_random_uuid());
-- No policy is guessed for monthly when terms are absent.
select pg_temp.denied(format('select public.finance_command(''issue_monthly'',%L,gen_random_uuid(),%L::jsonb)',:'ga',jsonb_build_object('player',:'owner','competence',date_trunc('month',:'today'::date)::date)),'23514','no invented monthly classification');
select public.finance_command('issue_match',:'ga','40000000-0000-4000-8000-000000000002',jsonb_build_object('match',:'match','kind','guest','attendance',:'guest'::jsonb->>'id','due',:'today')) as charge \gset
select pg_temp.ok(public.finance_command('issue_match',:'ga',gen_random_uuid(),jsonb_build_object('match',:'match','kind','guest','attendance',:'guest'::jsonb->>'id','due',:'today'))=:'charge'::jsonb,'new request cannot duplicate same participation obligation');
select pg_temp.ok((select x->>'amount'='3500' from jsonb_array_elements(public.finance_command('data',:'ga')->'obligations')x where x->>'id'=:'charge'::jsonb->>'id'),'guest price independent of casual');
select public.finance_command('issue_match',:'ga',gen_random_uuid(),jsonb_build_object('match',:'match','kind','casual','attendance',:'pa','due',:'today')) as pc \gset
select pg_temp.ok((select x->>'amount'='2500' from jsonb_array_elements(public.finance_command('data',:'ga')->'obligations')x where x->>'id'=:'pc'::jsonb->>'id'),'casual uses original explicit member price');
select pg_temp.denied(format('select public.finance_command(''issue_match'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('match',:'match','kind','guest','attendance',:'guest'::jsonb->>'id','due',:'today')),'42501','match group manipulation denied');
select pg_temp.denied(format('select public.finance_command(''issue_match'',%L,gen_random_uuid(),%L::jsonb)',:'ga',jsonb_build_object('match',:'match','kind','guest','attendance',:'pa','due',:'today')),'42501','attendance source manipulation denied');
select public.finance_command('exempt_period',:'ga',gen_random_uuid(),jsonb_build_object('player',:'player','kind','casual','starts',clock_timestamp()+interval '1 hour','note','Future total exemption')) as ex \gset
select public.finance_command('revoke_exemption',:'ga',gen_random_uuid(),jsonb_build_object('id',:'ex'::jsonb->>'id'));
select pg_temp.ok((select x->>'revoked' is not null from jsonb_array_elements(public.finance_command('data',:'ga')->'exemptions')x where x->>'id'=:'ex'::jsonb->>'id'),'future exemption can be revoked before it starts');
select public.finance_command('waive',:'ga',gen_random_uuid(),jsonb_build_object('id',:'charge'::jsonb->>'id','note','Total individual waiver'));
select pg_temp.ok((select x->>'state'='exempt' and x->>'amount'='3500' from jsonb_array_elements(public.finance_command('data',:'ga')->'obligations')x where x->>'id'=:'charge'::jsonb->>'id'),'total exemption preserves original value and is not payment');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000703',true);
select pg_temp.denied(format('select public.finance_command(''guest_price'',%L,gen_random_uuid(),%L::jsonb)',:'ga',jsonb_build_object('from',:'today'::date+1,'amount',500)),'42501','admin cannot set prices');
select public.finance_command('waive',:'ga',gen_random_uuid(),jsonb_build_object('id',:'pc'::jsonb->>'id'));
select pg_temp.ok((select x->>'state'='exempt' from jsonb_array_elements(public.finance_command('data',:'ga')->'obligations')x where x->>'id'=:'pc'::jsonb->>'id'),'admin can grant total exemption');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000704',true);
select pg_temp.ok(jsonb_array_length(public.finance_command('data',:'ga')->'obligations')=1,'player sees only own obligation');
select pg_temp.ok(jsonb_array_length(public.finance_command('data',:'ga')->'audit')=0 and jsonb_array_length(public.finance_command('data',:'ga')->'members')=0,'player does not see administrative lists');
select pg_temp.denied(format('select public.finance_command(''waive'',%L,gen_random_uuid(),%L::jsonb)',:'ga',jsonb_build_object('id',:'pc'::jsonb->>'id')),'42501','player cannot waive');
select pg_temp.denied('select * from private.financial_obligations','42501','private finance direct query denied');
select pg_temp.denied(format('select public.finance_command(''pay'',%L)',:'ga'),'22023','no payment operation');
set session authorization anon;
select pg_temp.denied(format('select public.finance_command(''data'',%L)',:'ga'),'42501','anonymous execution denied');
reset session authorization;
select pg_temp.ok((select count(*)=2 from private.financial_obligations where group_id=:'ga'),'denied writes do not change obligations');
select pg_temp.ok((select count(*)=1 from public.group_members where group_id=:'ga' and role='owner' and status='active'),'owner preserved');
select pg_temp.ok(not has_schema_privilege('app_executor','auth','USAGE') and not has_table_privilege('app_executor','auth.users','SELECT'),'no new Auth grants');

-- Real command path for period exemptions, using only future timestamps and short local waits.
set session authorization authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000701',true);
select public.finance_command('exempt_period',:'ga',gen_random_uuid(),jsonb_build_object('player',:'player','kind','casual','starts',clock_timestamp()+interval '50 milliseconds')) as autoex \gset
select public.finance_command('exempt_period',:'ga',gen_random_uuid(),jsonb_build_object('player',:'guest'::jsonb->>'player','kind','guest','starts',clock_timestamp()+interval '50 milliseconds')) as guestex \gset
select pg_sleep(0.08);
insert into public.matches(group_id,title,starts_at,ends_at,capacity) values(:'ga','Finance exempt synthetic',clock_timestamp(),clock_timestamp()+interval '1 hour',5) returning id as exemptmatch \gset
insert into public.match_attendance(group_id,match_id,player_id,status) values(:'ga',:'exemptmatch',:'player','confirmed') returning id as exemptpa \gset
select public.sport_command('quick',:'ga',:'exemptmatch',gen_random_uuid(),jsonb_build_object('player',:'guest'::jsonb->>'player')) as exemptga \gset
select public.sport_command('complete',:'ga',:'exemptmatch',gen_random_uuid());
select public.finance_command('issue_match',:'ga',gen_random_uuid(),jsonb_build_object('match',:'exemptmatch','kind','casual','attendance',:'exemptpa','due',:'today')) as autoc \gset
select public.finance_command('issue_match',:'ga',gen_random_uuid(),jsonb_build_object('match',:'exemptmatch','kind','guest','attendance',:'exemptga'::jsonb->>'id','due',:'today')) as autog \gset
select pg_temp.ok((select x->>'state'='exempt' from jsonb_array_elements(public.finance_command('data',:'ga')->'obligations')x where x->>'id'=:'autoc'::jsonb->>'id'),'period exemption applies total member obligation');
select pg_temp.ok((select x->>'state'='exempt' and x->>'amount'='3500' from jsonb_array_elements(public.finance_command('data',:'ga')->'obligations')x where x->>'id'=:'autog'::jsonb->>'id'),'period guest exemption preserves independent price');
select public.finance_command('revoke_exemption',:'ga',gen_random_uuid(),jsonb_build_object('id',:'autoex'::jsonb->>'id'));
select public.finance_command('revoke_exemption',:'ga',gen_random_uuid(),jsonb_build_object('id',:'guestex'::jsonb->>'id'));
select pg_temp.ok((select x->>'state'='exempt' from jsonb_array_elements(public.finance_command('data',:'ga')->'obligations')x where x->>'id'=:'autog'::jsonb->>'id'),'revocation does not reopen prior exempt obligation');
insert into public.matches(group_id,title,starts_at,ends_at,capacity) values(:'ga','Finance after revocation synthetic',clock_timestamp(),clock_timestamp()+interval '1 hour',5) returning id as aftermatch \gset
select public.sport_command('quick',:'ga',:'aftermatch',gen_random_uuid(),jsonb_build_object('player',:'guest'::jsonb->>'player')) as afterga \gset
select public.sport_command('complete',:'ga',:'aftermatch',gen_random_uuid());
select public.finance_command('issue_match',:'ga',gen_random_uuid(),jsonb_build_object('match',:'aftermatch','kind','guest','attendance',:'afterga'::jsonb->>'id','due',:'today')) as afterc \gset
select pg_temp.ok((select x->>'state'='pending' from jsonb_array_elements(public.finance_command('data',:'ga')->'obligations')x where x->>'id'=:'afterc'::jsonb->>'id'),'revocation affects future facts only');
reset session authorization;

-- Component used by actual monthly command; future-only setup, no clock bypass.
set session authorization authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000701',true);
select (date_trunc('month',:'today'::date)+interval '1 month')::date as nextmonth \gset
select public.finance_command('close_price',:'ga',gen_random_uuid(),jsonb_build_object('id',:'pol'::jsonb->>'id','until',:'nextmonth'));
select public.finance_command('price',:'ga',gen_random_uuid(),jsonb_build_object('from',:'nextmonth','monthly_enabled',true,'monthly_amount_cents',9000,'due_day',31,'casual_enabled',true,'casual_amount_cents',2700));
select id as pm from public.group_members where group_id=:'ga' and player_id=:'player' \gset
select public.member_command('billing',:'ga',gen_random_uuid(),jsonb_build_object('id',:'pm','type','monthly','from',:'nextmonth'));
select pg_temp.denied(format('select * from private.financial_monthly_terms(%L,%L,%L)',:'ga',:'player',:'nextmonth'),'42501','client cannot call private eligibility helper');
reset session authorization;
set local role app_executor;
select pg_temp.ok((select amount=9000 and due=(date_trunc('month',:'nextmonth'::date)+interval '1 month -1 day')::date from private.financial_monthly_terms(:'ga',:'player',:'nextmonth')),'monthly source uses valid first-day period and clamps day 31');
select pg_temp.ok((select extract(month from due)=2 and extract(day from due)=28 from private.financial_monthly_terms(:'ga',:'player',make_date((select min(y) from generate_series(extract(year from :'today'::date)::int+1,extract(year from :'today'::date)::int+9)y where not(y%4=0 and(y%100<>0 or y%400=0))),2,1))),'February nonleap due clamp');
select pg_temp.ok((select extract(month from due)=2 and extract(day from due)=29 from private.financial_monthly_terms(:'ga',:'player',make_date((select min(y) from generate_series(extract(year from :'today'::date)::int+1,extract(year from :'today'::date)::int+9)y where y%4=0 and(y%100<>0 or y%400=0)),2,1))),'February leap due clamp');
reset role;
set session authorization authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000701',true);
select pg_temp.ok((select x->>'amount'='2500' from jsonb_array_elements(public.finance_command('data',:'ga')->'obligations')x where x->>'id'=:'pc'::jsonb->>'id'),'future changes preserve original obligation amount');
select public.set_member_status(:'ga',:'pm','suspended');
select pg_temp.denied(format('select public.finance_command(''issue_monthly'',%L,gen_random_uuid(),%L::jsonb)',:'ga',jsonb_build_object('player',:'player','competence',date_trunc('month',:'today'::date)::date)),'23514','inactivation blocks new recurring obligations');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000704',true);
select pg_temp.denied(format('select public.finance_command(''data'',%L)',:'ga'),'42501','inactive member loses private financial access');
reset session authorization;
select pg_temp.ok((select count(*)=5 from private.financial_obligations where group_id=:'ga'),'inactivation preserves prior obligations');

rollback;
