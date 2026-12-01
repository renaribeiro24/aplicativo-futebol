-- D5: configurable future cycles and append-only modality revisions. No seed/backfill.
create table private.financial_cycle_settings(
 id uuid primary key default gen_random_uuid(),group_id uuid not null references public.groups(id) on delete restrict,
 effective_competence date not null check(isfinite(effective_competence) and extract(day from effective_competence)=1),
 revision integer not null check(revision>0),cut_day smallint not null check(cut_day between 1 and 31),due_day smallint not null check(due_day between 1 and 31),
 timezone text not null,actor uuid not null references auth.users(id) on delete restrict,created_at timestamptz not null default clock_timestamp(),
 unique(group_id,effective_competence,revision),unique(group_id,id)
);
create index cycle_settings_actor on private.financial_cycle_settings(actor);
create table private.financial_mode_events(
 id uuid primary key default gen_random_uuid(),group_id uuid not null,player_id uuid not null,participation_period_id uuid not null,
 record_order bigint generated always as identity unique,billing_type text not null check(billing_type in ('monthly','casual')),effective_at timestamptz not null check(isfinite(effective_at)),timezone text not null,
 actor uuid not null references auth.users(id) on delete restrict,created_at timestamptz not null default clock_timestamp(),
 foreign key(group_id,player_id,participation_period_id)references public.member_participation_periods(group_id,player_id,id)on delete restrict,
 unique(group_id,player_id,participation_period_id,id)
);
create index mode_events_asof on private.financial_mode_events(group_id,player_id,participation_period_id,effective_at desc,created_at desc,record_order desc,id);
revoke all on sequence private.financial_mode_events_record_order_seq from public,anon,authenticated,service_role;
create index mode_events_actor on private.financial_mode_events(actor);
create table private.financial_cycles(
 id uuid primary key default gen_random_uuid(),group_id uuid not null references public.groups(id)on delete restrict,
 competence date not null check(isfinite(competence) and extract(day from competence)=1),
 configuration_id uuid,cut_on date not null check(isfinite(cut_on)),closes_at timestamptz not null check(isfinite(closes_at)),
 due_on date not null check(isfinite(due_on) and due_on>cut_on),timezone text not null,
 policy_id uuid not null,amount_cents integer not null check(amount_cents>=0),
 actor uuid not null references auth.users(id)on delete restrict,created_at timestamptz not null default clock_timestamp(),
 foreign key(group_id,configuration_id)references private.financial_cycle_settings(group_id,id)on delete restrict,
 foreign key(group_id,policy_id)references public.group_pricing_policies(group_id,id)on delete restrict,
 unique(group_id,competence),unique(group_id,competence,id),unique(group_id,id)
);
create index cycles_config on private.financial_cycles(group_id,configuration_id);
create index cycles_policy on private.financial_cycles(group_id,policy_id);
create index cycles_actor on private.financial_cycles(actor);
create table private.financial_cycle_members(
 group_id uuid not null,cycle_id uuid not null,player_id uuid not null,participation_period_id uuid not null,term_id uuid,mode_event_id uuid,
 primary key(group_id,cycle_id,player_id),
 foreign key(group_id,cycle_id)references private.financial_cycles(group_id,id)on delete restrict,
 foreign key(group_id,player_id,participation_period_id)references public.member_participation_periods(group_id,player_id,id)on delete restrict,
 foreign key(group_id,player_id,term_id)references public.member_billing_terms(group_id,player_id,id)on delete restrict,
 foreign key(group_id,player_id,participation_period_id,mode_event_id)references private.financial_mode_events(group_id,player_id,participation_period_id,id)on delete restrict,
 check((term_id is not null)<>(mode_event_id is not null))
);
create index cycle_members_period on private.financial_cycle_members(group_id,player_id,participation_period_id);
create index cycle_members_term on private.financial_cycle_members(group_id,player_id,term_id);
create index cycle_members_mode on private.financial_cycle_members(group_id,player_id,participation_period_id,mode_event_id);
alter table private.financial_obligations add column cycle_id uuid,add column mode_event_id uuid;
alter table private.financial_obligations add foreign key(group_id,competence,cycle_id)references private.financial_cycles(group_id,competence,id)on delete restrict;
alter table private.financial_obligations add foreign key(group_id,player_id,participation_period_id,mode_event_id)references private.financial_mode_events(group_id,player_id,participation_period_id,id)on delete restrict;
alter table private.financial_obligations add foreign key(group_id,cycle_id,player_id)references private.financial_cycle_members(group_id,cycle_id,player_id)on delete restrict;
create index obligation_cycle on private.financial_obligations(group_id,competence,cycle_id);
create index obligation_mode on private.financial_obligations(group_id,player_id,participation_period_id,mode_event_id);
do $$declare n text;c int;begin
 select count(*),min(conname)into c,n from pg_constraint where conrelid='private.financial_obligations'::regclass and contype='c' and pg_get_constraintdef(oid)like'%guest_attendance_id%' and pg_get_constraintdef(oid)like'%competence%';
 if c<>1 then raise exception 'Unexpected obligation shape constraint';end if;
 execute format('alter table private.financial_obligations drop constraint %I',n);
end$$;
alter table private.financial_obligations add constraint financial_obligation_source_shape check(
 (kind='monthly' and competence is not null and isfinite(competence) and extract(day from competence)=1 and match_id is null and member_attendance_id is null and guest_attendance_id is null and participation_period_id is not null and ((term_id is not null)<>(mode_event_id is not null)) and policy_id is not null and guest_price_id is null)or
 (kind='casual' and competence is null and cycle_id is null and match_id is not null and member_attendance_id is not null and guest_attendance_id is null and participation_period_id is not null and ((term_id is not null)<>(mode_event_id is not null)) and policy_id is not null and guest_price_id is null)or
 (kind='guest' and competence is null and cycle_id is null and mode_event_id is null and match_id is not null and guest_attendance_id is not null and member_attendance_id is null and participation_period_id is null and term_id is null and policy_id is null and guest_price_id is not null)
);
do $$declare t text;begin foreach t in array array['financial_cycle_settings','financial_mode_events','financial_cycles','financial_cycle_members']loop
 execute format('alter table private.%I enable row level security',t);
 execute format('alter table private.%I owner to app_executor',t);
 execute format('revoke all on private.%I from public,anon,authenticated,service_role',t);
 execute format('create trigger financial_history_immutable before update or delete on private.%I for each row execute function private.guard_finance_append_only()',t);
end loop;end$$;

create function private.financial_day(m date,n integer)returns date language plpgsql immutable strict set search_path='' as $$
begin if not isfinite(m)or n not between 1 and 31 then raise exception 'Finite month and day 1..31 required'using errcode='23514';end if;
 return make_date(extract(year from m)::int,extract(month from m)::int,least(n,extract(day from(date_trunc('month',m)+interval '1 month -1 day'))::int));end$$;
create function private.financial_cycle_plan(g uuid,month_date date)
returns table(configuration_id uuid,cut_on date,closes_at timestamptz,due_on date,timezone text,policy_id uuid,amount_cents integer)
language plpgsql stable set search_path='' as $$
declare cfg private.financial_cycle_settings%rowtype;pr public.group_pricing_policies%rowtype;zone text;cutday int;dueday int;cd date;dd date;
begin
 if month_date is null or not isfinite(month_date)or extract(day from month_date)<>1 then raise exception 'Monthly competence required'using errcode='23514';end if;
 select s.* into cfg from private.financial_cycle_settings s where s.group_id=g and s.effective_competence<=month_date order by s.effective_competence desc,s.revision desc limit 1;
 select gr.timezone into zone from public.groups gr where gr.id=g and gr.deleted_at is null;
 if zone is null then return;end if;
 zone:=coalesce(cfg.timezone,zone);cutday:=coalesce(cfg.cut_day,1);cd:=private.financial_day(month_date,cutday);
 select p.*into pr from public.group_pricing_policies p where p.group_id=g and p.effective_from<=cd and(p.effective_until is null or p.effective_until>cd);
 dueday:=coalesce(cfg.due_day,pr.due_day);
 if dueday is not null then
 dd:=private.financial_day(month_date,dueday);
 if dd=cd then dd:=null;end if;
 if dd<cd then dd:=private.financial_day((month_date+interval '1 month')::date,dueday);end if;
 end if;
 return query select cfg.id,cd,(cd+1)::timestamp at time zone zone,dd,zone,case when pr.monthly_enabled then pr.id end,case when pr.monthly_enabled then pr.monthly_amount_cents end;
end$$;

