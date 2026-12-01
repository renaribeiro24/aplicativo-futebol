-- D6: received extra revenue is independent of every obligation and payment.
create table private.extra_revenues(
 id uuid primary key default gen_random_uuid(),group_id uuid not null references public.groups(id) on delete restrict,
 description text not null check(char_length(btrim(description)) between 1 and 160),
 amount_cents integer not null check(amount_cents>0),
 received_on date not null check(isfinite(received_on)),
 category text not null check(category in ('contribution','sponsorship','donation','event','other')),
 note text check(char_length(note)<=500),player_id uuid,
 actor uuid not null references auth.users(id) on delete restrict,created_at timestamptz not null default clock_timestamp(),
 foreign key(group_id,player_id) references public.group_members(group_id,player_id) on delete restrict
);
create index extra_revenues_period on private.extra_revenues(group_id,received_on desc,id);
create index extra_revenues_category on private.extra_revenues(group_id,category,received_on desc,id);
create index extra_revenues_player on private.extra_revenues(group_id,player_id) where player_id is not null;
create index extra_revenues_actor on private.extra_revenues(actor);
alter table private.extra_revenues enable row level security;
alter table private.extra_revenues owner to app_executor;
revoke all on private.extra_revenues from public,anon,authenticated,service_role;
create trigger extra_revenues_immutable before update or delete on private.extra_revenues for each row execute function private.guard_finance_append_only();
create function private.extra_revenue_command(op text,g uuid,req uuid,payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=private.auth_user_id();r text;zone text;today date;rid uuid;pid uuid;amount integer;received date;description text;cat text;note text;h bytea;rc private.finance_receipts%rowtype;result jsonb;d1 date;d2 date;offset_n integer;limit_n integer;
begin
 if u is null then raise exception 'Authentication required' using errcode='42501';end if;
 if op not in ('revenue_create','revenues') or op is null then raise exception 'Invalid revenue operation'using errcode='22023';end if;
 if payload is null or jsonb_typeof(payload)<>'object' or octet_length(payload::text)>8192 then raise exception 'Invalid revenue input' using errcode='22023';end if;
 select timezone into zone from public.groups where id=g and deleted_at is null for update;
 if not found then raise exception 'Group unavailable' using errcode='42501';end if;
 r:=private.group_role(g);if r is null or r not in ('owner','admin') then raise exception 'Manager required' using errcode='42501';end if;
 today:=(clock_timestamp()at time zone zone)::date;
 if op='revenues' then
  d1:=(payload->>'from')::date;d2:=(payload->>'until')::date;cat:=nullif(payload->>'category','');
  offset_n:=coalesce((payload->>'offset')::integer,0);limit_n:=coalesce((payload->>'limit')::integer,50);
  if d1 is null or d2 is null or not isfinite(d1) or not isfinite(d2) or d2<d1 or offset_n not between 0 and 1000000 or limit_n not between 1 and 100 or(cat is not null and cat not in ('contribution','sponsorship','donation','event','other')) then raise exception 'Invalid revenue filters' using errcode='23514';end if;
  return jsonb_build_object('from',d1,'until',d2,'category',cat,'offset',offset_n,'limit',limit_n,
   'total_cents',(select coalesce(sum(x.amount_cents),0)::text from private.extra_revenues x where x.group_id=g and x.received_on between d1 and d2 and(cat is null or x.category=cat)),
   'has_more',(select count(*)>limit_n from(select 1 from private.extra_revenues x where x.group_id=g and x.received_on between d1 and d2 and(cat is null or x.category=cat) order by x.received_on desc,x.id offset offset_n limit limit_n+1)a),
   'entries',(select coalesce(jsonb_agg(a),'[]'::jsonb) from(
    select x.id,x.description,x.amount_cents,x.received_on,x.category,x.note,x.created_at,p.name as player,a.name as actor
    from private.extra_revenues x left join public.players p on p.id=x.player_id left join public.players a on a.user_id=x.actor
    where x.group_id=g and x.received_on between d1 and d2 and(cat is null or x.category=cat)
    order by x.received_on desc,x.id offset offset_n limit limit_n
   )a));
 end if;
 if req is null then raise exception 'Request required' using errcode='22023';end if;
 if exists(select 1 from jsonb_object_keys(payload)k where k not in ('description','amount','received','category','note','player')) then raise exception 'Unexpected revenue field' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('finance:'||u::text,0));
 h:=sha256(convert_to(jsonb_build_array(op,g,payload)::text,'UTF8'));
 select * into rc from private.finance_receipts where actor=u and request=req;
 if found then if rc.input_hash<>h then raise exception 'Request changed' using errcode='22023';end if;return rc.result;end if;
 today:=(clock_timestamp()at time zone zone)::date;
 description:=btrim(payload->>'description');amount:=(payload->>'amount')::integer;received:=(payload->>'received')::date;cat:=payload->>'category';note:=nullif(btrim(payload->>'note'),'');pid:=(payload->>'player')::uuid;
 if received is null or not isfinite(received) or received>today then raise exception 'Actual nonfuture receipt date required' using errcode='23514';end if;
 if pid is not null and not exists(select 1 from public.group_members m join public.players p on p.id=m.player_id where m.group_id=g and m.player_id=pid and m.role in ('owner','admin','player') and p.deleted_at is null) then raise exception 'Group player required' using errcode='42501';end if;
 insert into private.extra_revenues(group_id,description,amount_cents,received_on,category,note,player_id,actor)
 values(g,description,amount,received,cat,note,pid,u) returning id into rid;
 result:=jsonb_build_object('id',rid);
 insert into private.finance_receipts values(u,req,h,result);
 insert into private.finance_audit(group_id,actor,operation,target,note)values(g,u,op,rid,note);
 return result;
end$$;
alter function private.extra_revenue_command(text,uuid,uuid,jsonb) owner to app_executor;
revoke all on function private.extra_revenue_command(text,uuid,uuid,jsonb) from public,anon,authenticated,service_role;

create or replace function private.finance_command_impl(op text,g uuid,req uuid,payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=private.auth_user_id();me uuid;actor_role text;manager boolean;zone text;today date;now_at timestamptz;d date;until_d date;mid uuid;
game public.matches%rowtype;period public.member_participation_periods%rowtype;term public.member_billing_terms%rowtype;
policy public.group_pricing_policies%rowtype;gp private.guest_prices%rowtype;ob private.financial_obligations%rowtype;ex private.financial_exemptions%rowtype;
rec private.finance_receipts%rowtype;h bytea;result jsonb;pid uuid;rid uuid;aid uuid;v_kind text;mode_event uuid;amount integer;legacy_due smallint;due date;service timestamptz;note text;scope uuid;
begin
if u is null then raise exception 'Authentication required' using errcode='42501';end if;
if op in ('revenue_create','revenues')then return private.extra_revenue_command(op,g,req,payload);end if;
if op='data'then return private.financial_operate(op,g,req,payload)||jsonb_build_object('revenuesReady',true);end if;
if op in ('cycle_set','cycle_close','mode_set','issue_monthly')then return private.financial_operate(op,g,req,payload);end if;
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

