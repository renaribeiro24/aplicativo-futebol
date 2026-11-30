-- Increment C: isolated validation only. A/B prerequisites; L optional.
do $$begin if to_regprocedure('public.member_command(text,uuid,uuid,jsonb)') is null then raise exception 'B required';end if;end$$;
create table private.sport_codes(player_id uuid primary key references public.players(id) on delete restrict,code uuid not null unique default gen_random_uuid());
create table private.occasional_attendance(
 id uuid primary key default gen_random_uuid(),group_id uuid not null,match_id uuid not null,
 player_id uuid not null references public.players(id) on delete restrict,status text not null check(status in ('confirmed','cancelled')),
 actor uuid not null references auth.users(id) on delete restrict,created_at timestamptz not null default clock_timestamp(),
 unique(match_id,player_id),unique(group_id,match_id,id),
 foreign key(group_id,match_id) references public.matches(group_id,id) on delete restrict
);
create index occasional_group on private.occasional_attendance(group_id,player_id);
create index occasional_actor on private.occasional_attendance(actor);
create table private.sport_invitations(
 id uuid primary key default gen_random_uuid(),group_id uuid not null,match_id uuid not null,
 target uuid not null references public.players(id) on delete restrict,state text not null default 'pending' check(state in ('pending','accepted','declined','revoked')),
 attendance_id uuid,actor uuid not null references auth.users(id) on delete restrict,created_at timestamptz not null default clock_timestamp(),
 foreign key(group_id,match_id) references public.matches(group_id,id) on delete restrict,
 foreign key(group_id,match_id,attendance_id) references private.occasional_attendance(group_id,match_id,id) on delete restrict,
 check((state='accepted')=(attendance_id is not null))
);
create unique index sport_pending_invite on private.sport_invitations(match_id,target) where state='pending';
create index sport_invite_target on private.sport_invitations(target);
create index sport_invite_scope on private.sport_invitations(group_id,match_id);
create index sport_invite_attendance on private.sport_invitations(group_id,match_id,attendance_id);
create index sport_invite_actor on private.sport_invitations(actor);
create table private.sport_identity_links(
 id uuid primary key default gen_random_uuid(),group_id uuid not null references public.groups(id) on delete restrict,
 source uuid not null references public.players(id) on delete restrict,target uuid not null references public.players(id) on delete restrict,
 actor uuid not null references auth.users(id) on delete restrict,note text not null check(char_length(btrim(note)) between 1 and 500),
 created_at timestamptz not null default clock_timestamp(),ended_at timestamptz,ended_by uuid references auth.users(id) on delete restrict,
 check(source<>target),check((ended_at is null)=(ended_by is null)),check(ended_at is null or ended_at>=created_at)
);
create unique index sport_one_link on private.sport_identity_links(group_id,source) where ended_at is null;
create index sport_link_target on private.sport_identity_links(target);
create index sport_link_source on private.sport_identity_links(source);
create index sport_link_actor on private.sport_identity_links(actor);
create index sport_link_ender on private.sport_identity_links(ended_by) where ended_by is not null;
create table private.sport_event_roots(
 id uuid primary key default gen_random_uuid(),group_id uuid not null,match_id uuid not null,
 foreign key(group_id,match_id) references public.matches(group_id,id) on delete restrict,unique(group_id,match_id,id)
);
create index sport_roots_scope on private.sport_event_roots(group_id,match_id);
create table private.sport_revisions(
 event_id uuid not null,version int not null check(version>0),group_id uuid not null,match_id uuid not null,
 player_id uuid not null references public.players(id) on delete restrict,kind text not null check(kind in ('goal','assist')),
 valid boolean not null,note text not null check(char_length(btrim(note)) between 1 and 500),
 actor uuid not null references auth.users(id) on delete restrict,created_at timestamptz not null default clock_timestamp(),
 primary key(event_id,version),foreign key(group_id,match_id,event_id) references private.sport_event_roots(group_id,match_id,id) on delete restrict
);
create index sport_revisions_scope on private.sport_revisions(group_id,match_id);
create index sport_revisions_player on private.sport_revisions(player_id);
create index sport_revisions_actor on private.sport_revisions(actor);
create index sport_revision_latest on private.sport_revisions(group_id,event_id,version desc) include(player_id,kind,valid);
create table private.sport_receipts(actor uuid not null references auth.users(id) on delete restrict,request uuid not null,input_hash bytea not null,result jsonb not null,primary key(actor,request));
create table private.sport_audit(id uuid primary key default gen_random_uuid(),group_id uuid not null references public.groups(id) on delete restrict,match_id uuid,actor uuid not null references auth.users(id) on delete restrict,operation text not null,target uuid,note text,at timestamptz not null default clock_timestamp());
alter table private.sport_audit add constraint sport_audit_match_scope foreign key(group_id,match_id) references public.matches(group_id,id) on delete restrict;
create index sport_audit_group on private.sport_audit(group_id,at);
create index sport_audit_actor on private.sport_audit(actor);
do $$declare t text;begin foreach t in array array['sport_codes','occasional_attendance','sport_invitations','sport_identity_links','sport_event_roots','sport_revisions','sport_receipts','sport_audit'] loop
 execute format('alter table private.%I enable row level security',t);execute format('alter table private.%I owner to app_executor',t);execute format('revoke all on private.%I from public,anon,authenticated,service_role',t);end loop;end$$;