create function private.financial_mode_at(g uuid,p uuid,period uuid,at_time timestamptz)
returns table(billing_type text,term_id uuid,mode_event_id uuid,effective_at timestamptz)
language sql stable set search_path='' as $$
 with context as(select pp.source,gr.timezone,(at_time at time zone gr.timezone)::date as day from public.member_participation_periods pp join public.groups gr on gr.id=pp.group_id where pp.id=period and pp.group_id=g and pp.player_id=p),
 legacy as(select bt.* from public.member_billing_terms bt,context c where bt.group_id=g and bt.player_id=p and(bt.participation_period_id=period or(bt.participation_period_id is null and c.source='observed_at_migration'))
 and bt.effective_from<=c.day and(bt.effective_until is null or bt.effective_until>c.day)
 order by(bt.participation_period_id is not null)desc,bt.effective_from desc limit 1),
 ending as(select bt.effective_until from public.member_billing_terms bt,context c where bt.group_id=g and bt.player_id=p and(bt.participation_period_id=period or(bt.participation_period_id is null and c.source='observed_at_migration')) and bt.effective_until<=c.day
 order by(bt.participation_period_id is not null)desc,bt.effective_until desc limit 1),
 candidates as(
 select l.billing_type,l.id as term_id,null::uuid as mode_event_id,l.effective_from::timestamp at time zone c.timezone as effective_at,1 as priority,l.created_at as recorded,0::bigint as record_order,l.id from legacy l,context c
 union all select null::text,null::uuid,null::uuid,e.effective_until::timestamp at time zone c.timezone,0,at_time,0::bigint,null::uuid from ending e,context c where not exists(select 1 from legacy)
 union all select e.billing_type,null::uuid,e.id,e.effective_at,2,e.created_at,e.record_order,e.id from private.financial_mode_events e where e.group_id=g and e.player_id=p and e.participation_period_id=period and e.effective_at<=at_time
 )
 select x.billing_type,x.term_id,x.mode_event_id,x.effective_at from candidates x order by x.effective_at desc,x.priority desc,x.recorded desc,x.record_order desc,x.id desc limit 1
$$;
create function private.financial_monthly_candidate(g uuid,p uuid,m date)
returns table(period_id uuid,term_id uuid,mode_event_id uuid,policy_id uuid,amount integer,due date,service_at timestamptz,cut_on date,closes_at timestamptz,configuration_id uuid,timezone text)
language sql stable set search_path='' as $$
 select pp.id,src.term_id,src.mode_event_id,plan.policy_id,plan.amount_cents,plan.due_on,plan.closes_at-interval '1 microsecond',plan.cut_on,plan.closes_at,plan.configuration_id,plan.timezone
 from private.financial_cycle_plan(g,m)plan
 join public.member_participation_periods pp on pp.group_id=g and pp.player_id=p and pp.started_at<plan.closes_at and(pp.ended_at is null or pp.ended_at>=plan.closes_at)
 cross join lateral private.financial_mode_at(g,p,pp.id,plan.closes_at-interval '1 microsecond')src
 where src.billing_type='monthly' and plan.policy_id is not null and plan.due_on is not null
$$;
create or replace function private.financial_monthly_terms(g uuid,p uuid,d date)
returns table(period_id uuid,term_id uuid,policy_id uuid,amount integer,due date,service_at timestamptz)
language sql stable set search_path='' as $$
 select x.period_id,x.term_id,x.policy_id,x.amount,x.due,x.service_at from private.financial_monthly_candidate(g,p,d)x
$$;

create function private.financial_seal_cycle(g uuid,m date,u uuid)returns uuid language plpgsql set search_path='' as $$
declare plan record;rid uuid;
begin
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
create function private.financial_monthly_guard()returns trigger language plpgsql set search_path='' as $$
begin
 if new.kind='monthly' then
 if new.cycle_id is null or not exists(select 1 from private.financial_cycles c join private.financial_cycle_members cm on cm.group_id=c.group_id and cm.cycle_id=c.id
 where c.id=new.cycle_id and c.group_id=new.group_id and c.competence=new.competence and c.due_on=new.due_on and c.policy_id=new.policy_id and c.amount_cents=new.amount_cents
 and new.service_at=c.closes_at-interval '1 microsecond' and cm.player_id=new.player_id and cm.participation_period_id=new.participation_period_id and cm.term_id is not distinct from new.term_id and cm.mode_event_id is not distinct from new.mode_event_id)then
 raise exception 'Consolidated cycle source required'using errcode='23514';end if;end if;return new;
end$$;
create trigger financial_monthly_cycle_required before insert on private.financial_obligations for each row execute function private.financial_monthly_guard();

create function private.financial_operate(op text,g uuid,req uuid,payload jsonb)returns jsonb language plpgsql security definer set search_path='' as $$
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
   'modeHistory',(select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'player',e.player_id,'name',p.name,'type',e.billing_type,'effectiveAt',e.effective_at,'timezone',e.timezone,'actor',case when manager then a.name end,'created',e.created_at)order by e.effective_at desc,e.created_at desc),'[]'::jsonb)from private.financial_mode_events e join public.players p on p.id=e.player_id left join public.players a on a.user_id=e.actor where e.group_id=g and(manager or e.player_id=own)));
  result:=jsonb_set(result,'{obligations}',coalesce((select jsonb_agg(x||jsonb_build_object('cycle',c.id,'cut',coalesce(c.cut_on,o.competence),'competence',o.competence,'legacyCycle',o.kind='monthly'and c.id is null))from jsonb_array_elements(result->'obligations')x join private.financial_obligations o on o.id=(x->>'id')::uuid left join private.financial_cycles c on c.id=o.cycle_id),'[]'::jsonb));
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
 if m is null or m<>date_trunc('month',today)::date then raise exception 'Explicit current competence only'using errcode='23514';end if;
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
 -- Conservative existing restriction: historical eligibility alone does not bill an inactive or returned period.
 if not exists(select 1 from public.group_members gm join public.member_participation_periods pp on pp.member_id=gm.id where gm.group_id=g and gm.player_id=pid and gm.status='active'and gm.role in ('owner','admin','player')and pp.id=source.participation_period_id and pp.ended_at is null)then raise exception 'Inactive or returned period cannot be newly billed'using errcode='23514';end if;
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
 return result;
end$$;

create function private.finance_original_data(g uuid,manager boolean,me uuid,today date,zone text,now_at timestamptz)returns jsonb language sql stable set search_path='' as $$
select jsonb_build_object('manager',manager,'owner',private.group_role(g)='owner','today',today,'timezone',zone,
 'prices',(select coalesce(jsonb_agg(to_jsonb(p) order by effective_from desc),'[]'::jsonb) from public.group_pricing_policies p where group_id=g),
 'guestPrices',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'amount',amount_cents,'from',effective_from,'until',effective_until) order by effective_from desc),'[]'::jsonb) from private.guest_prices where group_id=g),
 'members',case when manager then (select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'role',m.role,'status',m.status) order by p.name),'[]'::jsonb) from public.group_members m join public.players p on p.id=m.player_id where m.group_id=g and m.role<>'guest') else '[]'::jsonb end,
 'beneficiaries',case when manager then(select coalesce(jsonb_agg(x),'[]'::jsonb) from(select p.id,p.name,'guest' as kind from public.players p where p.origin_group_id=g and p.user_id is null and p.deleted_at is null)x)else '[]'::jsonb end,
 'eligible',case when manager then(select coalesce(jsonb_agg(x),'[]'::jsonb) from(
 select ma.id,mt.id as match,p.name,mt.title,'casual' as kind from public.match_attendance ma join public.matches mt on mt.id=ma.match_id join public.players p on p.id=ma.player_id where ma.group_id=g and ma.status='confirmed' and mt.status='completed' and mt.deleted_at is null and mt.starts_at<=now_at and(mt.starts_at at time zone zone)::date=today
 union all
 select ma.id,mt.id as match,p.name,mt.title,'guest' as kind from private.occasional_attendance ma join public.matches mt on mt.id=ma.match_id join public.players p on p.id=ma.player_id where ma.group_id=g and ma.status='confirmed' and mt.status='completed' and mt.deleted_at is null and mt.starts_at<=now_at and(mt.starts_at at time zone zone)::date=today
 )x)else '[]'::jsonb end,
 'terms',(select coalesce(jsonb_agg(jsonb_build_object('player',bt.player_id,'type',bt.billing_type,'from',bt.effective_from,'until',bt.effective_until,'period',bt.participation_period_id,'periodStart',pp.started_at,'periodEnd',pp.ended_at) order by bt.effective_from desc),'[]'::jsonb) from public.member_billing_terms bt left join public.member_participation_periods pp on pp.id=bt.participation_period_id where bt.group_id=g and (manager or bt.player_id=me)),
 'obligations',(select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'name',p.name,'player',o.player_id,'canonical',private.sport_person(g,o.player_id),'kind',o.kind,'competence',o.competence,'match',mt.title,'amount',o.amount_cents,'due',o.due_on,'created',o.created_at,'state',case when w.obligation_id is not null then 'exempt' else 'pending' end,'waivedAt',w.created_at,'note',case when manager then w.note end) order by o.created_at desc),'[]'::jsonb) from private.financial_obligations o join public.players p on p.id=o.player_id left join public.matches mt on mt.id=o.match_id left join private.obligation_waivers w on w.obligation_id=o.id where o.group_id=g and (manager or private.sport_person(g,o.player_id)=me)),
 'exemptions',(select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'player',e.player_id,'kind',e.kind,'from',e.starts_at,'until',e.ends_at,'revoked',e.revoked_at,'name',p.name,'note',case when manager then e.note end,'actor',case when manager then a.name end) order by e.created_at desc),'[]'::jsonb) from private.financial_exemptions e join public.players p on p.id=e.player_id left join public.players a on a.user_id=e.actor where e.group_id=g and (manager or e.player_id=me)),
 'audit',case when manager then (select coalesce(jsonb_agg(x),'[]'::jsonb) from(select f.operation,f.at,f.note,p.name as actor from private.finance_audit f left join public.players p on p.user_id=f.actor where f.group_id=g order by f.at desc limit 100)x) else '[]'::jsonb end);
