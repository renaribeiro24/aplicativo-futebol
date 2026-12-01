\set ON_ERROR_STOP on
-- D5/D6 smoke and exact calendar checks. Disposable PostgreSQL only, not JWT evidence.
begin;
create or replace function pg_temp.ok(v boolean,label text)returns void language plpgsql as $$begin if v is distinct from true then raise exception 'FAIL: %',label;end if;raise notice 'ok - %',label;end$$;
select pg_temp.ok(private.financial_day('2026-04-01',31)='2026-04-30','31 clamps to April 30');
select pg_temp.ok(private.financial_day('2027-02-01',31)='2027-02-28','31 clamps nonleap February');
select pg_temp.ok(private.financial_day('2028-02-01',31)='2028-02-29','31 clamps leap February');
select pg_temp.ok(private.financial_day('2026-12-01',31)='2026-12-31'and private.financial_day('2027-01-01',31)='2027-01-31','December January boundaries');
select pg_temp.ok((select count(*)=0 from private.financial_cycle_settings)and(select count(*)=0 from private.financial_cycles)and(select count(*)=0 from private.financial_mode_events)and(select count(*)=0 from private.extra_revenues),'new migrations have no automatic financial data');
select pg_temp.ok((select bool_and(relrowsecurity)from pg_class where oid in('private.financial_cycle_settings'::regclass,'private.financial_cycles'::regclass,'private.financial_mode_events'::regclass,'private.extra_revenues'::regclass)),'new financial tables have RLS');
select pg_temp.ok(not has_table_privilege('authenticated','private.extra_revenues','SELECT,INSERT,UPDATE,DELETE'),'revenues have no direct client grants');
select pg_temp.ok(not has_function_privilege('authenticated','private.financial_operate(text,uuid,uuid,jsonb)','EXECUTE'),'new cycle implementation is not directly exposed');
select pg_temp.ok(not has_schema_privilege('app_executor','auth','USAGE')and not has_table_privilege('app_executor','auth.users','SELECT'),'no Auth privilege expansion');
rollback;
