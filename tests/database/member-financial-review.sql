-- Supplemental review, inserted into the isolated D fixture before inactivation.
-- The driver substitutes the null-closure observation/assertion; no product bypass.
set session authorization authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000704',true);
select pg_temp.ok((select coalesce(bool_and(x->>'player'=:'player'),false) from jsonb_array_elements(public.finance_command('data',:'ga')->'terms')x),'review: player terms are exclusively own');
select pg_temp.ok((select coalesce(bool_and(x->>'player'=:'player'),false) from jsonb_array_elements(public.finance_command('data',:'ga')->'obligations')x),'review: no other player or guest financial obligation is exposed');
select pg_temp.ok((select coalesce(bool_and(x->>'player'=:'player' and x->>'actor' is null and x->>'note' is null),false) from jsonb_array_elements(public.finance_command('data',:'ga')->'exemptions')x),'review: own exemptions omit administrative actor and notes');
select pg_temp.ok(jsonb_array_length(public.finance_command('data',:'ga')->'members')=0 and jsonb_array_length(public.finance_command('data',:'ga')->'beneficiaries')=0 and jsonb_array_length(public.finance_command('data',:'ga')->'eligible')=0 and jsonb_array_length(public.finance_command('data',:'ga')->'audit')=0,'review: player receives no administrative collections');
select pg_temp.ok(jsonb_array_length(public.finance_command('data',:'ga')->'prices')=1 and jsonb_array_length(public.finance_command('data',:'ga')->'guestPrices')=1,'review: own-group shared tariffs are readable under existing authorization');
select pg_temp.ok((select bool_and(not(x?'actor') and not(x?'note')) from jsonb_array_elements(public.finance_command('data',:'ga')->'guestPrices')x),'review: shared guest tariffs omit administrative authorship');
select pg_temp.ok((select count(*)=0 from public.group_pricing_policies where group_id=:'gb'),'review: direct public pricing RLS hides other tenant');
select pg_temp.denied('select * from private.guest_prices','42501','review: player cannot bypass guest-price projection');
select pg_temp.denied('select * from private.financial_exemptions','42501','review: player cannot bypass exemption privacy');
select pg_temp.denied(format('select public.finance_command(''data'',%L)',:'gb'),'42501','review: player cannot read another tenant tariffs or histories');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000703',true);
select pg_temp.denied(format('select public.finance_command(''price'',%L,gen_random_uuid(),''{}'')',:'ga'),'42501','review: admin cannot create pricing policy');
select pg_temp.denied(format('select public.finance_command(''guest_price'',%L,gen_random_uuid(),''{}'')',:'ga'),'42501','review: admin cannot create guest pricing');
select pg_temp.denied(format('select public.finance_command(''close_price'',%L,gen_random_uuid(),''{}'')',:'ga'),'42501','review: admin cannot close policy');
select pg_temp.denied(format('select public.finance_command(''close_guest_price'',%L,gen_random_uuid(),''{}'')',:'ga'),'42501','review: admin cannot close guest policy');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000701',true);
select pg_temp.denied(format('update public.group_pricing_policies set casual_amount_cents=1 where id=%L',:'pol'::jsonb->>'id'),'42501','review: commenced member price amount is immutable');
select pg_temp.denied('update private.guest_prices set amount_cents=1','42501','review: private guest prices have no direct update permission');
select pg_temp.denied('update private.financial_obligations set amount_cents=1','42501','review: client cannot rewrite original obligation amount');
savepoint future_pending;
select public.finance_command('issue_match',:'ga',gen_random_uuid(),jsonb_build_object('match',:'match','attendance',:'oa','kind','casual','due',:'today'::date+5)) as pending_future \gset
select pg_temp.ok((select x->>'state'='pending' and (x->>'due')::date>:'today'::date from jsonb_array_elements(public.finance_command('data',:'ga')->'obligations')x where x->>'id'=:'pending_future'::jsonb->>'id'),'review: pending can have a future due date and is not delinquency');
rollback to future_pending;
release savepoint future_pending;
reset session authorization;
select md5(jsonb_agg(to_jsonb(o) order by o.id)::text) as prior_ledger from private.financial_obligations o \gset
set session authorization authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000702',true);
select public.finance_command('price',:'gb',gen_random_uuid(),jsonb_build_object('from',:'today'::date+10,'monthly_enabled',true,'monthly_amount_cents',9900,'casual_enabled',true,'casual_amount_cents',2300,'due_day',10)) as review_price \gset
select public.finance_command('guest_price',:'gb',gen_random_uuid(),jsonb_build_object('from',:'today'::date+10,'amount',3400)) as review_guest \gset
select pg_temp.denied(format('select public.finance_command(''price'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('from',:'today'::date-1,'monthly_enabled',false,'casual_enabled',true,'casual_amount_cents',1)),'23514','review: retroactive member policy creation rejected');
select pg_temp.denied(format('select public.finance_command(''guest_price'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('from',:'today'::date-1,'amount',1)),'23514','review: retroactive guest policy creation rejected');
select pg_temp.denied(format('select public.finance_command(''price'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('from',:'today'::date+30,'until',:'today'::date+29,'monthly_enabled',false,'casual_enabled',true,'casual_amount_cents',1)),'23514','review: reversed member interval rejected at creation');
select pg_temp.denied(format('select public.finance_command(''guest_price'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('from',:'today'::date+30,'until',:'today'::date+29,'amount',1)),'23514','review: reversed guest interval rejected at creation');
select pg_temp.denied(format('select public.finance_command(''price'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('from','infinity','monthly_enabled',false,'casual_enabled',true,'casual_amount_cents',1)),'23514','review: infinite member policy start rejected');
select pg_temp.denied(format('select public.finance_command(''guest_price'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('from','infinity','amount',1)),'23514','review: infinite guest policy start rejected');
select pg_temp.denied(format('select public.finance_command(''price'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('from',:'today'::date+15,'monthly_enabled',false,'casual_enabled',true,'casual_amount_cents',1)),'23P01','review: member overlapping policy rejected');
select pg_temp.denied(format('select public.finance_command(''guest_price'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('from',:'today'::date+15,'amount',1)),'23P01','review: guest overlapping policy rejected');
select pg_temp.denied(format('select public.finance_command(''close_price'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('id',:'review_price'::jsonb->>'id','until',:'today'::date-1)),'23514','review: member retroactive closure rejected');
select pg_temp.denied(format('select public.finance_command(''close_guest_price'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('id',:'review_guest'::jsonb->>'id','until',:'today'::date-1)),'23514','review: guest retroactive closure rejected');
select pg_temp.denied(format('select public.finance_command(''close_price'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('id',:'review_price'::jsonb->>'id','until',:'today')),'23514','review: member same-day closure rejected');
select pg_temp.denied(format('select public.finance_command(''close_guest_price'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('id',:'review_guest'::jsonb->>'id','until',:'today')),'23514','review: guest same-day closure rejected');
select pg_temp.denied(format('select public.finance_command(''close_price'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('id',:'review_price'::jsonb->>'id','until',:'today'::date+10)),'23514','review: member empty interval rejected');
select pg_temp.denied(format('select public.finance_command(''close_guest_price'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('id',:'review_guest'::jsonb->>'id','until',:'today'::date+10)),'23514','review: guest empty interval rejected');
select pg_temp.denied(format('select public.finance_command(''close_price'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('id',:'review_price'::jsonb->>'id','until','infinity')),'23514','review: member infinite closure rejected');
select pg_temp.denied(format('select public.finance_command(''close_guest_price'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('id',:'review_guest'::jsonb->>'id','until','infinity')),'23514','review: guest infinite closure rejected');
-- NULL_CLOSURE_ASSERTION
select pg_temp.denied(format('select public.finance_command(''close_guest_price'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('id',:'review_guest'::jsonb->>'id','until',null)),'23514','review: guest null closure rejected');
select gen_random_uuid() as valid_close_request \gset
select public.finance_command('close_price',:'gb',:'valid_close_request',jsonb_build_object('id',:'review_price'::jsonb->>'id','until',:'today'::date+20)) as valid_close_result \gset
select pg_temp.ok(public.finance_command('close_price',:'gb',:'valid_close_request',jsonb_build_object('id',:'review_price'::jsonb->>'id','until',:'today'::date+20))=:'valid_close_result'::jsonb,'review: valid member closure retry remains idempotent');
select gen_random_uuid() as valid_guest_close_request \gset
select public.finance_command('close_guest_price',:'gb',:'valid_guest_close_request',jsonb_build_object('id',:'review_guest'::jsonb->>'id','until',:'today'::date+20)) as valid_guest_close_result \gset
select pg_temp.ok(public.finance_command('close_guest_price',:'gb',:'valid_guest_close_request',jsonb_build_object('id',:'review_guest'::jsonb->>'id','until',:'today'::date+20))=:'valid_guest_close_result'::jsonb,'review: valid guest closure retry remains idempotent');
select pg_temp.ok((select x->>'effective_until'=(:'today'::date+20)::text from jsonb_array_elements(public.finance_command('data',:'gb')->'prices')x where x->>'id'=:'review_price'::jsonb->>'id'),'review: finite future member closure persisted');
select pg_temp.ok((select x->>'until'=(:'today'::date+20)::text from jsonb_array_elements(public.finance_command('data',:'gb')->'guestPrices')x where x->>'id'=:'review_guest'::jsonb->>'id'),'review: finite future guest closure persisted');
select public.finance_command('price',:'gb',gen_random_uuid(),jsonb_build_object('from',:'today'::date+20,'monthly_enabled',false,'casual_enabled',true,'casual_amount_cents',2400));
select public.finance_command('guest_price',:'gb',gen_random_uuid(),jsonb_build_object('from',:'today'::date+20,'amount',3500));
select pg_temp.ok(jsonb_array_length(public.finance_command('data',:'gb')->'prices')=2 and jsonb_array_length(public.finance_command('data',:'gb')->'guestPrices')=2,'review: adjacent exclusive-end periods allowed without overlap');
select pg_temp.denied(format('select public.finance_command(''close_price'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('id',:'review_price'::jsonb->>'id','until',:'today'::date+25)),'42501','review: already closed member policy cannot be extended through close_price');
select pg_temp.denied(format('select public.finance_command(''close_guest_price'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('id',:'review_guest'::jsonb->>'id','until',:'today'::date+25)),'23514','review: already closed guest policy cannot be extended through close_guest_price');
select pg_temp.ok((select count(*)=2 from public.group_pricing_policies where group_id=:'gb'),'review: other tenant has real shared tariff fixtures');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000704',true);
select pg_temp.ok((select count(*)=0 from public.group_pricing_policies where group_id=:'gb'),'review: direct RLS hides populated other-tenant price history');
select pg_temp.denied(format('select public.finance_command(''data'',%L)',:'gb'),'42501','review: populated other-tenant financial projection denied');
reset session authorization;
select pg_temp.ok((select md5(jsonb_agg(to_jsonb(o) order by o.id)::text)=:'prior_ledger' from private.financial_obligations o),'review: pricing review does not rewrite constituted obligations');
set session authorization authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000701',true);