$$;
-- Preserve non-monthly financial contracts, using the versioned modality at match time.
create or replace function private.finance_command_impl(op text,g uuid,req uuid,payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=private.auth_user_id();me uuid;actor_role text;manager boolean;zone text;today date;now_at timestamptz;d date;until_d date;mid uuid;
game public.matches%rowtype;period public.member_participation_periods%rowtype;term public.member_billing_terms%rowtype;
policy public.group_pricing_policies%rowtype;gp private.guest_prices%rowtype;ob private.financial_obligations%rowtype;ex private.financial_exemptions%rowtype;
rec private.finance_receipts%rowtype;h bytea;result jsonb;pid uuid;rid uuid;aid uuid;v_kind text;mode_event uuid;amount integer;legacy_due smallint;due date;service timestamptz;note text;scope uuid;
begin
if u is null then raise exception 'Authentication required' using errcode='42501';end if;
if op in ('cycle_set','cycle_close','mode_set','issue_monthly','data')then return private.financial_operate(op,g,req,payload);end if;
if payload is null or jsonb_typeof(payload)<>'object' or octet_length(payload::text)>8192 or
 op is null or op not in ('data','guest_price','close_guest_price','price','close_price','issue_monthly','issue_match','exempt_period','revoke_exemption','waive') then raise exception 'Invalid financial operation' using errcode='22023';end if;
me:=private.current_player_id();
if op='issue_match' then
 mid:=(payload->>'match')::uuid;
 select * into game from public.matches where id=mid and group_id=g and deleted_at is null for update;
 if not found then raise exception 'Match unavailable' using errcode='42501';end if;
end if;
select timezone into zone from public.groups where id=g and deleted_at is null for update;
if not found then raise exception 'Group unavailable' using errcode='42501';end if;
actor_role:=private.group_role(g);manager:=coalesce(actor_role in ('owner','admin'),false);
if actor_role is null or actor_role not in ('owner','admin','player') or (op<>'data' and not manager) then raise exception 'Financial access denied' using errcode='42501';end if;
now_at:=clock_timestamp();today:=(now_at at time zone zone)::date;
if op='data' then
 return jsonb_build_object('manager',manager,'owner',actor_role='owner','today',today,'timezone',zone,
 'prices',(select coalesce(jsonb_agg(to_jsonb(p) order by effective_from desc),'[]'::jsonb) from public.group_pricing_policies p where group_id=g),
 'guestPrices',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'amount',amount_cents,'from',effective_from,'until',effective_until) order by effective_from desc),'[]'::jsonb) from private.guest_prices where group_id=g),
 'members',case when manager then (select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'role',m.role,'status',m.status) order by p.name),'[]'::jsonb) from public.group_members m join public.players p on p.id=m.player_id where m.group_id=g and m.role<>'guest') else '[]'::jsonb end,
 'beneficiaries',case when manager then(select coalesce(jsonb_agg(x),'[]'::jsonb) from(select p.id,p.name,'guest' as kind from public.players p where p.origin_group_id=g and p.user_id is null and p.deleted_at is null)x)else '[]'::jsonb end,
 'eligible',case when manager then(select coalesce(jsonb_agg(x),'[]'::jsonb) from(
 select ma.id,mt.id as match,p.name,mt.title,'casual' as kind from public.match_attendance ma join public.matches mt on mt.id=ma.match_id join public.players p on p.id=ma.player_id where ma.group_id=g and ma.status='confirmed' and mt.status='completed' and mt.deleted_at is null and mt.starts_at<=now_at and(mt.starts_at at time zone zone)::date=today
 union all
 select ma.id,mt.id as match,p.name,mt.title,'guest' as kind from private.occasional_attendance ma join public.matches mt on mt.id=ma.match_id join public.players p on p.id=ma.player_id where ma.group_id=g and ma.status='confirmed' and mt.status='completed' and mt.deleted_at is null and mt.starts_at<=now_at and(mt.starts_at at time zone zone)::date=today
 )x)else '[]'::jsonb end,
 'terms',(select coalesce(jsonb_agg(jsonb_build_object('player',bt.player_id,'type',bt.billing_type,'from',bt.effective_from,'until',bt.effective_until,'period',bt.participation_period_id,'periodStart',pp.started_at,'periodEnd',pp.ended_at) order by bt.effective_from desc),'[]'::jsonb) from public.member_billing_terms bt left join public.member_participation_periods pp on pp.id=bt.participation_period_id where bt.group_id=g and (manager or bt.player_id=me)),
 'obligations',(select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'name',p.name,'player',o.player_id,'canonical',private.sport_person(g,o.player_id),'kind',o.kind,'competence',o.competence,'match',mt.title,'amount',o.amount_cents,'due',o.due_on,'created',o.created_at,'state',case when w.obligation_id is not null then 'exempt' else 'pending' end,'waivedAt',w.created_at,'note',case when manager then w.note end) order by o.created_at desc),'[]'::jsonb) from private.financial_obligations o join public.players p on p.id=o.player_id left join public.matches mt on mt.id=o.match_id left join private.obligation_waivers w on w.obligation_id=o.id where o.group_id=g and (manager or private.sport_person(g,o.player_id)=me)),
 'exemptions',(select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'player',e.player_id,'kind',e.kind,'from',e.starts_at,'until',e.ends_at,'revoked',e.revoked_at,'name',p.name,'note',case when manager then e.note end,'actor',case when manager then a.name end) order by e.created_at desc),'[]'::jsonb) from private.financial_exemptions e join public.players p on p.id=e.player_id left join public.players a on a.user_id=e.actor where e.group_id=g and (manager or e.player_id=me)),
 'audit',case when manager then (select coalesce(jsonb_agg(x),'[]'::jsonb) from(select f.operation,f.at,f.note,p.name as actor from private.finance_audit f left join public.players p on p.user_id=f.actor where f.group_id=g order by f.at desc limit 100)x) else '[]'::jsonb end);
end if;
if req is null then raise exception 'Request required' using errcode='22023';end if;
if op in ('guest_price','close_guest_price','price','close_price') and actor_role<>'owner' then raise exception 'Only owner sets prices' using errcode='42501';end if;
-- Reject structurally invalid closures even when an old false-success receipt exists.
if op='close_price' then
 d:=(payload->>'until')::date;
 if d is null or not isfinite(d)or(payload->>'until')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2} using errcode='23514';end if;
end if;
perform pg_advisory_xact_lock(hashtextextended('finance:'||u::text,0));
h:=sha256(convert_to(jsonb_build_array(op,g,payload)::text,'UTF8'));
select * into rec from private.finance_receipts where actor=u and request=req;
if found then if rec.input_hash<>h then raise exception 'Request changed' using errcode='22023';end if;return rec.result;end if;
-- Refresh temporal validation after lock waits; cached valid replays above remain unchanged.
if op in ('price','close_price','guest_price','close_guest_price') then
 now_at:=clock_timestamp();today:=(now_at at time zone zone)::date;
end if;
note:=nullif(btrim(payload->>'note'),'');if char_length(note)>500 then raise exception 'Note too long' using errcode='23514';end if;
if op='guest_price' then
 d:=(payload->>'from')::date;until_d:=(payload->>'until')::date;amount:=(payload->>'amount')::integer;
 if d is null or not isfinite(d) or d<today then raise exception 'No past prices' using errcode='23514';end if;
 insert into private.guest_prices(group_id,amount_cents,effective_from,effective_until,actor) values(g,amount,d,until_d,u) returning id into rid;
elsif op='close_guest_price' then
 select * into gp from private.guest_prices where group_id=g and id=(payload->>'id')::uuid for update;
 d:=(payload->>'until')::date;
 if not found or d is null or not isfinite(d) or d<=today or d<=gp.effective_from or gp.effective_until is not null then raise exception 'Future independent closure required' using errcode='23514';end if;
 update private.guest_prices set effective_until=d where id=gp.id;rid:=gp.id;
elsif op='price' then
 if(payload->>'monthly_enabled')::boolean and payload->>'due_day' is null then
 select st.due_day into legacy_due from private.financial_cycle_settings st where st.group_id=g and st.effective_competence<=date_trunc('month',(payload->>'from')::date)::date order by st.effective_competence desc,st.revision desc limit 1;
 if legacy_due is null then raise exception 'Configure financial cycle before enabling monthly prices'using errcode='23514';end if;
 payload:=jsonb_set(payload,'{due_day}',to_jsonb(legacy_due));
 end if;
 insert into public.group_pricing_policies(group_id,monthly_enabled,monthly_amount_cents,casual_enabled,casual_amount_cents,due_day,effective_from,effective_until)
 values(g,(payload->>'monthly_enabled')::boolean,(payload->>'monthly_amount_cents')::integer,(payload->>'casual_enabled')::boolean,(payload->>'casual_amount_cents')::integer,(payload->>'due_day')::smallint,(payload->>'from')::date,(payload->>'until')::date) returning id into rid;
elsif op='close_price' then
 if d<=today then raise exception 'Explicit future closure required' using errcode='23514';end if;
 update public.group_pricing_policies set effective_until=d where id=(payload->>'id')::uuid and group_id=g and effective_until is null returning id into rid;
 if not found then raise exception 'Policy unavailable' using errcode='42501';end if;