create function private.sport_person(g uuid,p uuid) returns uuid language sql stable set search_path='' as $$
 select coalesce((select target from private.sport_identity_links where group_id=g and source=p and ended_at is null),p)
$$;
create function private.sport_present(g uuid,m uuid,p uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from private.occasional_attendance where group_id=g and match_id=m and player_id=p and status='confirmed')
 or exists(select 1 from public.match_attendance where group_id=g and match_id=m and player_id=p and status='confirmed')
$$;
create function private.sport_seat(g uuid,m uuid,p uuid,u uuid) returns uuid language plpgsql set search_path='' as $$
declare cap int;rid uuid;begin
 select capacity into cap from public.matches where id=m and group_id=g and status='scheduled' and deleted_at is null;
 if cap is null then raise exception 'Match unavailable' using errcode='23514';end if;
 if exists(select 1 from private.occasional_attendance where match_id=m and status='confirmed' and private.sport_person(g,player_id)=private.sport_person(g,p))
 or exists(select 1 from public.match_attendance where match_id=m and status='confirmed' and private.sport_person(g,player_id)=private.sport_person(g,p)) then raise exception 'Already participating' using errcode='23505';end if;
 if (select count(*) from private.occasional_attendance where match_id=m and status='confirmed')+(select count(*) from public.match_attendance where match_id=m and status='confirmed')>=cap then raise exception 'No seats' using errcode='23514';end if;
 insert into private.occasional_attendance(group_id,match_id,player_id,status,actor) values(g,m,p,'confirmed',u)
 on conflict(match_id,player_id) do update set status='confirmed' returning id into rid;return rid;
end$$;
create function private.sport_totals(g uuid) returns jsonb language sql stable set search_path='' as $$
 with parts as(
 select match_id,private.sport_person(g,player_id) person from private.occasional_attendance where group_id=g and status='confirmed'
 union select match_id,private.sport_person(g,player_id) from public.match_attendance where group_id=g and status='confirmed'
 ), latest as(select distinct on(event_id) * from private.sport_revisions where group_id=g order by event_id,version desc),
 events as(select private.sport_person(g,player_id) person,count(*) filter(where kind='goal') goals,count(*) filter(where kind='assist') assists,count(*) registered from latest e join public.matches mt on mt.id=e.match_id where e.valid and mt.status='completed' group by private.sport_person(g,player_id)),
 ids as(select person from parts union select person from events)
 select coalesce(jsonb_agg(jsonb_build_object('player',i.person,'name',p.name,'games',(select count(distinct x.match_id) from parts x join public.matches mt on mt.id=x.match_id where x.person=i.person and mt.status='completed'),'goals',coalesce(e.goals,0),'assists',coalesce(e.assists,0),'registered',coalesce(e.registered,0)) order by p.name),'[]'::jsonb)
 from ids i join public.players p on p.id=i.person left join events e on e.person=i.person
