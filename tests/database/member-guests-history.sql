\set ON_ERROR_STOP on
-- Disposable PostgreSQL, synthetic session claims. NOT real JWT/HTTP evidence.
begin;
create or replace function pg_temp.ok(v boolean,label text) returns void language plpgsql as $$begin if v is distinct from true then raise exception 'FAIL: %',label;end if;raise notice 'ok - %',label;end$$;
create or replace function pg_temp.denied(q text,wanted text,label text) returns void language plpgsql as $$declare code text;begin begin execute q;exception when others then get stacked diagnostics code=returned_sqlstate;end;if code is distinct from wanted then raise exception 'FAIL: %, wanted %, got %',label,wanted,code;end if;raise notice 'ok - %',label;end$$;
insert into auth.users(id,email,email_confirmed_at) select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'sport-'||n||'@example.invalid',now() from generate_series(501,506)n;
set session authorization authenticated;
do $$declare n int;begin for n in 501..506 loop perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-'||lpad(n::text,12,'0'),true);perform public.ensure_my_identity('Sport synthetic '||n);end loop;end$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000503',true);
select public.sport_command('create_code')->>'code' as code3 \gset
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000504',true);
select public.sport_command('create_code')->>'code' as code4 \gset
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000505',true);
select public.sport_command('create_code')->>'code' as code5 \gset
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000501',true);
select public.create_group('Sport synthetic A','sport-c-a') as ga \gset
insert into public.matches(group_id,title,starts_at,ends_at,capacity) values(:'ga','Synthetic sport one',now()+interval '1 day',now()+interval '1 day 1 hour',4) returning id as ma \gset
insert into public.matches(group_id,title,starts_at,ends_at,capacity) values(:'ga','Synthetic sport two',now()+interval '2 days',now()+interval '2 days 1 hour',2) returning id as mb \gset
insert into public.matches(group_id,title,starts_at,ends_at,capacity) values(:'ga','Synthetic one seat',now()+interval '3 days',now()+interval '3 days 1 hour',1) returning id as mc \gset
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000502',true);
select public.create_group('Sport synthetic B','sport-c-b') as gb \gset
select pg_temp.denied(format('select public.sport_command(''data'',%L,%L)',:'ga',:'ma'),'42501','foreign manager cannot read match');
select pg_temp.denied(format('select public.sport_command(''quick'',%L,%L,gen_random_uuid(),''{"name":"Forbidden"}'')',:'ga',:'ma'),'42501','foreign manager cannot add guest');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000501',true);
select public.sport_command('quick',:'ga',:'ma','30000000-0000-4000-8000-000000000001','{"name":"Synthetic occasional"}') as q \gset
select :'q'::jsonb->>'player' as guest \gset
select :'q'::jsonb->>'id' as participation \gset
select pg_temp.ok(public.sport_command('quick',:'ga',:'ma','30000000-0000-4000-8000-000000000001','{"name":"Synthetic occasional"}')=:'q'::jsonb,'quick retry idempotent');
select pg_temp.ok((select count(*)=0 from public.group_members where player_id=:'guest'),'quick creates no permanent link');
select pg_temp.denied(format('select public.sport_command(''quick'',%L,%L,gen_random_uuid(),%L::jsonb)',:'ga',:'ma',jsonb_build_object('player',:'guest')),'23505','duplicate participation rejected');
select public.sport_command('quick',:'ga',:'mb',gen_random_uuid(),jsonb_build_object('player',:'guest'));
select pg_temp.ok((select (x->>'games')::int=0 from jsonb_array_elements(public.sport_command('history',:'ga')->'stats') x where x->>'player'=:'guest'),'future confirmations are not played matches');
select pg_temp.denied(format('select public.sport_command(''event'',%L,%L,gen_random_uuid(),%L::jsonb)',:'ga',:'ma',jsonb_build_object('player',:'guest','kind','goal','note','Premature')),'23514','events require completed match');
select public.sport_command('invite',:'ga',:'ma',gen_random_uuid(),jsonb_build_object('code',:'code3')) as inv \gset
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000504',true);
select pg_temp.denied(format('select public.sport_command(''accept'',null,null,gen_random_uuid(),%L::jsonb)',jsonb_build_object('id',:'inv'::jsonb->>'id')),'42501','wrong account cannot accept');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000503',true);
select pg_temp.ok(jsonb_array_length(public.sport_command('inbox')->'invitations')=1,'own inbox only');
select pg_temp.ok((select count(*)=0 from public.matches where id=:'ma'),'invite does not grant direct match access');
select public.sport_command('accept',null,null,'30000000-0000-4000-8000-000000000003',jsonb_build_object('id',:'inv'::jsonb->>'id'));
select pg_temp.ok(public.sport_command('inbox')->'invitations'->0->>'state'='accepted','authenticated acceptance succeeds');
select pg_temp.ok((select count(*)=0 from public.group_members where group_id=:'ga'),'acceptance grants no group membership');
select pg_temp.denied(format('select public.sport_command(''data'',%L,%L)',:'ga',:'mb'),'42501','accepted guest cannot access other match');
select pg_temp.denied(format('select public.member_command(''data'',%L)',:'ga'),'42501','accepted guest cannot access roster');
select pg_temp.denied('select * from private.sport_revisions','42501','direct event table closed');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000501',true);
insert into public.match_attendance(group_id,match_id,player_id,status) select :'ga',:'ma',id,'confirmed' from public.players where user_id='00000000-0000-4000-8000-000000000501';
select pg_temp.denied(format('update public.matches set capacity=2 where id=%L',:'ma'),'23514','capacity includes permanent and occasional');
select public.sport_command('quick',:'ga',:'mc',gen_random_uuid(),'{"name":"One seat guest"}') as one_seat \gset
select pg_temp.denied(format('insert into public.match_attendance(group_id,match_id,player_id,status) select %L,%L,id,''confirmed'' from public.players where user_id=''00000000-0000-4000-8000-000000000501''',:'ga',:'mc'),'23514','permanent attendance cannot exceed guest seat');
select public.sport_command('cancel',:'ga',:'mc',gen_random_uuid(),jsonb_build_object('id',:'one_seat'::jsonb->>'id','note','Synthetic correction'));
insert into public.match_attendance(group_id,match_id,player_id,status) select :'ga',:'mc',id,'confirmed' from public.players where user_id='00000000-0000-4000-8000-000000000501';
select pg_temp.denied(format('select public.sport_command(''restore'',%L,%L,gen_random_uuid(),%L::jsonb)',:'ga',:'mc',jsonb_build_object('id',:'one_seat'::jsonb->>'id','note','Synthetic restore')),'23514','restoration respects shared capacity');
update public.match_attendance set status='cancelled' where match_id=:'mc';
select public.sport_command('restore',:'ga',:'mc',gen_random_uuid(),jsonb_build_object('id',:'one_seat'::jsonb->>'id','note','Restore mistaken cancellation'));
select pg_temp.ok((select x->>'status'='confirmed' from jsonb_array_elements(public.sport_command('data',:'ga',:'mc')->'participants') x where x->>'id'=:'one_seat'::jsonb->>'id'),'restoration reuses original participation');
select public.sport_command('complete',:'ga',:'ma',gen_random_uuid());
select public.sport_command('complete',:'ga',:'mb',gen_random_uuid());
select public.sport_command('event',:'ga',:'ma','30000000-0000-4000-8000-000000000002',jsonb_build_object('player',:'guest','kind','goal','note','Synthetic goal')) as ev \gset
select pg_temp.ok(public.sport_command('event',:'ga',:'ma','30000000-0000-4000-8000-000000000002',jsonb_build_object('player',:'guest','kind','goal','note','Synthetic goal'))=:'ev'::jsonb,'goal retry stored once');
select public.sport_command('event',:'ga',:'ma',gen_random_uuid(),jsonb_build_object('player',:'guest','kind','assist','note','Synthetic assist'));
select pg_temp.ok((select (x->>'games')::int=2 and (x->>'goals')::int=1 and (x->>'assists')::int=1 from jsonb_array_elements(public.sport_command('history',:'ga')->'stats') x where x->>'player'=:'guest'),'completed games and real registered events aggregate');
select pg_temp.denied(format('select public.sport_command(''cancel'',%L,%L,gen_random_uuid(),%L::jsonb)',:'ga',:'ma',jsonb_build_object('id',:'participation','note','Cannot hide goals')),'23514','events must be corrected before participation cancellation');
select public.sport_command('correct',:'ga',:'ma',gen_random_uuid(),jsonb_build_object('id',:'ev'::jsonb->>'id','version',1,'player',:'guest','kind','goal','valid',false,'note','Synthetic correction'));
select pg_temp.denied(format('select public.sport_command(''correct'',%L,%L,gen_random_uuid(),%L::jsonb)',:'ga',:'ma',jsonb_build_object('id',:'ev'::jsonb->>'id','version',1,'player',:'guest','kind','goal','valid',true,'note','Stale correction')),'P4090','stale correction rejected');
select pg_temp.ok((select (x->>'goals')::int=0 from jsonb_array_elements(public.sport_command('history',:'ga')->'stats') x where x->>'player'=:'guest'),'void does not count as goal');
select pg_temp.denied(format('select public.sport_command(''link'',%L,null,gen_random_uuid(),%L::jsonb)',:'ga',jsonb_build_object('player',:'guest','code',:'code3','note','Conflicting match')),'23505','conflicting identity participation rejected');
select public.sport_command('link',:'ga',null,gen_random_uuid(),jsonb_build_object('player',:'guest','code',:'code4','note','Administrative confirmation')) as lk \gset
select public.sport_command('unlink',:'ga',null,gen_random_uuid(),jsonb_build_object('player',:'guest','expected',:'lk'::jsonb->>'id','note','Correct mistaken association'));
select public.sport_command('link',:'ga',null,gen_random_uuid(),jsonb_build_object('player',:'guest','code',:'code5','note','Correct identity'));
select pg_temp.ok((select jsonb_array_length(x->'history')=2 from jsonb_array_elements(public.sport_command('history',:'ga')->'guests') x where x->>'player'=:'guest'),'identity history retained');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000502',true);
select pg_temp.denied(format('select public.sport_command(''unlink'',%L,null,gen_random_uuid(),%L::jsonb)',:'ga',jsonb_build_object('player',:'guest','note','Denied')),'42501','other tenant cannot alter identity');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000501',true);
select public.member_command('create_invitation',:'ga',gen_random_uuid(),jsonb_build_object('email','sport-505@example.invalid','delivery','manual','token_hash',repeat('8',64)));
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000505',true);
select public.member_command('accept',null,null,jsonb_build_object('kind','individual','token_hash',repeat('8',64)));
select pg_temp.ok(not (public.sport_command('data',:'ga',:'ma') ? 'events'),'ordinary player receives no administrative revisions');
select pg_temp.denied(format('select public.sport_command(''event'',%L,%L,gen_random_uuid(),%L::jsonb)',:'ga',:'ma',jsonb_build_object('player',:'guest','kind','goal','note','Denied')),'42501','ordinary player cannot write events');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000501',true);
select pg_temp.ok((select (x->>'games')::int=2 and (x->>'assists')::int=1 from jsonb_array_elements(public.sport_command('history',:'ga')->'stats') x where x->>'name'='Sport synthetic 505'),'later membership preserves consolidated guest history');
update public.matches set status='cancelled' where id=:'ma';
select pg_temp.ok((select (x->>'games')::int=1 and (x->>'assists')::int=0 from jsonb_array_elements(public.sport_command('history',:'ga')->'stats') x where x->>'name'='Sport synthetic 505'),'cancelled match excluded without deleting events');
select pg_temp.denied(format('select public.add_guest(%L,''legacy'',null)',:'ga'),'42501','new legacy permanent guest creation rejected');
reset session authorization;
select pg_temp.ok((select count(*)=2 from private.sport_revisions where event_id=(:'ev'::jsonb->>'id')::uuid),'original revisions retained');
select pg_temp.ok((select count(*)=1 from public.group_members where group_id=:'ga' and role='owner'),'owner invariant');
select pg_temp.ok(not has_table_privilege('app_executor','auth.users','SELECT'),'no broad Auth access');
set session authorization anon;
select pg_temp.denied('select public.sport_command(''inbox'')','42501','anonymous denial');
reset session authorization;
rollback;