elsif op in ('issue_monthly','issue_match') then
 pid:=(payload->>'player')::uuid;v_kind:=case when op='issue_monthly' then 'monthly' else payload->>'kind' end;
 if op='issue_monthly' then
 d:=(payload->>'competence')::date;
 if d is null or d<>date_trunc('month',today)::date then raise exception 'Explicit current competence only' using errcode='23514';end if;
 service:=d::timestamp at time zone zone;
 select * into ob from private.financial_obligations where group_id=g and player_id=pid and competence=d and financial_obligations.kind='monthly';
 else
 if game.status<>'completed' or game.starts_at>now_at or (game.starts_at at time zone zone)::date<>today or v_kind is null or v_kind not in ('casual','guest') then raise exception 'Confirmed completed current-day match required' using errcode='23514';end if;
 service:=game.starts_at;d:=(service at time zone zone)::date;aid:=(payload->>'attendance')::uuid;
 if v_kind='guest' then
 select player_id into pid from private.occasional_attendance where id=aid and group_id=g and match_id=mid and status='confirmed';
 if not found then raise exception 'Participation unavailable' using errcode='42501';end if;
 select * into ob from private.financial_obligations where guest_attendance_id=aid;
 else
 select player_id into pid from public.match_attendance where id=aid and group_id=g and match_id=mid and status='confirmed';
 if not found then raise exception 'Participation unavailable' using errcode='42501';end if;
 select * into ob from private.financial_obligations where member_attendance_id=aid;
 end if;
 end if;
 if ob.id is not null then rid:=ob.id;
 else
 if v_kind='monthly' then
 select src.period_id,src.term_id,src.policy_id,src.amount,src.due,src.service_at into period.id,term.id,policy.id,amount,due,service
 from private.financial_monthly_terms(g,pid,d) src;
 if not found then raise exception 'Applicable monthly participation, classification and price required' using errcode='23514';end if;
 elsif v_kind='casual' then
 select pp.* into period from public.member_participation_periods pp join public.group_members m on m.id=pp.member_id
 where pp.group_id=g and pp.player_id=pid and pp.started_at<=service and pp.ended_at is null and m.status='active' and m.role in ('owner','admin','player');
 if not found then raise exception 'Active participation at service required' using errcode='23514';end if;
 select src.term_id,src.mode_event_id,src.billing_type into term.id,mode_event,term.billing_type from private.financial_mode_at(g,pid,period.id,service)src;
 if not found or term.billing_type is distinct from 'casual' then raise exception 'Applicable casual classification required'using errcode='23514';end if;
 select * into policy from public.group_pricing_policies where group_id=g and effective_from<=d and (effective_until is null or effective_until>d);
 if not found or (v_kind='monthly' and not policy.monthly_enabled) or (v_kind='casual' and not policy.casual_enabled) then raise exception 'Applicable explicit price required' using errcode='23514';end if;
 amount:=case when v_kind='monthly' then policy.monthly_amount_cents else policy.casual_amount_cents end;
 else
 select * into gp from private.guest_prices where group_id=g and effective_from<=d and (effective_until is null or effective_until>d);
 if not found then raise exception 'Explicit guest price required' using errcode='23514';end if;amount:=gp.amount_cents;
 end if;
 if v_kind<>'monthly' then
 due:=(payload->>'due')::date;
 if due is null or not isfinite(due) or due<today then raise exception 'Explicit nonpast due date required' using errcode='23514';end if;
 end if;
 insert into private.financial_obligations(group_id,player_id,kind,competence,match_id,member_attendance_id,guest_attendance_id,participation_period_id,term_id,mode_event_id,policy_id,guest_price_id,amount_cents,due_on,service_at,actor)
 values(g,pid,v_kind,case when v_kind='monthly' then d end,mid,case when v_kind='casual' then aid end,case when v_kind='guest' then aid end,case when v_kind<>'guest' then period.id end,case when v_kind<>'guest' then term.id end,case when v_kind<>'guest' then mode_event end,case when v_kind<>'guest' then policy.id end,case when v_kind='guest' then gp.id end,amount,due,service,u) returning id into rid;
 select * into ex from private.financial_exemptions where group_id=g and player_id=pid and private.financial_exemptions.kind=v_kind and participation_period_id is not distinct from (case when v_kind<>'guest' then period.id else null::uuid end)
 and starts_at<=service and (ends_at is null or ends_at>service) and (revoked_at is null or revoked_at>service) order by created_at desc limit 1;
 if found then insert into private.obligation_waivers(obligation_id,group_id,exemption_id,actor,note) values(rid,g,ex.id,u,'Total period exemption');end if;
 end if;
elsif op='exempt_period' then
 pid:=(payload->>'player')::uuid;v_kind:=payload->>'kind';service:=(payload->>'starts')::timestamptz;
 if service is null or not isfinite(service) or service<now_at then raise exception 'Future exemption required' using errcode='23514';end if;
 if v_kind='guest' then
 if not exists(select 1 from public.players where id=pid and origin_group_id=g and user_id is null and deleted_at is null) then raise exception 'Group guest required' using errcode='42501';end if;
 else
 select pp.id into scope from public.member_participation_periods pp join public.group_members m on m.id=pp.member_id where pp.group_id=g and pp.player_id=pid and pp.ended_at is null and m.status='active' and m.role in ('owner','admin','player');
 if not found then raise exception 'Active member required' using errcode='42501';end if;
 end if;
 insert into private.financial_exemptions(group_id,player_id,participation_period_id,kind,starts_at,ends_at,actor,note)
 values(g,pid,scope,v_kind,service,(payload->>'ends')::timestamptz,u,note) returning id into rid;
elsif op='revoke_exemption' then
 select * into ex from private.financial_exemptions where group_id=g and id=(payload->>'id')::uuid for update;
 if not found or ex.revoked_at is not null then raise exception 'Exemption unavailable' using errcode='42501';end if;
 update private.financial_exemptions set revoked_at=now_at,revoked_by=u where id=ex.id;rid:=ex.id;
elsif op='waive' then
 select * into ob from private.financial_obligations where group_id=g and id=(payload->>'id')::uuid;
 if not found then raise exception 'Obligation unavailable' using errcode='42501';end if;
 insert into private.obligation_waivers(obligation_id,group_id,actor,note) values(ob.id,g,u,note) on conflict(obligation_id) do nothing;
 rid:=ob.id;
end if;

-- An INSERT exclusion check or a target-row UPDATE can wait after the first clock check.
-- Revalidate after the write, before receipts/audit; raising here rolls the whole operation back.
if op in ('price','guest_price','close_price','close_guest_price') then
 now_at:=clock_timestamp();today:=(now_at at time zone zone)::date;
 if op in ('price','guest_price') then
  d:=(payload->>'from')::date;
  if d is null or not isfinite(d)or d<today then raise exception 'No past prices after lock wait'using errcode='23514';end if;
 else
  d:=(payload->>'until')::date;
  if d is null or not isfinite(d)or d<=today then raise exception 'Future closure required after lock wait'using errcode='23514';end if;
 end if;
end if;
result:=jsonb_build_object('id',rid);
insert into private.finance_receipts values(u,req,h,result);
insert into private.finance_audit(group_id,actor,operation,target,note) values(g,u,op,rid,note);
return result;
end$$;