$$;

create function private.sport_command_impl(op text,g uuid,m uuid,req uuid,payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=private.auth_user_id();me uuid;manager boolean;actor_role text;game public.matches%rowtype;
 inv private.sport_invitations%rowtype;rc private.sport_receipts%rowtype;h bytea;pid uuid;dest uuid;rid uuid;eid uuid;v int;oldlink uuid;note text;result jsonb;
begin
 if u is null then raise exception 'Authentication required' using errcode='42501';end if;
 if payload is null or jsonb_typeof(payload)<>'object' or octet_length(payload::text)>8192 or op is null or op not in ('code','create_code','inbox','matches','data','history','quick','invite','accept','decline','revoke','cancel','restore','complete','event','correct','link','unlink') then raise exception 'Invalid command' using errcode='22023';end if;
 select id into me from public.players where user_id=u and deleted_at is null;
 if op in ('code','create_code') then
  if private.member_verified_email() is null then raise exception 'Confirmed account required' using errcode='42501';end if;
  if op='create_code' then me:=private.ensure_my_identity_impl('Jogador');insert into private.sport_codes(player_id) values(me) on conflict do nothing;end if;
  return jsonb_build_object('code',(select code from private.sport_codes where player_id=me));
 end if;
 if op='inbox' then return jsonb_build_object('invitations',(select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'title',mt.title,'starts',mt.starts_at,'ends',mt.ends_at,'group',gr.name,'timezone',gr.timezone,'state',i.state,'status',mt.status,'participation',a.status,'venue',case when i.state='accepted' then v.name end,'address',case when i.state='accepted' then v.address end) order by i.created_at desc),'[]'::jsonb)
 from private.sport_invitations i join public.matches mt on mt.id=i.match_id join public.groups gr on gr.id=i.group_id left join public.venues v on v.id=mt.venue_id left join private.occasional_attendance a on a.id=i.attendance_id where i.target=me));end if;
 if op in ('accept','decline') then
  select * into inv from private.sport_invitations where id=(payload->>'id')::uuid and target=me;
  if not found or private.member_verified_email() is null then raise exception 'Invitation unavailable' using errcode='42501';end if;
  if (g is not null and g<>inv.group_id) or (m is not null and m<>inv.match_id) then raise exception 'Wrong scope' using errcode='42501';end if;
  g:=inv.group_id;m:=inv.match_id;
 end if;
 -- Match before tenant. Group-only identity operations never acquire match locks later.
 if m is not null then select * into game from public.matches where id=m and group_id=g and deleted_at is null for update;
  if not found then raise exception 'Match unavailable' using errcode='42501';end if;end if;
 perform 1 from public.groups where id=g and deleted_at is null for update;
 if not found then raise exception 'Group unavailable' using errcode='42501';end if;
 actor_role:=private.group_role(g);manager:=coalesce(actor_role in ('owner','admin'),false);
 if op not in ('accept','decline') and (actor_role is null or actor_role not in ('owner','admin','player')) then raise exception 'Group unavailable' using errcode='42501';end if;
 if op not in ('accept','decline','matches','data') and not manager then raise exception 'Manager required' using errcode='42501';end if;
 if op in ('accept','decline') and exists(select 1 from public.group_members gm where gm.group_id=g and gm.player_id=me and gm.role<>'guest') then raise exception 'Use permanent member flow' using errcode='42501';end if;
 if op='matches' then return jsonb_build_object('manager',manager,'matches',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title,'starts',starts_at,'status',status) order by starts_at desc),'[]'::jsonb) from public.matches where group_id=g and deleted_at is null));end if;
 if op='history' then return jsonb_build_object('stats',private.sport_totals(g),'guests',(select coalesce(jsonb_agg(jsonb_build_object('player',p.id,'name',p.name,'link',l.id,'targetName',t.name,'participations',(select coalesce(jsonb_agg(jsonb_build_object('title',mt.title,'starts',mt.starts_at,'status',x.status) order by mt.starts_at desc),'[]'::jsonb) from (select match_id,status from private.occasional_attendance where group_id=g and player_id=p.id union select match_id,status from public.match_attendance where group_id=g and player_id=p.id)x join public.matches mt on mt.id=x.match_id),'history',(select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'targetName',xp.name,'at',x.created_at,'until',x.ended_at,'note',x.note,'actor',a.name) order by x.created_at desc),'[]'::jsonb) from private.sport_identity_links x join public.players xp on xp.id=x.target left join public.players a on a.user_id=x.actor where x.group_id=g and x.source=p.id)) order by p.name),'[]'::jsonb)
 from public.players p left join private.sport_identity_links l on l.group_id=g and l.source=p.id and l.ended_at is null left join public.players t on t.id=l.target where p.origin_group_id=g and p.user_id is null));end if;
 if op='data' then
  if m is null then raise exception 'Match required' using errcode='22023';end if;
  result:=jsonb_build_object('manager',manager,'title',game.title,'starts',game.starts_at,'status',game.status,'capacity',game.capacity,'stats',private.sport_totals(g),
   'participants',(select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'player',x.player_id,'name',p.name,'kind',x.kind,'status',x.status) order by p.name),'[]'::jsonb) from(
   select id,player_id,status,'guest'::text kind from private.occasional_attendance where match_id=m union all select id,player_id,status,'member'::text from public.match_attendance where match_id=m)x join public.players p on p.id=x.player_id));
  if manager then result:=result||jsonb_build_object('invitations',(select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'name',p.name,'state',i.state) order by i.created_at desc),'[]'::jsonb) from private.sport_invitations i join public.players p on p.id=i.target where i.match_id=m),
   'events',(select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'revisions',(select jsonb_agg(jsonb_build_object('version',r.version,'player',r.player_id,'name',p.name,'kind',r.kind,'valid',r.valid,'note',r.note,'at',r.created_at,'actor',a.name) order by r.version desc) from private.sport_revisions r join public.players p on p.id=r.player_id left join public.players a on a.user_id=r.actor where r.event_id=e.id)) order by e.id),'[]'::jsonb) from private.sport_event_roots e where e.match_id=m));end if;return result;
 end if;
 if req is null then raise exception 'Idempotency required' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('sport:'||u::text,0));
 h:=sha256(convert_to(jsonb_build_array(op,g,m,payload)::text,'UTF8'));
 select * into rc from private.sport_receipts where actor=u and request=req;
 if found then if rc.input_hash<>h then raise exception 'Request changed' using errcode='22023';end if;return rc.result;end if;
 note:=btrim(payload->>'note');
 if op not in ('link','unlink') and m is null then raise exception 'Match required' using errcode='22023';end if;
 if op='quick' then
  pid:=(payload->>'player')::uuid;
  if pid is null then
   if char_length(btrim(coalesce(payload->>'name',''))) not between 1 and 100 then raise exception 'Name required' using errcode='23514';end if;
   insert into public.players(user_id,origin_group_id,name,created_by) values(null,g,btrim(payload->>'name'),u) returning id into pid;
  elsif not exists(select 1 from public.players where id=pid and origin_group_id=g and user_id is null and deleted_at is null) then raise exception 'Guest unavailable' using errcode='42501';end if;
  rid:=private.sport_seat(g,m,pid,u);result:=jsonb_build_object('id',rid,'player',pid);
 elsif op='invite' then
  select p.id into dest from private.sport_codes c join public.players p on p.id=c.player_id where c.code=(payload->>'code')::uuid and p.deleted_at is null and p.user_id is not null;
  if dest is null or exists(select 1 from public.group_members gm where gm.group_id=g and gm.player_id=dest and gm.role<>'guest') then raise exception 'Use permanent member flow or check account code' using errcode='42501';end if;
  if game.status<>'scheduled' then raise exception 'Match unavailable' using errcode='23514';end if;
  if private.sport_present(g,m,dest) then raise exception 'Already participating' using errcode='23505';end if;
  insert into private.sport_invitations(group_id,match_id,target,actor) values(g,m,dest,u) returning id into rid;result:=jsonb_build_object('id',rid,'state','pending');
 elsif op in ('accept','decline') then
  select * into inv from private.sport_invitations where id=inv.id and target=me for update;
  if inv.state<>'pending' then raise exception 'Invitation processed' using errcode='P4090';end if;
  if exists(select 1 from public.group_members gm where gm.group_id=g and gm.player_id=me and gm.role<>'guest') then raise exception 'Use permanent member flow' using errcode='42501';end if;
  if op='accept' then rid:=private.sport_seat(g,m,me,u);update private.sport_invitations set state='accepted',attendance_id=rid where id=inv.id;
  else rid:=inv.id;update private.sport_invitations set state='declined' where id=inv.id;end if;
  result:=jsonb_build_object('state',case when op='accept' then 'accepted' else 'declined' end);
 elsif op='revoke' then
  update private.sport_invitations set state='revoked' where id=(payload->>'id')::uuid and match_id=m and state='pending' returning id into rid;
  if rid is null then raise exception 'Invitation unavailable' using errcode='P4090';end if;result:=jsonb_build_object('revoked',true);
 elsif op='cancel' then
  select player_id into pid from private.occasional_attendance where id=(payload->>'id')::uuid and match_id=m;
  if exists(select 1 from (select distinct on(event_id) * from private.sport_revisions where match_id=m order by event_id,version desc) e where e.player_id=pid and e.valid) then raise exception 'Correct registered events before cancellation' using errcode='23514';end if;
  if coalesce(char_length(note),0) not between 1 and 500 then raise exception 'Audit note required' using errcode='23514';end if;
  update private.occasional_attendance set status='cancelled' where id=(payload->>'id')::uuid and match_id=m returning id into rid;
  if rid is null then raise exception 'Participation unavailable' using errcode='42501';end if;result:=jsonb_build_object('cancelled',true);
 elsif op='restore' then
  if coalesce(char_length(note),0) not between 1 and 500 or game.status not in ('scheduled','completed') then raise exception 'Audit note and available match required' using errcode='23514';end if;
  select player_id into pid from private.occasional_attendance where id=(payload->>'id')::uuid and match_id=m and status='cancelled' for update;
  if not found then raise exception 'Cancelled participation unavailable' using errcode='P4090';end if;
  if game.status='scheduled' and exists(select 1 from public.group_members gm where gm.group_id=g and gm.player_id=pid and gm.role<>'guest') then raise exception 'Use permanent member flow' using errcode='42501';end if;
  if exists(select 1 from private.occasional_attendance x where x.match_id=m and x.status='confirmed' and private.sport_person(g,x.player_id)=private.sport_person(g,pid)) or exists(select 1 from public.match_attendance x where x.match_id=m and x.status='confirmed' and private.sport_person(g,x.player_id)=private.sport_person(g,pid)) then raise exception 'Already participating' using errcode='23505';end if;
  if (select count(*) from private.occasional_attendance where match_id=m and status='confirmed')+(select count(*) from public.match_attendance where match_id=m and status='confirmed')>=game.capacity then raise exception 'No seats' using errcode='23514';end if;
  update private.occasional_attendance set status='confirmed' where id=(payload->>'id')::uuid returning id into rid;result:=jsonb_build_object('restored',true);
 elsif op='complete' then
  if game.status<>'scheduled' then raise exception 'Match unavailable' using errcode='23514';end if;
  update public.matches set status='completed' where id=m;rid:=m;result:=jsonb_build_object('completed',true);
 elsif op in ('event','correct') then
  pid:=(payload->>'player')::uuid;
  if game.status<>'completed' or payload->>'kind' is null or payload->>'kind' not in ('goal','assist') or coalesce(char_length(note),0) not between 1 and 500 then raise exception 'Completed match and valid event required' using errcode='23514';end if;
  if not private.sport_present(g,m,pid) then raise exception 'Participant unavailable' using errcode='23514';end if;
  if op='event' then insert into private.sport_event_roots(group_id,match_id) values(g,m) returning id into eid;v:=1;
  else
   select id into eid from private.sport_event_roots where id=(payload->>'id')::uuid and match_id=m for update;
   if not found then raise exception 'Event unavailable' using errcode='42501';end if;
   select max(version) into v from private.sport_revisions where event_id=eid;
   if (payload->>'version')::int is distinct from v then raise exception 'Event changed' using errcode='P4090';end if;v:=v+1;
  end if;
  insert into private.sport_revisions(event_id,version,group_id,match_id,player_id,kind,valid,note,actor) values(eid,v,g,m,pid,payload->>'kind',case when op='event' then true else coalesce((payload->>'valid')::boolean,false) end,note,u);
  rid:=eid;result:=jsonb_build_object('id',eid,'version',v);
 elsif op in ('link','unlink') then
  pid:=(payload->>'player')::uuid;
  if coalesce(char_length(note),0) not between 1 and 500 or not exists(select 1 from public.players where id=pid and origin_group_id=g and user_id is null) then raise exception 'Source unavailable' using errcode='42501';end if;
  select id into oldlink from private.sport_identity_links where group_id=g and source=pid and ended_at is null for update;
  if oldlink is distinct from (payload->>'expected')::uuid then raise exception 'Link changed' using errcode='P4090';end if;
  if op='link' then
   select p.id into dest from private.sport_codes c join public.players p on p.id=c.player_id where c.code=(payload->>'code')::uuid and p.user_id is not null and p.deleted_at is null;
   if dest is null then raise exception 'Destination unavailable' using errcode='42501';end if;
   if exists(with participation_rows as(select match_id,player_id from private.occasional_attendance where group_id=g and status='confirmed' union select match_id,player_id from public.match_attendance where group_id=g and status='confirmed')
    select 1 from participation_rows a join participation_rows b on a.match_id=b.match_id where a.player_id=pid and b.player_id<>pid and private.sport_person(g,b.player_id)=dest) then raise exception 'Conflicting participation' using errcode='23505';end if;
   if exists(select 1 from private.sport_identity_links where id=oldlink and target=dest) then raise exception 'Already linked' using errcode='23505';end if;
  elsif oldlink is null then raise exception 'Link unavailable' using errcode='P4090';end if;
  update private.sport_identity_links set ended_at=clock_timestamp(),ended_by=u where id=oldlink;
  if op='link' then insert into private.sport_identity_links(group_id,source,target,actor,note) values(g,pid,dest,u,note) returning id into rid;else rid:=oldlink;end if;
  result:=jsonb_build_object('id',rid,'linked',op='link');
 end if;
 insert into private.sport_audit(group_id,match_id,actor,operation,target,note) values(g,m,u,op,rid,note);
 insert into private.sport_receipts(actor,request,input_hash,result) values(u,req,h,result);return result;
