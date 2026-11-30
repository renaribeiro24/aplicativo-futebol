-- DRAFT, incomplete: not a versioned migration; do not apply.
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
 check(source<>target),check((ended_at is null)=(ended_by is null))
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
create table private.sport_receipts(actor uuid not null references auth.users(id) on delete restrict,request uuid not null,input_hash bytea not null,result jsonb not null,primary key(actor,request));
create table private.sport_audit(id uuid primary key default gen_random_uuid(),group_id uuid not null references public.groups(id) on delete restrict,match_id uuid,actor uuid not null references auth.users(id) on delete restrict,operation text not null,target uuid,note text,at timestamptz not null default clock_timestamp());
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
 events as(select private.sport_person(g,player_id) person,count(*) filter(where kind='goal') goals,count(*) filter(where kind='assist') assists,count(*) registered from latest where valid group by private.sport_person(g,player_id)),
 ids as(select person from parts union select person from events)
 select coalesce(jsonb_agg(jsonb_build_object('player',i.person,'name',p.name,'games',(select count(distinct x.match_id) from parts x join public.matches mt on mt.id=x.match_id where x.person=i.person and mt.status='completed'),'goals',coalesce(e.goals,0),'assists',coalesce(e.assists,0),'registered',coalesce(e.registered,0)) order by p.name),'[]'::jsonb)
 from ids i join public.players p on p.id=i.person left join events e on e.person=i.person
$$;