create or replace function private.member_command_impl(p_operation text,p_group_id uuid,p_request_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 u uuid:=private.auth_user_id(); e text; r text; gid uuid:=p_group_id;
 inv public.group_invitations%rowtype; l private.member_join_links%rowtype;
 q private.member_join_requests%rowtype; receipt private.member_receipts%rowtype;
 h text; recipient text; mode text; rid uuid; mid uuid; pid uuid; result jsonb;
 stamp timestamptz:=clock_timestamp(); today date; scope uuid; last_try timestamptz;
begin
 if u is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>8192 then raise exception 'Invalid request' using errcode='22023'; end if;
 if p_operation not in ('data','create_invitation','create_link','revoke_invitation','revoke_link','preview','accept','request','review','billing','finish_delivery') then raise exception 'Unknown operation' using errcode='22023'; end if;
 if p_operation in ('preview','accept','request') then
  e:=private.member_verified_email();
  if e is null then raise exception 'Confirmed account required' using errcode='42501'; end if;
  h:=p_payload->>'token_hash';
  if h is null or h!~'^[0-9a-f]{64}$' then raise exception 'Invalid invitation' using errcode='22023'; end if;
  if p_payload->>'kind'='individual' then
   select * into inv from public.group_invitations where token_hash=h;
   if not found or inv.recipient_email is null or inv.recipient_email<>e then raise exception 'Invitation unavailable' using errcode='42501'; end if;
   gid:=inv.group_id;
  elsif p_payload->>'kind'='shared' and p_operation<>'accept' then
   select * into l from private.member_join_links where token_hash=h;
   if not found then raise exception 'Link unavailable' using errcode='42501'; end if;
   gid:=l.group_id;
  else raise exception 'Invalid invitation type' using errcode='22023'; end if;
 end if;
 -- Every mutating path shares tenant-first lock order and revalidates afterwards.
 perform 1 from public.groups where id=gid and deleted_at is null for update;
 if not found then raise exception 'Group unavailable' using errcode='42501'; end if;
 -- A waiter must not accept a token that expired while another transaction held the group.
 stamp:=clock_timestamp();
 r:=private.group_role(gid);
 select (stamp at time zone timezone)::date into today from public.groups where id=gid;
 if p_operation not in ('preview','accept','request','data') then perform private.require_manager(gid); end if;

 if p_operation='data' then
  if r is null or r not in ('owner','admin','player') then raise exception 'Group unavailable' using errcode='42501'; end if;
  select jsonb_build_object('role',r,'members',coalesce(jsonb_agg(jsonb_build_object(
   'id',m.id,'name',p.name,'nickname',p.nickname,'avatar',pr.avatar_url,'role',m.role,'status',m.status,
   'email',case when r in ('owner','admin') then c.verified_email end,
   'billing',case when r in ('owner','admin') or p.user_id=u then
    (select md.billing_type from private.financial_mode_at(gid,p.id,period.id,clock_timestamp())md) end,
   'periods',(select coalesce(jsonb_agg(jsonb_build_object('start',mp.started_at,'end',mp.ended_at) order by mp.started_at),'[]'::jsonb) from public.member_participation_periods mp where mp.member_id=m.id),
   'terms',case when r in ('owner','admin') or p.user_id=u then
    (select coalesce(jsonb_agg(jsonb_build_object('id',bt.id,'type',bt.billing_type,'from',bt.effective_from,'until',bt.effective_until,'period',bt.participation_period_id) order by bt.effective_from desc),'[]'::jsonb)
     from public.member_billing_terms bt where bt.group_id=gid and bt.player_id=p.id) ||
    (select coalesce(jsonb_agg(jsonb_build_object('id',ev.id,'type',ev.billing_type,'from',(ev.effective_at at time zone ev.timezone)::date,'until',null,'period',ev.participation_period_id,'revision',true,'effectiveLocal',to_char(ev.effective_at at time zone ev.timezone,'DD/MM/YYYY HH24:MI:SS'))order by ev.effective_at desc,ev.created_at desc),'[]'::jsonb)from private.financial_mode_events ev where ev.group_id=gid and ev.player_id=p.id) else '[]'::jsonb end
  ) order by p.name,m.id),'[]'::jsonb)) into result
  from public.group_members m join public.players p on p.id=m.player_id
  left join public.profiles pr on pr.id=p.user_id
  left join private.member_contacts c on c.group_id=m.group_id and c.member_id=m.id
  left join public.member_participation_periods period on period.member_id=m.id and period.ended_at is null
  where m.group_id=gid and m.role<>'guest' and (r in ('owner','admin') or m.status='active');
  if r in ('owner','admin') then
   result:=result||jsonb_build_object(
    'invitations',(select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'email',i.recipient_email,'expires',i.expires_at,'accepted',i.accepted_at,'revoked',i.revoked_at,
       'delivery',(select d.state from private.member_deliveries d where d.invitation_id=i.id)) order by i.created_at desc),'[]'::jsonb) from public.group_invitations i where i.group_id=gid and i.recipient_email is not null),
    'links',(select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'label',a.label,'max',a.max_uses,'used',a.uses_count,'revoked',a.revoked_at) order by a.created_at desc),'[]'::jsonb) from private.member_join_links a where a.group_id=gid),
    'requests',(select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,'email',a.verified_email,'state',case when a.state='pending' and a.created_at<stamp-interval '30 days' then 'expired' else a.state end,'created',a.created_at) order by a.created_at desc),'[]'::jsonb) from private.member_join_requests a where a.group_id=gid));
  end if;
  return result;
 end if;

 if p_operation in ('create_invitation','create_link') then
  if p_request_id is null then raise exception 'Idempotency required' using errcode='22023'; end if;
  -- Same actor across groups is serialized before looking up a receipt.
  perform pg_advisory_xact_lock(hashtextextended('member-request:'||u::text,0));
  h:=encode(sha256(convert_to(jsonb_build_object('op',p_operation,'group',gid,'payload',p_payload)::text,'UTF8')),'hex');
  select * into receipt from private.member_receipts where actor=u and request_id=p_request_id;
  if found then
   if receipt.payload_hash<>h then raise exception 'Request changed' using errcode='22023'; end if;
   return receipt.result;
  end if;
  if (p_payload->>'token_hash') is null or (p_payload->>'token_hash')!~'^[0-9a-f]{64}$' then raise exception 'Invalid token hash' using errcode='22023'; end if;
  if p_operation='create_invitation' then
   recipient:=lower(btrim(p_payload->>'email'));mode:=p_payload->>'delivery';
   if recipient is null or char_length(recipient)>254 or recipient!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or mode not in ('manual','automatic') or mode is null then raise exception 'Invalid recipient' using errcode='22023'; end if;
   if mode='automatic' then
    perform pg_advisory_xact_lock(hashtextextended('member-email:'||recipient,0));
    select last_reserved_at into last_try from private.member_email_budget where recipient_hash=encode(sha256(convert_to(recipient,'UTF8')),'hex') for update;
    if last_try is not null and last_try>stamp-interval '24 hours' then raise exception 'Automatic email limited to one attempt per 24 hours' using errcode='P4290'; end if;
    insert into private.member_email_budget(recipient_hash,last_reserved_at) values(encode(sha256(convert_to(recipient,'UTF8')),'hex'),stamp)
    on conflict(recipient_hash) do update set last_reserved_at=excluded.last_reserved_at;
   end if;
   update public.group_invitations set revoked_at=stamp,revocation_reason=case when expires_at<=stamp then 'expired' else 'rotated' end
    where group_id=gid and recipient_email=recipient and accepted_at is null and revoked_at is null;
   insert into public.group_invitations(group_id,token_hash,role,expires_at,max_uses,created_by,recipient_email)
    values(gid,p_payload->>'token_hash','player',stamp+interval '30 days',1,u,recipient) returning id into rid;
   if mode='automatic' then
    -- Explicit hard gate: no provider credentials/transport, never report delivered.
    insert into private.member_deliveries(group_id,invitation_id,state,finished_at,error_code)
     values(gid,rid,'blocked',stamp,'delivery_disabled');
   end if;
   result:=jsonb_build_object('id',rid,'delivery',case when mode='automatic' then 'blocked' else 'manual' end);
  else
   if char_length(btrim(coalesce(p_payload->>'label',''))) not between 1 and 80 then raise exception 'Invalid label' using errcode='22023'; end if;
   if p_payload->>'max_uses' is not null and ((p_payload->>'max_uses')!~'^[0-9]{1,8}$' or (p_payload->>'max_uses')::int<1) then raise exception 'Invalid limit' using errcode='22023'; end if;
   insert into private.member_join_links(group_id,token_hash,label,max_uses,created_by)
    values(gid,p_payload->>'token_hash',btrim(p_payload->>'label'),(p_payload->>'max_uses')::integer,u) returning id into rid;
   result:=jsonb_build_object('id',rid);
  end if;
  insert into private.member_receipts(actor,request_id,payload_hash,result) values(u,p_request_id,h,result);
 elsif p_operation in ('preview','accept') and inv.id is not null then
  select * into inv from public.group_invitations where id=inv.id for update;
  if inv.recipient_email<>e then raise exception 'Invitation unavailable' using errcode='42501'; end if;
  if inv.accepted_by is not null then
   if inv.accepted_by<>u then raise exception 'Invitation unavailable' using errcode='42501'; end if;
   if not exists(select 1 from public.group_members where id=inv.accepted_member_id and group_id=gid and status='active' and role in ('owner','admin','player')) then raise exception 'Return requires new invitation' using errcode='P4092'; end if;
   return jsonb_build_object('accepted',true,'member',inv.accepted_member_id);
  end if;
  if inv.revoked_at is not null or inv.expires_at<=stamp or inv.role<>'player' or inv.uses_count<>0 or inv.max_uses<>1 then raise exception 'Invitation unavailable' using errcode='42501'; end if;
  if p_operation='preview' then return jsonb_build_object('group',(select name from public.groups where id=gid),'kind','individual'); end if;
  perform private.ensure_my_identity_impl(left(coalesce(nullif(btrim(p_payload->>'name'),''),split_part(e,'@',1)),80));
  mid:=private.member_admit(gid,u,e,'individual');
  update public.group_invitations set accepted_by=u,accepted_at=stamp,accepted_member_id=mid,uses_count=1 where id=inv.id;
  result:=jsonb_build_object('accepted',true,'member',mid,'slug',(select slug from public.groups where id=gid));
 elsif p_operation in ('preview','request') and l.id is not null then
  select * into l from private.member_join_links where id=l.id for update;
  if l.revoked_at is not null or (l.max_uses is not null and l.uses_count>=l.max_uses) then raise exception 'Link unavailable' using errcode='42501'; end if;
  if p_operation='preview' then return jsonb_build_object('group',(select name from public.groups where id=gid),'kind','shared'); end if;
  if exists(select 1 from public.group_members m join public.players p on p.id=m.player_id where m.group_id=gid and p.user_id=u) then raise exception 'Existing members return by individual invitation' using errcode='P4092'; end if;
  perform private.ensure_my_identity_impl(left(coalesce(nullif(btrim(p_payload->>'name'),''),split_part(e,'@',1)),80));
  update private.member_join_requests set state='expired',reviewed_at=stamp where group_id=gid and applicant_id=u and state='pending' and created_at<stamp-interval '30 days';
  select id into rid from private.member_join_requests where group_id=gid and applicant_id=u and state='pending';
  if rid is null then
   insert into private.member_join_requests(group_id,link_id,applicant_id,verified_email,name)
    select gid,l.id,u,e,p.name from public.players p where p.user_id=u returning id into rid;
  end if;
  result:=jsonb_build_object('id',rid,'state','pending');
 elsif p_operation='review' then
  select * into q from private.member_join_requests where id=(p_payload->>'id')::uuid and group_id=gid for update;
  if not found or q.state<>'pending' then raise exception 'Request unavailable' using errcode='P4090'; end if;
  if q.created_at<stamp-interval '30 days' then raise exception 'Request expired' using errcode='P4090'; end if;
  if p_payload->>'decision'='approve' then
   select * into l from private.member_join_links where id=q.link_id for update;
   if l.revoked_at is not null or (l.max_uses is not null and l.uses_count>=l.max_uses) then raise exception 'Link unavailable' using errcode='42501'; end if;
   -- Confirmed email is captured by the applicant's authenticated request. No manager chooses identity.
   mid:=private.member_admit(gid,q.applicant_id,q.verified_email,'request');
   update private.member_join_links set uses_count=uses_count+1 where id=l.id;
   update private.member_join_requests set state='approved',member_id=mid,reviewed_by=u,reviewed_at=stamp where id=q.id;
  elsif p_payload->>'decision'='reject' then
   update private.member_join_requests set state='rejected',reviewed_by=u,reviewed_at=stamp where id=q.id;
  else raise exception 'Invalid decision' using errcode='22023'; end if;
  result:=jsonb_build_object('state',case when mid is null then 'rejected' else 'approved' end);
 elsif p_operation='revoke_invitation' then
  update public.group_invitations set revoked_at=coalesce(revoked_at,stamp),revocation_reason='revoked'
   where id=(p_payload->>'id')::uuid and group_id=gid and accepted_at is null returning id into rid;
  if rid is null then raise exception 'Invitation unavailable' using errcode='P4090'; end if;
  result:=jsonb_build_object('revoked',true);
 elsif p_operation='revoke_link' then
  update private.member_join_links set revoked_at=coalesce(revoked_at,stamp)
   where id=(p_payload->>'id')::uuid and group_id=gid returning id into rid;
  if rid is null then raise exception 'Link unavailable' using errcode='P4090'; end if;
  result:=jsonb_build_object('revoked',true);
 elsif p_operation='billing' then
  p_request_id:=coalesce(p_request_id,gen_random_uuid());
  if exists(select 1 from private.finance_receipts where actor=u and request=p_request_id)then return private.financial_operate('mode_set',gid,p_request_id,p_payload);end if;
  result:=private.financial_operate('mode_set',gid,p_request_id,p_payload);rid:=(result->>'id')::uuid;
 elsif p_operation='finish_delivery' then
  raise exception 'Email delivery disabled' using errcode='42501';
 else raise exception 'Invalid operation' using errcode='22023';
 end if;
 insert into private.member_intake_events(group_id,actor,operation,target_id) values(gid,u,p_operation,coalesce(rid,mid));
 return result;