end$$;
create function public.sport_command(p_operation text,p_group_id uuid default null,p_match_id uuid default null,p_request_id uuid default null,p_payload jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$
 select private.sport_command_impl(p_operation,p_group_id,p_match_id,p_request_id,p_payload)
$$;
alter function private.sport_command_impl(text,uuid,uuid,uuid,jsonb) owner to app_executor;
revoke all on function private.sport_command_impl(text,uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function private.sport_command_impl(text,uuid,uuid,uuid,jsonb) to authenticated;
revoke all on function public.sport_command(text,uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.sport_command(text,uuid,uuid,uuid,jsonb) to authenticated;
do $$declare f regprocedure;begin foreach f in array array['private.sport_person(uuid,uuid)'::regprocedure,'private.sport_present(uuid,uuid,uuid)'::regprocedure,'private.sport_seat(uuid,uuid,uuid,uuid)'::regprocedure,'private.sport_totals(uuid)'::regprocedure] loop execute format('alter function %s owner to app_executor',f);execute format('revoke all on function %s from public,anon,authenticated,service_role',f);end loop;end$$;
create or replace function private.add_guest_impl(p_group_id uuid,p_name text,p_nickname text) returns uuid language plpgsql security definer set search_path='' as $$begin
 perform private.require_manager(p_group_id);raise exception 'Use match-scoped guests' using errcode='42501';end$$;
create or replace function private.validate_attendance() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_match public.matches%rowtype; v_role text; v_eligible boolean;
begin
  -- Lock order is match, then group, also used by match UPDATE's row trigger.
  select * into v_match from public.matches where id=new.match_id for update;
  if not found or v_match.group_id is distinct from new.group_id then
    raise exception 'Partida de outro grupo ou inexistente' using errcode='23503';
  end if;
  perform 1 from public.groups where id=new.group_id and deleted_at is null for update;
  v_role := private.group_role(new.group_id);
  if v_role is null or v_role not in ('owner','admin','player') or (v_role not in ('owner','admin') and new.player_id is distinct from private.current_player_id()) then
    raise exception 'Permissão insuficiente para registrar presença' using errcode='42501';
  end if;
  select exists (select 1 from public.group_members m join public.players p on p.id=m.player_id
    where m.group_id=new.group_id and m.player_id=new.player_id and m.status='active' and m.role in ('owner','admin','player') and p.deleted_at is null)
    into v_eligible;
  if (tg_op='INSERT' or new.status in ('confirmed','waitlisted')) and not v_eligible then
    raise exception 'Jogador sem vínculo elegível' using errcode='23514';
  end if;
  if v_match.status <> 'scheduled' or v_match.deleted_at is not null then
    raise exception 'Partida indisponível para inscrições' using errcode='23514';
  end if;
  if new.status='confirmed' and exists(select 1 from private.occasional_attendance x where x.match_id=new.match_id and x.status='confirmed' and private.sport_person(new.group_id,x.player_id)=private.sport_person(new.group_id,new.player_id)) then raise exception 'Already participating' using errcode='23505';end if;
  if new.status='confirmed' and (select count(*) from public.match_attendance
    where match_id=new.match_id and status='confirmed' and id<>new.id)+(select count(*) from private.occasional_attendance where match_id=new.match_id and status='confirmed') >= v_match.capacity then
    raise exception 'Sem vagas: use lista de espera' using errcode='23514';
  end if;
  return new;
end $$;
create or replace function private.validate_match() returns trigger
language plpgsql security definer set search_path = '' as $$ begin
  perform private.require_manager(new.group_id);
  if new.venue_id is not null and not exists (
    select 1 from public.venues where id=new.venue_id and group_id=new.group_id and deleted_at is null
  ) then raise exception 'Local não pertence ao grupo ou foi arquivado' using errcode='23503'; end if;
  if new.capacity < (select count(*) from public.match_attendance where match_id=new.id and status='confirmed')+(select count(*) from private.occasional_attendance where match_id=new.id and status='confirmed') then
    raise exception 'Capacidade menor que o total confirmado' using errcode='23514';
  end if;
  return new;
end $$;
