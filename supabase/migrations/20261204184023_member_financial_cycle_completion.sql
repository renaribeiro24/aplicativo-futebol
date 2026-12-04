-- D8-D10: ratified 04/12/2026. DDL only: no backfill, balances, charges or history rewrites.
do $$begin
 if to_regclass('private.extra_revenues')is null or to_regprocedure('private.financial_operate(text,uuid,uuid,jsonb)')is null then raise exception 'D4-D6 base required';end if;
 if exists(select 1 from pg_roles where rolname='app_executor'and(rolcanlogin or rolbypassrls or rolsuper))then raise exception 'Unexpected executor privileges';end if;
 if exists(select 1 from pg_proc where oid='private.financial_operate(text,uuid,uuid,jsonb)'::regprocedure and(pg_get_userbyid(proowner)<>'app_executor'or not prosecdef or proconfig is distinct from array['search_path=""']))then raise exception 'Unexpected financial function context';end if;
end$$;
create or replace function private.financial_cycle_plan(g uuid,month_date date)
returns table(configuration_id uuid,cut_on date,closes_at timestamptz,due_on date,timezone text,policy_id uuid,amount_cents integer)
language plpgsql stable set search_path='' as $$
declare cfg private.financial_cycle_settings%rowtype;pr public.group_pricing_policies%rowtype;zone text;cutday int;dueday int;cd date;dd date;
begin
 if month_date is null or not isfinite(month_date)or extract(day from month_date)<>1 then raise exception 'Monthly competence required'using errcode='23514';end if;
 -- A consolidated cycle is immutable even after a configuration or price changes.
 if exists(select 1 from private.financial_cycles c where c.group_id=g and c.competence=month_date) then
 return query select c.configuration_id,c.cut_on,c.closes_at,c.due_on,c.timezone,c.policy_id,c.amount_cents from private.financial_cycles c where c.group_id=g and c.competence=month_date;
 return;end if;
 select s.* into cfg from private.financial_cycle_settings s where s.group_id=g and s.effective_competence<=month_date order by s.effective_competence desc,s.revision desc limit 1;
 select gr.timezone into zone from public.groups gr where gr.id=g and gr.deleted_at is null;
 if zone is null then return;end if;
 zone:=coalesce(cfg.timezone,zone);cutday:=coalesce(cfg.cut_day,1);cd:=private.financial_day(month_date,cutday);
 select p.*into pr from public.group_pricing_policies p where p.group_id=g and p.effective_from<=cd and(p.effective_until is null or p.effective_until>cd);
 dueday:=coalesce(cfg.due_day,pr.due_day);
 if dueday is not null then
 dd:=private.financial_day(month_date,dueday);
 if dd<=cd then dd:=private.financial_day((month_date+interval '1 month')::date,dueday);end if;
 end if;
 return query select cfg.id,cd,(cd+1)::timestamp at time zone zone,dd,zone,case when pr.monthly_enabled then pr.id end,case when pr.monthly_enabled then pr.monthly_amount_cents end;
end$$;

-- The next competence uses its own versioned settings (or immutable snapshot).
create function private.financial_cycle_window(g uuid,m date)
returns table(opens_at timestamptz,ends_at timestamptz,next_cut_on date)
language sql stable set search_path='' as $$
 select p.closes_at,n.closes_at,n.cut_on from private.financial_cycle_plan(g,m)p
 cross join lateral private.financial_cycle_plan(g,(m+interval '1 month')::date)n
$$;
create function private.financial_assert_monthly_window(g uuid,m date)returns void
language plpgsql volatile set search_path='' as $$
declare w record;stamp timestamptz;
begin
 if m is null or not isfinite(m)or extract(day from m)<>1 then raise exception 'Finite monthly competence required'using errcode='23514';end if;
 select *into w from private.financial_cycle_window(g,m);stamp:=clock_timestamp();
 if not found or w.opens_at is null or w.ends_at is null or w.ends_at<=w.opens_at then raise exception 'Cycle window unavailable'using errcode='23514';end if;
 if stamp<w.opens_at then raise exception 'Cutoff day has not finished'using errcode='23514';end if;
 if stamp>=w.ends_at then raise exception 'Monthly constitution window ended'using errcode='23514';end if;