end $$;

do $$declare f regprocedure;begin foreach f in array array[
 'private.financial_day(date,integer)'::regprocedure,
 'private.financial_cycle_plan(uuid,date)'::regprocedure,
 'private.financial_mode_at(uuid,uuid,uuid,timestamp with time zone)'::regprocedure,
 'private.financial_monthly_candidate(uuid,uuid,date)'::regprocedure,
 'private.financial_seal_cycle(uuid,date,uuid)'::regprocedure,
 'private.financial_monthly_guard()'::regprocedure,
 'private.finance_original_data(uuid,boolean,uuid,date,text,timestamp with time zone)'::regprocedure,
 'private.financial_operate(text,uuid,uuid,jsonb)'::regprocedure
]loop execute format('alter function %s owner to app_executor',f);execute format('revoke all on function %s from public,anon,authenticated,service_role',f);end loop;end$$;
-- Existing finance/member entrypoints, owners and grants are preserved. New helpers have no client grants.
 then raise exception 'Explicit finite closure required' using errcode='23514';end if;
end if;
perform pg_advisory_xact_lock(hashtextextended('finance:'||u::text,0));
h:=sha256(convert_to(jsonb_build_array(op,g,payload)::text,'UTF8'));
select * into rec from private.finance_receipts where actor=u and request=req;
if found then if rec.input_hash<>h then raise exception 'Request changed' using errcode='22023';end if;return rec.result;end if;
-- Refresh temporal validation after lock waits; cached valid replays above remain unchanged.
if op in ('price','close_price','guest_price','close_guest_price') then
 now_at:=clock_timestamp();today:=(now_at at time zone zone)::date;
end if;
note:=nullif(btrim(payload->>'note'),'');if char_length(note)>500 then raise exception 'Note too long' using errcode='23514';end if;
if op='guest_price' then
 d:=(payload->>'from')::date;until_d:=(payload->>'until')::date;amount:=(payload->>'amount')::integer;
 if d is null or not isfinite(d) or d<today then raise exception 'No past prices' using errcode='23514';end if;
 insert into private.guest_prices(group_id,amount_cents,effective_from,effective_until,actor) values(g,amount,d,until_d,u) returning id into rid;
elsif op='close_guest_price' then
 select * into gp from private.guest_prices where group_id=g and id=(payload->>'id')::uuid for update;
 d:=(payload->>'until')::date;
 if not found or d is null or not isfinite(d) or d<=today or d<=gp.effective_from or gp.effective_until is not null then raise exception 'Future independent closure required' using errcode='23514';end if;
 update private.guest_prices set effective_until=d where id=gp.id;rid:=gp.id;
elsif op='price' then
 if(payload->>'monthly_enabled')::boolean and payload->>'due_day' is null then
 select st.due_day into legacy_due from private.financial_cycle_settings st where st.group_id=g and st.effective_competence<=date_trunc('month',(payload->>'from')::date)::date order by st.effective_competence desc,st.revision desc limit 1;
 if legacy_due is null then raise exception 'Configure financial cycle before enabling monthly prices'using errcode='23514';end if;
 payload:=jsonb_set(payload,'{due_day}',to_jsonb(legacy_due));
 end if;
 insert into public.group_pricing_policies(group_id,monthly_enabled,monthly_amount_cents,casual_enabled,casual_amount_cents,due_day,effective_from,effective_until)
 values(g,(payload->>'monthly_enabled')::boolean,(payload->>'monthly_amount_cents')::integer,(payload->>'casual_enabled')::boolean,(payload->>'casual_amount_cents')::integer,(payload->>'due_day')::smallint,(payload->>'from')::date,(payload->>'until')::date) returning id into rid;
elsif op='close_price' then
 if d<=today then raise exception 'Explicit future closure required' using errcode='23514';end if;
 update public.group_pricing_policies set effective_until=d where id=(payload->>'id')::uuid and group_id=g and effective_until is null returning id into rid;
 if not found then raise exception 'Policy unavailable' using errcode='42501';end if;
elsif op in ('issue_monthly','issue_match') then
 pid:=(payload->>'player')::uuid;v_kind:=case when op='issue_monthly' then 'monthly' else payload->>'kind' end;
 if op='issue_monthly' then
 d:=(payload->>'competence')::date;
 if d is null or d<>date_trunc('month',today)::date then raise exception 'Explicit current competence only' using errcode='23514';end if;
 service:=d::timestamp at time zone zone;
 select * into ob from private.financial_obligations where group_id=g and player_id=pid and competence=d and financial_obligations.kind='monthly';
 else
 if game.status<>'completed' or game.starts_at>now_at or (game.starts_at at time zone zone)::date<>today or v_kind is null or v_kind not in ('casual','guest') then raise exception 'Confirmed completed current-day match required' using errcode='23514';end if;
 service:=game.starts_at;d:=(service at time zone zone)::date;aid:=(payload->>'attendance')::uuid;
 if v_kind='guest' then
 select player_id into pid from private.occasional_attendance where id=aid and group_id=g and match_id=mid and status='confirmed';
 if not found then raise exception 'Participation unavailable' using errcode='42501';end if;
 select * into ob from private.financial_obligations where guest_attendance_id=aid;
 else
 select player_id into pid from public.match_attendance where id=aid and group_id=g and match_id=mid and status='confirmed';
 if not found then raise exception 'Participation unavailable' using errcode='42501';end if;
 select * into ob from private.financial_obligations where member_attendance_id=aid;
 end if;
 end if;
 if ob.id is not null then rid:=ob.id;
 else
 if v_kind='monthly' then
 select src.period_id,src.term_id,src.policy_id,src.amount,src.due,src.service_at into period.id,term.id,policy.id,amount,due,service
 from private.financial_monthly_terms(g,pid,d) src;
 if not found then raise exception 'Applicable monthly participation, classification and price required' using errcode='23514';end if;
 elsif v_kind='casual' then
 select pp.* into period from public.member_participation_periods pp join public.group_members m on m.id=pp.member_id
 where pp.group_id=g and pp.player_id=pid and pp.started_at<=service and pp.ended_at is null and m.status='active' and m.role in ('owner','admin','player');
 if not found then raise exception 'Active participation at service required' using errcode='23514';end if;
 select src.term_id,src.mode_event_id,src.billing_type into term.id,mode_event,term.billing_type from private.financial_mode_at(g,pid,period.id,service)src;
 if not found or term.billing_type is distinct from 'casual' then raise exception 'Applicable casual classification required'using errcode='23514';end if;
 select * into policy from public.group_pricing_policies where group_id=g and effective_from<=d and (effective_until is null or effective_until>d);
 if not found or (v_kind='monthly' and not policy.monthly_enabled) or (v_kind='casual' and not policy.casual_enabled) then raise exception 'Applicable explicit price required' using errcode='23514';end if;
 amount:=case when v_kind='monthly' then policy.monthly_amount_cents else policy.casual_amount_cents end;
 else
 select * into gp from private.guest_prices where group_id=g and effective_from<=d and (effective_until is null or effective_until>d);
 if not found then raise exception 'Explicit guest price required' using errcode='23514';end if;amount:=gp.amount_cents;
 end if;
 if v_kind<>'monthly' then
 due:=(payload->>'due')::date;
 if due is null or not isfinite(due) or due<today then raise exception 'Explicit nonpast due date required' using errcode='23514';end if;
 end if;
 insert into private.financial_obligations(group_id,player_id,kind,competence,match_id,member_attendance_id,guest_attendance_id,participation_period_id,term_id,mode_event_id,policy_id,guest_price_id,amount_cents,due_on,service_at,actor)
 values(g,pid,v_kind,case when v_kind='monthly' then d end,mid,case when v_kind='casual' then aid end,case when v_kind='guest' then aid end,case when v_kind<>'guest' then period.id end,case when v_kind<>'guest' then term.id end,case when v_kind<>'guest' then mode_event end,case when v_kind<>'guest' then policy.id end,case when v_kind='guest' then gp.id end,amount,due,service,u) returning id into rid;
 select * into ex from private.financial_exemptions where group_id=g and player_id=pid and private.financial_exemptions.kind=v_kind and participation_period_id is not distinct from (case when v_kind<>'guest' then period.id else null::uuid end)
 and starts_at<=service and (ends_at is null or ends_at>service) and (revoked_at is null or revoked_at>service) order by created_at desc limit 1;
 if found then insert into private.obligation_waivers(obligation_id,group_id,exemption_id,actor,note) values(rid,g,ex.id,u,'Total period exemption');end if;
 end if;
elsif op='exempt_period' then
 pid:=(payload->>'player')::uuid;v_kind:=payload->>'kind';service:=(payload->>'starts')::timestamptz;
 if service is null or not isfinite(service) or service<now_at then raise exception 'Future exemption required' using errcode='23514';end if;
 if v_kind='guest' then
 if not exists(select 1 from public.players where id=pid and origin_group_id=g and user_id is null and deleted_at is null) then raise exception 'Group guest required' using errcode='42501';end if;
 else
 select pp.id into scope from public.member_participation_periods pp join public.group_members m on m.id=pp.member_id where pp.group_id=g and pp.player_id=pid and pp.ended_at is null and m.status='active' and m.role in ('owner','admin','player');
 if not found then raise exception 'Active member required' using errcode='42501';end if;
 end if;
 insert into private.financial_exemptions(group_id,player_id,participation_period_id,kind,starts_at,ends_at,actor,note)
 values(g,pid,scope,v_kind,service,(payload->>'ends')::timestamptz,u,note) returning id into rid;
elsif op='revoke_exemption' then
 select * into ex from private.financial_exemptions where group_id=g and id=(payload->>'id')::uuid for update;
 if not found or ex.revoked_at is not null then raise exception 'Exemption unavailable' using errcode='42501';end if;
 update private.financial_exemptions set revoked_at=now_at,revoked_by=u where id=ex.id;rid:=ex.id;
elsif op='waive' then
 select * into ob from private.financial_obligations where group_id=g and id=(payload->>'id')::uuid;
 if not found then raise exception 'Obligation unavailable' using errcode='42501';end if;
 insert into private.obligation_waivers(obligation_id,group_id,actor,note) values(ob.id,g,u,note) on conflict(obligation_id) do nothing;
 rid:=ob.id;
end if;

-- An INSERT exclusion check or a target-row UPDATE can wait after the first clock check.
-- Revalidate after the write, before receipts/audit; raising here rolls the whole operation back.
if op in ('price','guest_price','close_price','close_guest_price') then
 now_at:=clock_timestamp();today:=(now_at at time zone zone)::date;
 if op in ('price','guest_price') then
  d:=(payload->>'from')::date;
  if d is null or not isfinite(d)or d<today then raise exception 'No past prices after lock wait'using errcode='23514';end if;
 else
  d:=(payload->>'until')::date;
  if d is null or not isfinite(d)or d<=today then raise exception 'Future closure required after lock wait'using errcode='23514';end if;
 end if;
end if;
result:=jsonb_build_object('id',rid);
insert into private.finance_receipts values(u,req,h,result);
insert into private.finance_audit(group_id,actor,operation,target,note) values(g,u,op,rid,note);
return result;
end$$;