end$$;
create function private.financial_monthly_windows(g uuid,stamp timestamptz)returns jsonb
language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object(
 'competence',m.day,'cut',p.cut_on,'due',p.due_on,'timezone',p.timezone,
 'opensAt',w.opens_at,'endsAt',w.ends_at,'lastCutDay',w.next_cut_on,
 'pastDue',(stamp at time zone p.timezone)::date>p.due_on,
 'sealed',c.id is not null,'priceReady',p.policy_id is not null,'amount',p.amount_cents,
 'eligible',(select coalesce(jsonb_agg(jsonb_build_object(
 'player',pl.id,'name',pl.name,'period',src.period_id,'periodStart',pp.started_at,'periodEnd',pp.ended_at,
 'inactiveAfterCut',pp.ended_at is not null,'active',gm.status='active'and pp.ended_at is null,
 'obligation',ob.id,'state',case when wa.obligation_id is not null then 'exempt'when ob.id is not null then 'pending'end
 )order by pl.name),'[]'::jsonb)
 from public.group_members gm join public.players pl on pl.id=gm.player_id
 cross join lateral(
 select cm.participation_period_id as period_id from private.financial_cycle_members cm where cm.group_id=g and cm.cycle_id=c.id and cm.player_id=pl.id
 union all select cand.period_id from private.financial_monthly_candidate(g,pl.id,m.day)cand where c.id is null
 )src
 join public.member_participation_periods pp on pp.group_id=g and pp.id=src.period_id
 left join private.financial_obligations ob on ob.group_id=g and ob.player_id=pl.id and ob.kind='monthly'and ob.competence=m.day
 left join private.obligation_waivers wa on wa.obligation_id=ob.id
 where gm.group_id=g and pl.deleted_at is null)
 )order by m.day desc),'[]'::jsonb)
 from public.groups gr
 cross join lateral(select (date_trunc('month',stamp at time zone gr.timezone)+(i.n||' month')::interval)::date as day from generate_series(-2,1)i(n))m
 cross join lateral private.financial_cycle_plan(g,m.day)p
 cross join lateral private.financial_cycle_window(g,m.day)w
 left join private.financial_cycles c on c.group_id=g and c.competence=m.day
 where gr.id=g and stamp>=w.opens_at and stamp<w.ends_at
$$;

create or replace function private.financial_seal_cycle(g uuid,m date,u uuid)returns uuid language plpgsql set search_path='' as $$
declare plan record;rid uuid;
begin
 perform private.financial_assert_monthly_window(g,m);
 select id into rid from private.financial_cycles where group_id=g and competence=m;
 if found then return rid;end if;
 select * into plan from private.financial_cycle_plan(g,m);
 if not found or plan.policy_id is null or plan.due_on is null then raise exception 'Explicit enabled monthly policy and cycle dates required'using errcode='23514';end if;
 if clock_timestamp()<plan.closes_at then raise exception 'Cutoff day has not finished'using errcode='23514';end if;
 insert into private.financial_cycles(group_id,competence,configuration_id,cut_on,closes_at,due_on,timezone,policy_id,amount_cents,actor)
 values(g,m,plan.configuration_id,plan.cut_on,plan.closes_at,plan.due_on,plan.timezone,plan.policy_id,plan.amount_cents,u)returning id into rid;
 insert into private.financial_cycle_members(group_id,cycle_id,player_id,participation_period_id,term_id,mode_event_id)
 select g,rid,p.id,x.period_id,x.term_id,x.mode_event_id from public.group_members gm join public.players p on p.id=gm.player_id cross join lateral private.financial_monthly_candidate(g,p.id,m)x where gm.group_id=g and p.deleted_at is null;
 return rid;