create or replace function private.member_command_impl(p_operation text,p_group_id uuid,p_request_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 u uuid:=private.auth_user_id(); e text; r text; gid uuid:=p_group_id;
 inv public.group_invitations%rowtype; l private.member_join_links%rowtype;
 q private.member_join_requests%rowtype; receipt private.member_receipts%rowtype;
 h text; recipient text; mode text; rid uuid; mid uuid; pid uuid; result jsonb;
 stamp timestamptz:=clock_timestamp(); today date; scope uuid; last_try timestamptz;
begin
 if u is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>8192 then raise exception 'Invalid request' using errcode='22023'; end if;
 if p_operation not in ('data','create_invitation','create_link','revoke_invitation','revoke_link','preview','accept','request','review','billing','finish_delivery') then raise exception 'Unknown operation' using errcode='22023'; end if;
 if p_operation in ('preview','accept','request') then
  e:=private.member_verified_email();
  if e is null then raise exception 'Confirmed account required' using errcode='42501'; end if;
  h:=p_payload->>'token_hash';
  if h is null or h!~'^[0-9a-f]{64}$' then raise exception 'Invalid invitation' using errcode='22023'; end if;
  if p_payload->>'kind'='individual' then
   select * into inv from public.group_invitations where token_hash=h;
   if not found or inv.recipient_email is null or inv.recipient_email<>e then raise exception 'Invitation unavailable' using errcode='42501'; end if;
   gid:=inv.group_id;
  elsif p_payload->>'kind'='shared' and p_operation<>'accept' then
   select * into l from private.member_join_links where token_hash=h;
   if not found then raise exception 'Link unavailable' using errcode='42501'; end if;
   gid:=l.group_id;
  else raise exception 'Invalid invitation type' using errcode='22023'; end if;
 end if;
 -- Every mutating path shares tenant-first lock order and revalidates afterwards.
 perform 1 from public.groups where id=gid and deleted_at is null for update;
 if not found then raise exception 'Group unavailable' using errcode='42501'; end if;
 -- A waiter must not accept a token that expired while another transaction held the group.
 stamp:=clock_timestamp();
 r:=private.group_role(gid);
 select (stamp at time zone timezone)::date into today from public.groups where id=gid;
 if p_operation not in ('preview','accept','request','data') then perform private.require_manager(gid); end if;

 if p_operation='data' then
  if r is null or r not in ('owner','admin','player') then raise exception 'Group unavailable' using errcode='42501'; end if;
  select jsonb_build_object('role',r,'members',coalesce(jsonb_agg(jsonb_build_object(
   'id',m.id,'name',p.name,'nickname',p.nickname,'avatar',pr.avatar_url,'role',m.role,'status',m.status,
   'email',case when r in ('owner','admin') then c.verified_email end,
   'billing',case when r in ('owner','admin') or p.user_id=u then
    (select md.billing_type from private.financial_mode_at(gid,p.id,period.id,clock_timestamp())md) end,
   'periods',(select coalesce(jsonb_agg(jsonb_build_object('start',mp.started_at,'end',mp.ended_at) order by mp.started_at),'[]'::jsonb) from public.member_participation_periods mp where mp.member_id=m.id),
   'terms',case when r in ('owner','admin') or p.user_id=u then
    (select coalesce(jsonb_agg(jsonb_build_object('id',bt.id,'type',bt.billing_type,'from',bt.effective_from,'until',bt.effective_until,'period',bt.participation_period_id) order by bt.effective_from desc),'[]'::jsonb)
     from public.member_billing_terms bt where bt.group_id=gid and bt.player_id=p.id) ||
    (select coalesce(jsonb_agg(jsonb_build_object('id',ev.id,'type',ev.billing_type,'from',(ev.effective_at at time zone ev.timezone)::date,'until',null,'period',ev.participation_period_id,'revision',true,'effectiveLocal',to_char(ev.effective_at at time zone ev.timezone,'DD/MM/YYYY HH24:MI:SS'))order by ev.effective_at desc,ev.created_at desc),'[]'::jsonb)from private.financial_mode_events ev where ev.group_id=gid and ev.player_id=p.id) else '[]'::jsonb end
  ) order by p.name,m.id),'[]'::jsonb)) into result
  from public.group_members m join public.players p on p.id=m.player_id
  left join public.profiles pr on pr.id=p.user_id
  left join private.member_contacts c on c.group_id=m.group_id and c.member_id=m.id
  left join public.member_participation_periods period on period.member_id=m.id and period.ended_at is null
  where m.group_id=gid and m.role<>'guest' and (r in ('owner','admin') or m.status='active');
  if r in ('owner','admin') then
   result:=result||jsonb_build_object(
    'invitations',(select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'email',i.recipient_email,'expires',i.expires_at,'accepted',i.accepted_at,'revoked',i.revoked_at,
       'delivery',(select d.state from private.member_deliveries d where d.invitation_id=i.id)) order by i.created_at desc),'[]'::jsonb) from public.group_invitations i where i.group_id=gid and i.recipient_email is not null),
    'links',(select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'label',a.label,'max',a.max_uses,'used',a.uses_count,'revoked',a.revoked_at) order by a.created_at desc),'[]'::jsonb) from private.member_join_links a where a.group_id=gid),
    'requests',(select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,'email',a.verified_email,'state',case when a.state='pending' and a.created_at<stamp-interval '30 days' then 'expired' else a.state end,'created',a.created_at) order by a.created_at desc),'[]'::jsonb) from private.member_join_requests a where a.group_id=gid));
  end if;
  return result;
 end if;

 if p_operation in ('create_invitation','create_link') then
  if p_request_id is null then raise exception 'Idempotency required' using errcode='22023'; end if;
  -- Same actor across groups is serialized before looking up a receipt.
  perform pg_advisory_xact_lock(hashtextextended('member-request:'||u::text,0));
  h:=encode(sha256(convert_to(jsonb_build_object('op',p_operation,'group',gid,'payload',p_payload)::text,'UTF8')),'hex');
  select * into receipt from private.member_receipts where actor=u and request_id=p_request_id;
  if found then
   if receipt.payload_hash<>h then raise exception 'Request changed' using errcode='22023'; end if;
   return receipt.result;
  end if;
  if (p_payload->>'token_hash') is null or (p_payload->>'token_hash')!~'^[0-9a-f]{64}$' then raise exception 'Invalid token hash' using errcode='22023'; end if;
  if p_operation='create_invitation' then
   recipient:=lower(btrim(p_payload->>'email'));mode:=p_payload->>'delivery';
   if recipient is null or char_length(recipient)>254 or recipient!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or mode not in ('manual','automatic') or mode is null then raise exception 'Invalid recipient' using errcode='22023'; end if;
   if mode='automatic' then
    perform pg_advisory_xact_lock(hashtextextended('member-email:'||recipient,0));
    select last_reserved_at into last_try from private.member_email_budget where recipient_hash=encode(sha256(convert_to(recipient,'UTF8')),'hex') for update;
    if last_try is not null and last_try>stamp-interval '24 hours' then raise exception 'Automatic email limited to one attempt per 24 hours' using errcode='P4290'; end if;
    insert into private.member_email_budget(recipient_hash,last_reserved_at) values(encode(sha256(convert_to(recipient,'UTF8')),'hex'),stamp)
    on conflict(recipient_hash) do update set last_reserved_at=excluded.last_reserved_at;
   end if;
   update public.group_invitations set revoked_at=stamp,revocation_reason=case when expires_at<=stamp then 'expired' else 'rotated' end
    where group_id=gid and recipient_email=recipient and accepted_at is null and revoked_at is null;
   insert into public.group_invitations(group_id,token_hash,role,expires_at,max_uses,created_by,recipient_email)
    values(gid,p_payload->>'token_hash','player',stamp+interval '30 days',1,u,recipient) returning id into rid;
   if mode='automatic' then
    -- Explicit hard gate: no provider credentials/transport, never report delivered.
    insert into private.member_deliveries(group_id,invitation_id,state,finished_at,error_code)
     values(gid,rid,'blocked',stamp,'delivery_disabled');
   end if;
   result:=jsonb_build_object('id',rid,'delivery',case when mode='automatic' then 'blocked' else 'manual' end);
  else
   if char_length(btrim(coalesce(p_payload->>'label',''))) not between 1 and 80 then raise exception 'Invalid label' using errcode='22023'; end if;
   if p_payload->>'max_uses' is not null and ((p_payload->>'max_uses')!~'^[0-9]{1,8}$' or (p_payload->>'max_uses')::int<1) then raise exception 'Invalid limit' using errcode='22023'; end if;
   insert into private.member_join_links(group_id,token_hash,label,max_uses,created_by)
    values(gid,p_payload->>'token_hash',btrim(p_payload->>'label'),(p_payload->>'max_uses')::integer,u) returning id into rid;
   result:=jsonb_build_object('id',rid);
  end if;
  insert into private.member_receipts(actor,request_id,payload_hash,result) values(u,p_request_id,h,result);
 elsif p_operation in ('preview','accept') and inv.id is not null then
  select * into inv from public.group_invitations where id=inv.id for update;
  if inv.recipient_email<>e then raise exception 'Invitation unavailable' using errcode='42501'; end if;
  if inv.accepted_by is not null then
   if inv.accepted_by<>u then raise exception 'Invitation unavailable' using errcode='42501'; end if;
   if not exists(select 1 from public.group_members where id=inv.accepted_member_id and group_id=gid and status='active' and role in ('owner','admin','player')) then raise exception 'Return requires new invitation' using errcode='P4092'; end if;
   return jsonb_build_object('accepted',true,'member',inv.accepted_member_id);
  end if;
  if inv.revoked_at is not null or inv.expires_at<=stamp or inv.role<>'player' or inv.uses_count<>0 or inv.max_uses<>1 then raise exception 'Invitation unavailable' using errcode='42501'; end if;
  if p_operation='preview' then return jsonb_build_object('group',(select name from public.groups where id=gid),'kind','individual'); end if;
  perform private.ensure_my_identity_impl(left(coalesce(nullif(btrim(p_payload->>'name'),''),split_part(e,'@',1)),80));
  mid:=private.member_admit(gid,u,e,'individual');
  update public.group_invitations set accepted_by=u,accepted_at=stamp,accepted_member_id=mid,uses_count=1 where id=inv.id;
  result:=jsonb_build_object('accepted',true,'member',mid,'slug',(select slug from public.groups where id=gid));
 elsif p_operation in ('preview','request') and l.id is not null then
  select * into l from private.member_join_links where id=l.id for update;
  if l.revoked_at is not null or (l.max_uses is not null and l.uses_count>=l.max_uses) then raise exception 'Link unavailable' using errcode='42501'; end if;
  if p_operation='preview' then return jsonb_build_object('group',(select name from public.groups where id=gid),'kind','shared'); end if;
  if exists(select 1 from public.group_members m join public.players p on p.id=m.player_id where m.group_id=gid and p.user_id=u) then raise exception 'Existing members return by individual invitation' using errcode='P4092'; end if;
  perform private.ensure_my_identity_impl(left(coalesce(nullif(btrim(p_payload->>'name'),''),split_part(e,'@',1)),80));
  update private.member_join_requests set state='expired',reviewed_at=stamp where group_id=gid and applicant_id=u and state='pending' and created_at<stamp-interval '30 days';
  select id into rid from private.member_join_requests where group_id=gid and applicant_id=u and state='pending';
  if rid is null then
   insert into private.member_join_requests(group_id,link_id,applicant_id,verified_email,name)
    select gid,l.id,u,e,p.name from public.players p where p.user_id=u returning id into rid;
  end if;
  result:=jsonb_build_object('id',rid,'state','pending');
 elsif p_operation='review' then
  select * into q from private.member_join_requests where id=(p_payload->>'id')::uuid and group_id=gid for update;
  if not found or q.state<>'pending' then raise exception 'Request unavailable' using errcode='P4090'; end if;
  if q.created_at<stamp-interval '30 days' then raise exception 'Request expired' using errcode='P4090'; end if;
  if p_payload->>'decision'='approve' then
   select * into l from private.member_join_links where id=q.link_id for update;
   if l.revoked_at is not null or (l.max_uses is not null and l.uses_count>=l.max_uses) then raise exception 'Link unavailable' using errcode='42501'; end if;
   -- Confirmed email is captured by the applicant's authenticated request. No manager chooses identity.
   mid:=private.member_admit(gid,q.applicant_id,q.verified_email,'request');
   update private.member_join_links set uses_count=uses_count+1 where id=l.id;
   update private.member_join_requests set state='approved',member_id=mid,reviewed_by=u,reviewed_at=stamp where id=q.id;
  elsif p_payload->>'decision'='reject' then
   update private.member_join_requests set state='rejected',reviewed_by=u,reviewed_at=stamp where id=q.id;
  else raise exception 'Invalid decision' using errcode='22023'; end if;
  result:=jsonb_build_object('state',case when mid is null then 'rejected' else 'approved' end);
 elsif p_operation='revoke_invitation' then
  update public.group_invitations set revoked_at=coalesce(revoked_at,stamp),revocation_reason='revoked'
   where id=(p_payload->>'id')::uuid and group_id=gid and accepted_at is null returning id into rid;
  if rid is null then raise exception 'Invitation unavailable' using errcode='P4090'; end if;
  result:=jsonb_build_object('revoked',true);
 elsif p_operation='revoke_link' then
  update private.member_join_links set revoked_at=coalesce(revoked_at,stamp)
   where id=(p_payload->>'id')::uuid and group_id=gid returning id into rid;
  if rid is null then raise exception 'Link unavailable' using errcode='P4090'; end if;
  result:=jsonb_build_object('revoked',true);
 elsif p_operation='billing' then
  p_request_id:=coalesce(p_request_id,gen_random_uuid());
  if exists(select 1 from private.finance_receipts where actor=u and request=p_request_id)then return private.financial_operate('mode_set',gid,p_request_id,p_payload);end if;
  result:=private.financial_operate('mode_set',gid,p_request_id,p_payload);rid:=(result->>'id')::uuid;
 elsif p_operation='finish_delivery' then
  raise exception 'Email delivery disabled' using errcode='42501';
 else raise exception 'Invalid operation' using errcode='22023';
 end if;
 insert into private.member_intake_events(group_id,actor,operation,target_id) values(gid,u,p_operation,coalesce(rid,mid));
 return result;
end $$;

do $$declare f regprocedure;begin foreach f in array array[
 'private.financial_day(date,integer)'::regprocedure,
 'private.financial_cycle_plan(uuid,date)'::regprocedure,
 'private.financial_mode_at(uuid,uuid,uuid,timestamp with time zone)'::regprocedure,
 'private.financial_monthly_candidate(uuid,uuid,date)'::regprocedure,
 'private.financial_seal_cycle(uuid,date,uuid)'::regprocedure,
 'private.financial_monthly_guard()'::regprocedure,
 'private.finance_original_data(uuid,boolean,uuid,date,text,timestamp with time zone)'::regprocedure,
 'private.financial_operate(text,uuid,uuid,jsonb)'::regprocedure
]loop execute format('alter function %s owner to app_executor',f);execute format('revoke all on function %s from public,anon,authenticated,service_role',f);end loop;end$$;
-- Existing finance/member entrypoints, owners and grants are preserved. New helpers have no client grants.