end$$;
create or replace function private.financial_monthly_guard()returns trigger language plpgsql set search_path='' as $$
begin
 if new.kind='monthly' then
 perform private.financial_assert_monthly_window(new.group_id,new.competence);
 if new.cycle_id is null or not exists(select 1 from private.financial_cycles c join private.financial_cycle_members cm on cm.group_id=c.group_id and cm.cycle_id=c.id
 where c.id=new.cycle_id and c.group_id=new.group_id and c.competence=new.competence and c.due_on=new.due_on and c.policy_id=new.policy_id and c.amount_cents=new.amount_cents
 and new.service_at=c.closes_at-interval '1 microsecond' and cm.player_id=new.player_id and cm.participation_period_id=new.participation_period_id and cm.term_id is not distinct from new.term_id and cm.mode_event_id is not distinct from new.mode_event_id)then
 raise exception 'Consolidated cycle source required'using errcode='23514';end if;end if;return new;
end$$;
create or replace function private.financial_operate(op text,g uuid,req uuid,payload jsonb)returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=private.auth_user_id();r text;manager boolean;zone text;stamp timestamptz;today date;m date;rid uuid;pid uuid;mid uuid;period_id uuid;typ text;at_time timestamptz;h bytea;rc private.finance_receipts%rowtype;result jsonb;plan record;cfg private.financial_cycle_settings%rowtype;expected uuid;version int;cycle private.financial_cycles%rowtype;source private.financial_cycle_members%rowtype;ob private.financial_obligations%rowtype;ex private.financial_exemptions%rowtype;members jsonb;hist jsonb;own uuid;
begin
 if op not in ('cycle_set','cycle_close','mode_set','issue_monthly','data') or op is null then return private.finance_command_impl(op,g,req,payload);end if;
 if u is null then raise exception 'Authentication required'using errcode='42501';end if;
 if payload is null or jsonb_typeof(payload)<>'object' or octet_length(payload::text)>8192 then raise exception 'Invalid financial request'using errcode='22023';end if;
 select timezone into zone from public.groups where id=g and deleted_at is null for update;
 if not found then raise exception 'Group unavailable'using errcode='42501';end if;
 r:=private.group_role(g);manager:=coalesce(r in ('owner','admin'),false);own:=private.current_player_id();
 if r is null or r not in ('owner','admin','player')or(op<>'data' and not manager)then raise exception 'Financial access denied'using errcode='42501';end if;
 stamp:=clock_timestamp();today:=(stamp at time zone zone)::date;m:=date_trunc('month',today)::date;
 if op='data' then
  result:=private.finance_original_data(g,manager,own,today,zone,stamp);
  select *into plan from private.financial_cycle_plan(g,m);
  result:=result||jsonb_build_object('cyclePreview',to_jsonb(plan),'cycleNextPreview',(select to_jsonb(n)from private.financial_cycle_plan(g,(m+interval '1 month')::date)n),'cycleCanClose',stamp>=plan.closes_at and plan.policy_id is not null and plan.due_on is not null,
   'cycleSettings',case when manager then(select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'from',x.effective_competence,'revision',x.revision,'cut',x.cut_day,'due',x.due_day,'timezone',x.timezone,'actor',a.name,'created',x.created_at)order by x.effective_competence desc,x.revision desc),'[]'::jsonb)from private.financial_cycle_settings x left join public.players a on a.user_id=x.actor where x.group_id=g)else '[]'::jsonb end,
   'cycles',case when manager then(select coalesce(jsonb_agg(to_jsonb(x)order by x.competence desc),'[]'::jsonb)from private.financial_cycles x where x.group_id=g)else '[]'::jsonb end,
   'eligibleMonthly',case when manager then(select coalesce(jsonb_agg(jsonb_build_object('player',p.id,'name',p.name,'period',x.participation_period_id,'active',gm.status='active'and pp.ended_at is null)order by p.name),'[]'::jsonb)from private.financial_cycles c join private.financial_cycle_members x on x.group_id=c.group_id and x.cycle_id=c.id join public.players p on p.id=x.player_id join public.group_members gm on gm.group_id=g and gm.player_id=p.id join public.member_participation_periods pp on pp.id=x.participation_period_id where c.group_id=g and c.competence=m)else '[]'::jsonb end,
   'currentModes',(select coalesce(jsonb_agg(jsonb_build_object('member',gm.id,'player',gm.player_id,'name',p.name,'type',md.billing_type,'effectiveAt',md.effective_at)order by p.name),'[]'::jsonb)from public.group_members gm join public.players p on p.id=gm.player_id join public.member_participation_periods pp on pp.member_id=gm.id and pp.ended_at is null left join lateral private.financial_mode_at(g,p.id,pp.id,stamp)md on true where gm.group_id=g and gm.role in ('owner','admin','player')and(manager or gm.player_id=own)),
   'modeHistory',(select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'player',e.player_id,'name',p.name,'type',e.billing_type,'effectiveAt',e.effective_at,'timezone',e.timezone,'scopeCurrent',(mode_period.ended_at is null),'actor',case when manager then a.name end,'created',e.created_at)order by e.effective_at desc,e.created_at desc,e.record_order desc),'[]'::jsonb)from private.financial_mode_events e join public.players p on p.id=e.player_id join public.member_participation_periods mode_period on mode_period.group_id=e.group_id and mode_period.id=e.participation_period_id left join public.players a on a.user_id=e.actor where e.group_id=g and(manager or e.player_id=own)));
  result:=jsonb_set(result,'{obligations}',coalesce((select jsonb_agg(x||jsonb_build_object('cycle',c.id,'cut',coalesce(c.cut_on,o.competence),'competence',o.competence,'legacyCycle',o.kind='monthly'and c.id is null))from jsonb_array_elements(result->'obligations')x join private.financial_obligations o on o.id=(x->>'id')::uuid left join private.financial_cycles c on c.id=o.cycle_id),'[]'::jsonb));
  result:=result||jsonb_build_object('cycleCompletionReady',true,'monthlyWindows',case when manager then private.financial_monthly_windows(g,stamp)else '[]'::jsonb end);
  return result;
 end if;
 if req is null then raise exception 'Request required'using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('finance:'||u::text,0));
 h:=sha256(convert_to(jsonb_build_array(op,g,payload)::text,'UTF8'));
 select *into rc from private.finance_receipts where actor=u and request=req;
 if found then if rc.input_hash<>h then raise exception 'Request changed'using errcode='22023';end if;return rc.result;end if;
 stamp:=clock_timestamp();today:=(stamp at time zone zone)::date;
 if op='cycle_set' then
 if exists(select 1 from jsonb_object_keys(payload)k where k not in ('competence','cut_day','due_day','expected'))then raise exception 'Cycle dates cannot change prices or enable modalities'using errcode='22023';end if;
 m:=(payload->>'competence')::date;
 if m is null or not isfinite(m)or extract(day from m)<>1 or m<date_trunc('month',today)::date then raise exception 'Current initial or future competence required'using errcode='23514';end if;
 if m=date_trunc('month',today)::date then
 if exists(select 1 from private.financial_cycle_settings where group_id=g)or exists(select 1 from private.financial_cycles where group_id=g and competence=m)or exists(select 1 from private.financial_obligations where group_id=g and competence=m)then raise exception 'Existing cycles can change only in future competences'using errcode='23514';end if;
 if stamp>=((m+1)::timestamp at time zone zone)and exists(select 1 from public.group_pricing_policies p where p.group_id=g and p.monthly_enabled and p.effective_from<=m and(p.effective_until is null or p.effective_until>m))then raise exception 'Do not reopen legacy cutoff'using errcode='23514';end if;
 if stamp>=((private.financial_day(m,(payload->>'cut_day')::int)+1)::timestamp at time zone zone)then raise exception 'Initial cutoff day already ended'using errcode='23514';end if;
 end if;
 select *into cfg from private.financial_cycle_settings where group_id=g and effective_competence=m order by revision desc limit 1;
 expected:=(payload->>'expected')::uuid;
 if cfg.id is distinct from expected then raise exception 'Configuration changed; reload'using errcode='P4090';end if;
 version:=coalesce(cfg.revision,0)+1;
 insert into private.financial_cycle_settings(group_id,effective_competence,revision,cut_day,due_day,timezone,actor)
 values(g,m,version,(payload->>'cut_day')::smallint,(payload->>'due_day')::smallint,zone,u)returning id into rid;
 elsif op='mode_set' then
 if exists(select 1 from jsonb_object_keys(payload)k where k not in ('id','type','from'))then raise exception 'Invalid modality field'using errcode='22023';end if;
 mid:=(payload->>'id')::uuid;typ:=payload->>'type';m:=(payload->>'from')::date;
 if typ is null or typ not in ('monthly','casual')or m is null or not isfinite(m)or m<today then raise exception 'Today or future modality required'using errcode='23514';end if;
 select gm.player_id,pp.id into pid,period_id from public.group_members gm join public.member_participation_periods pp on pp.member_id=gm.id and pp.ended_at is null where gm.group_id=g and gm.id=mid and gm.status='active'and gm.role in ('owner','admin','player')for update of gm;
 if not found then raise exception 'Active permanent member required'using errcode='42501';end if;
 stamp:=clock_timestamp();today:=(stamp at time zone zone)::date;
 if m<today then raise exception 'Modality date passed while waiting; reload'using errcode='23514';end if;
 at_time:=case when m=today then stamp else m::timestamp at time zone zone end;
 insert into private.financial_mode_events(group_id,player_id,participation_period_id,billing_type,effective_at,timezone,actor)
 values(g,pid,period_id,typ,at_time,zone,u)returning id into rid;
 elsif op in ('cycle_close','issue_monthly') then
 m:=(payload->>'competence')::date;
 perform private.financial_assert_monthly_window(g,m);
 if op='issue_monthly' then
 pid:=(payload->>'player')::uuid;
 select *into ob from private.financial_obligations where group_id=g and player_id=pid and competence=m and kind='monthly';
 if found then rid:=ob.id;end if;
 end if;
 if rid is null then
 mid:=private.financial_seal_cycle(g,m,u);
 if op='cycle_close' then rid:=mid;
 else
 select *into source from private.financial_cycle_members where group_id=g and cycle_id=mid and player_id=pid;
 if not found then raise exception 'Not eligible at inclusive cutoff'using errcode='23514';end if;
 -- Eligibility is the immutable cutoff cohort, not the member's present status or new period.
 select *into cycle from private.financial_cycles where id=mid;
 insert into private.financial_obligations(group_id,player_id,kind,competence,participation_period_id,term_id,mode_event_id,cycle_id,policy_id,amount_cents,due_on,service_at,actor)
 values(g,pid,'monthly',m,source.participation_period_id,source.term_id,source.mode_event_id,mid,cycle.policy_id,cycle.amount_cents,cycle.due_on,cycle.closes_at-interval '1 microsecond',u)returning id into rid;
 select *into ex from private.financial_exemptions where group_id=g and player_id=pid and kind='monthly'and participation_period_id=source.participation_period_id and starts_at<cycle.closes_at and(ends_at is null or ends_at>=cycle.closes_at)and(revoked_at is null or revoked_at>=cycle.closes_at)order by created_at desc limit 1;
 if found then insert into private.obligation_waivers(obligation_id,group_id,exemption_id,actor,note)values(rid,g,ex.id,u,'Total cycle exemption');end if;
 end if;end if;
 end if;
 result:=jsonb_build_object('id',rid);
 insert into private.finance_receipts values(u,req,h,result);
 insert into private.finance_audit(group_id,actor,operation,target)values(g,u,op,rid);
 if op in ('cycle_close','issue_monthly')then perform private.financial_assert_monthly_window(g,m);end if;
 return result;
end$$;
alter function private.financial_cycle_window(uuid,date)owner to app_executor;
alter function private.financial_assert_monthly_window(uuid,date)owner to app_executor;
alter function private.financial_monthly_windows(uuid,timestamptz)owner to app_executor;
revoke all on function private.financial_cycle_window(uuid,date),private.financial_assert_monthly_window(uuid,date),private.financial_monthly_windows(uuid,timestamptz)from public,anon,authenticated,service_role;
