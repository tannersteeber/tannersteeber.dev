-- Replay transport rollout is independent of currency and competitive activation.
-- Existing migrations and historical practice/golf records remain intact.
alter table public.arcade_games add column replay_enabled boolean not null default false;
alter table public.arcade_sessions
  add column verification_level text not null default 'recognized'
    check (verification_level in ('recognized','server-simulated-decisions','deterministic-input-replay')),
  add column rules_settings jsonb not null default '{}',
  add column clock_running boolean not null default false,
  add column clock_budget numeric(20,9) not null default 0 check (clock_budget between 0 and 15),
  add column clock_anchor_at timestamptz not null default now(),
  add column last_checkpoint_at timestamptz not null default now(),
  add column finished_at timestamptz,
  add column finish_reason text;
update public.arcade_sessions set verification_level='server-simulated-decisions'
where validator_version='golf-v1';

-- This compact per-run record outlives raw evidence and session retention.
-- No FK to arcade_sessions: maintenance must not erase permanent run summaries.
create table public.arcade_run_results (
  session_id uuid primary key,
  user_id uuid not null references public.arcade_profiles on delete cascade,
  game_id text not null references public.arcade_games,
  validator_version text not null,
  verification_level text not null,
  status text not null check (status in ('active','completed','abandoned','interrupted','invalid')),
  rules_profile jsonb not null,
  totals jsonb not null check (jsonb_typeof(totals)='object' and octet_length(totals::text)<=8192),
  source_revision integer not null check (source_revision>=0),
  started_at timestamptz not null,
  updated_at timestamptz not null default now(),
  finished_at timestamptz,
  finish_reason text
);
alter table public.arcade_run_results enable row level security;
revoke all on public.arcade_run_results from public,anon,authenticated;
grant select on public.arcade_run_results to authenticated,service_role;
create policy owner_read on public.arcade_run_results for select to authenticated
using (user_id=(select auth.uid()));
create index arcade_run_results_owner_time on public.arcade_run_results(user_id,started_at desc);
create index arcade_run_results_game on public.arcade_run_results(game_id);

-- One active driving clock per account. This is a simulation-time lease, not proof of attention.
create table arcade_private.driving_leases (
  user_id uuid primary key references public.arcade_profiles on delete cascade,
  session_id uuid references public.arcade_sessions on delete set null,
  expires_at timestamptz not null
);
alter table arcade_private.driving_leases enable row level security;
revoke all on arcade_private.driving_leases from public,anon,authenticated;
create index arcade_driving_lease_session on arcade_private.driving_leases(session_id);

alter table public.arcade_stat_definitions add column unit text not null default 'count'
  check (unit in ('count','distance','seconds','multiplier','points'));
update public.arcade_stat_definitions set label='Distance driven (mi)',unit='distance'
where game_id in ('cruise','cutup') and stat='distance';
update public.arcade_stat_definitions set unit='seconds' where stat='seconds';
update public.arcade_stat_definitions set label='Longest combo' where game_id='cutup' and stat='combo';
insert into public.arcade_stat_definitions(game_id,stat,label,aggregation,unit) values
 ('arcade','verified_sessions','Verified sessions completed','sum','count'),
 ('arcade','verified_seconds','Verified gameplay time','sum','seconds'),
 ('cruise','pistons','Pistons collected','sum','count'),
 ('cruise','rotors','Brake rotors collected','sum','count'),
 ('cruise','game_points','Lifetime Cruise score','sum','points'),
 ('cruise','longest_distance','Longest completed drive (mi)','max','distance'),
 ('cutup','close_passes','Close passes (excluding near misses)','sum','count'),
 ('cutup','near_misses','Near misses','sum','count'),
 ('cutup','max_multiplier','Highest actual multiplier','max','multiplier'),
 ('cutup','longest_distance','Longest completed run (mi)','max','distance'),
 ('cutup','longest_seconds','Longest survival time','max','seconds'),
 ('cutup','most_passes','Most qualifying passes in a run','max','count');

create function public.arcade_capabilities() returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 perform arcade_private.require_player();
 return jsonb_build_object('driving_version','driving-replay-v1','driving',
   (select jsonb_object_agg(id,enabled and replay_enabled) from public.arcade_games
    where id in ('cruise','cutup')));
end $$;
revoke all on function public.arcade_capabilities() from public,anon,authenticated;
grant execute on function public.arcade_capabilities() to authenticated;

create function arcade_private.require_service_player(uid uuid,sid uuid) returns void
language plpgsql set search_path='' as $$
begin
 perform 1 from auth.users u join auth.sessions s on s.user_id=u.id
   where u.id=uid and s.id=sid and u.email_confirmed_at is not null
   and not coalesce(u.is_anonymous,false) and (u.banned_until is null or u.banned_until<now())
   for share of u,s;
 if not found then raise exception 'Session expired' using errcode='42501'; end if;
end $$;

create function public.arcade_driving_open(p_game text,p_key uuid,p_settings jsonb,p_replace boolean default false)
returns public.arcade_sessions language plpgsql security definer set search_path='' as $$
declare uid uuid:=arcade_private.require_player(); r public.arcade_sessions; l arcade_private.driving_leases;
begin
 perform arcade_private.rate_limit(uid,'driving-start',10);
 perform 1 from public.arcade_profiles where user_id=uid for update;
 if p_key is null or p_game not in ('cruise','cutup') or not exists(
   select 1 from public.arcade_games where id=p_game and enabled and replay_enabled)
 then raise exception 'Driving replay is not enabled'; end if;
 if jsonb_typeof(p_settings) is distinct from 'object' or
    jsonb_typeof(p_settings->'view') is distinct from 'number' or
    (p_settings->>'view')::numeric not in (300,460,650)
 then raise exception 'Invalid driving settings'; end if;
 if p_game='cruise' then
   if p_settings-array['view','assist','autoSpeed','speed']<>'{}'::jsonb or
      jsonb_typeof(p_settings->'assist') is distinct from 'boolean' or
      jsonb_typeof(p_settings->'autoSpeed') is distinct from 'boolean' or
      jsonb_typeof(p_settings->'speed') is distinct from 'number' or
      (p_settings->>'speed')::numeric not between 8 and 40
   then raise exception 'Invalid driving settings'; end if;
 else
   if p_settings-array['view','density']<>'{}'::jsonb or
      (p_settings->>'density') is null or
      (p_settings->>'density') not in ('low','medium','high','extreme')
   then raise exception 'Invalid driving settings'; end if;
 end if;
 select * into r from public.arcade_sessions where id=p_key;
 if found then
   if r.user_id<>uid or r.game_id<>p_game or r.validator_version<>'driving-replay-v1'
     or r.rules_settings<>p_settings then raise exception 'Run key already used differently'; end if;
   return r;
 end if;
 if exists(select 1 from public.arcade_run_results where session_id=p_key)
 then raise exception 'Run key has already been used'; end if;
 if p_replace then
   update public.arcade_run_results set status='abandoned',finished_at=now(),finish_reason='replaced',updated_at=now()
   where user_id=uid and game_id=p_game and status='active';
   update public.arcade_sessions set status='abandoned',clock_running=false,clock_budget=0,
     finished_at=now(),finish_reason='replaced'
   where user_id=uid and game_id=p_game and status='active';
   delete from arcade_private.driving_leases where user_id=uid and session_id in
     (select id from public.arcade_sessions where user_id=uid and game_id=p_game and status='abandoned');
 end if;
 update public.arcade_run_results x set status='interrupted',finished_at=now(),finish_reason='expired',updated_at=now()
 from public.arcade_sessions s where x.session_id=s.id and s.user_id=uid and s.game_id=p_game
   and s.status='active' and s.expires_at<=now();
 update public.arcade_sessions set status='abandoned',clock_running=false,clock_budget=0,
   finished_at=now(),finish_reason='expired'
 where user_id=uid and game_id=p_game and status='active' and expires_at<=now();
 if exists(select 1 from public.arcade_sessions where user_id=uid and game_id=p_game and status='active')
 then raise exception 'A run is already active. Resume or finish it.' using errcode='40001'; end if;
 select * into l from arcade_private.driving_leases where user_id=uid;
 if found and l.expires_at>now() and exists(select 1 from public.arcade_sessions
   where id=l.session_id and status='active' and expires_at>now())
 then raise exception 'Pause or finish your other driving run first.' using errcode='40001'; end if;
 insert into public.arcade_sessions(id,user_id,game_id,validator_version,seed,state,rules_settings,expires_at)
 values(p_key,uid,p_game,'driving-replay-v1',
   ('x'||substr(replace(gen_random_uuid()::text,'-',''),1,8))::bit(32)::bigint,
   '{}',p_settings,now()+interval '5 minutes') returning * into r;
 insert into arcade_private.driving_leases values(uid,r.id,now()+interval '5 minutes')
 on conflict(user_id) do update set session_id=excluded.session_id,expires_at=excluded.expires_at;
 perform arcade_private.add_stats(uid,'arcade','{"runs_started":1}',true);
 return r;
end $$;
revoke all on function public.arcade_driving_open(text,uuid,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.arcade_driving_open(text,uuid,jsonb,boolean) to authenticated;

create function public.arcade_driving_initialize(p_user uuid,p_auth_session uuid,p_session uuid,p_state jsonb)
returns public.arcade_sessions language plpgsql security definer set search_path='' as $$
declare r public.arcade_sessions;
begin
 perform arcade_private.require_service_player(p_user,p_auth_session);
 perform 1 from public.arcade_profiles where user_id=p_user for update;
 select * into r from public.arcade_sessions where id=p_session and user_id=p_user for update;
 if not found or r.validator_version<>'driving-replay-v1' then raise exception 'Run unavailable'; end if;
 if r.state->>'version'='driving-replay-v1' then return r; end if;
 if r.status<>'active' or r.expires_at<=now() or r.revision<>0 or
   p_state->>'version' is distinct from 'driving-replay-v1' or
   p_state->>'game' is distinct from r.game_id or
   (p_state->>'seed')::bigint is distinct from r.seed or
   p_state->'settings' is distinct from r.rules_settings or
   p_state->'ended' is distinct from 'false'::jsonb or octet_length(p_state::text)>32768
 then raise exception 'Invalid initial driving state'; end if;
 update public.arcade_sessions set state=p_state,verification_level='deterministic-input-replay',
   clock_running=true,clock_budget=0,clock_anchor_at=now(),last_checkpoint_at=now(),
   expires_at=now()+interval '5 minutes'
 where id=r.id returning * into r;
 update arcade_private.driving_leases set expires_at=r.expires_at where user_id=p_user and session_id=r.id;
 insert into public.arcade_run_results(session_id,user_id,game_id,validator_version,verification_level,
   status,rules_profile,totals,source_revision,started_at)
 values(r.id,r.user_id,r.game_id,r.validator_version,r.verification_level,'active',r.rules_settings,
   '{}',0,r.started_at);
 return r;
end $$;
revoke all on function public.arcade_driving_initialize(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.arcade_driving_initialize(uuid,uuid,uuid,jsonb) to service_role;

-- The handler derives all state/metrics first. This transaction rechecks identity, clock and CAS,
-- then commits evidence, deltas and the durable run summary together. No currency is awarded here.
create function public.arcade_driving_commit(
 p_user uuid,p_auth_session uuid,p_session uuid,p_revision integer,p_key uuid,
 p_request jsonb,p_state jsonb,p_metrics jsonb,p_response jsonb,p_finished boolean,p_seconds numeric)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.arcade_sessions; e public.arcade_events; l arcade_private.driving_leases;
 bank numeric; op text:=p_request->>'operation'; running boolean; reason text; response jsonb;
begin
 perform arcade_private.require_service_player(p_user,p_auth_session);
 perform 1 from public.arcade_profiles where user_id=p_user for update;
 select * into r from public.arcade_sessions where id=p_session and user_id=p_user for update;
 if not found or r.validator_version<>'driving-replay-v1' then raise exception 'Run unavailable'; end if;
 select * into e from public.arcade_events where session_id=r.id and request_key=p_key;
 if found then
   if e.request<>p_request then raise exception 'Idempotency key reused with different evidence'; end if;
   return e.response;
 end if;
 if r.status<>'active' or r.expires_at<=now() or r.revision<>p_revision or
    r.verification_level<>'deterministic-input-replay' or
    (p_request->>'sequence')::integer is distinct from p_revision+1
 then raise exception 'Session changed. Reload accepted progress.' using errcode='40001'; end if;
 if op is null or op not in ('checkpoint','pause','resume','finish') or p_key is null or
    p_seconds is null or p_seconds<0 or p_seconds>10.000000001 or p_finished is null or
    p_state->>'game' is distinct from r.game_id or
    p_state->>'version' is distinct from r.validator_version or
    (p_state->>'seed')::bigint is distinct from r.seed or
    p_state->'settings'->'view' is distinct from r.rules_settings->'view' or
    (p_state->>'ended')::boolean is distinct from p_finished or
    octet_length(p_state::text)>32768 or octet_length(p_request::text)>98304 or
    octet_length(p_response::text)>49152
 then raise exception 'Invalid driving commit'; end if;
 if abs(coalesce((p_metrics->>'seconds')::numeric,-1)-p_seconds)>0.000001
 then raise exception 'Invalid driving time delta'; end if;
 if op='resume' and (p_seconds<>0 or jsonb_array_length(p_request->'frames')<>0 or p_finished)
 then raise exception 'Invalid resume evidence'; end if;
 if op='finish' and not p_finished then raise exception 'Invalid finish evidence'; end if;
 reason:=p_state->>'finishReason';
 if p_finished and (reason is null or reason not in ('voluntary','collision'))
 then raise exception 'Invalid driving finish reason'; end if;
 select * into l from arcade_private.driving_leases where user_id=p_user for update;
 if op='resume' then
   if l.session_id is not null and l.session_id<>r.id and l.expires_at>now()
   then raise exception 'Another driving run is active.' using errcode='40001'; end if;
   bank:=0;
 else
   if p_seconds>0 and (not r.clock_running or l.session_id is distinct from r.id or l.expires_at<=now())
   then raise exception 'Driving clock is paused or owned by another run.' using errcode='40001'; end if;
   bank:=case when r.clock_running then least(15,r.clock_budget+
     greatest(0,extract(epoch from now()-r.clock_anchor_at))) else 0 end;
   if p_seconds>bank+0.000001 then raise exception 'Evidence exceeds real elapsed driving time'; end if;
   bank:=greatest(0,bank-p_seconds);
 end if;
 running:=not p_finished and op<>'pause';
 response:=p_response||jsonb_build_object('clockRunning',running,'clockAnchorAt',now(),
   'expiresAt',case when running then now()+interval '5 minutes' else now()+interval '30 days' end);
 if op<>'resume' then
   perform arcade_private.add_stats(p_user,r.game_id,p_metrics,true);
   perform arcade_private.add_stats(p_user,'arcade',jsonb_build_object('verified_seconds',p_seconds)||
     case when p_finished then '{"verified_sessions":1}'::jsonb else '{}'::jsonb end,true);
 end if;
 update public.arcade_sessions set state=p_state,revision=p_revision+1,
   status=case when p_finished then 'completed' else 'active' end,
   clock_running=running,clock_budget=case when running then bank else 0 end,
   clock_anchor_at=now(),last_checkpoint_at=now(),
   expires_at=case when running then now()+interval '5 minutes' else now()+interval '30 days' end,
   finished_at=case when p_finished then now() else null end,
   finish_reason=case when p_finished then reason else null end
 where id=r.id;
 if running then
   insert into arcade_private.driving_leases values(p_user,r.id,now()+interval '5 minutes')
   on conflict(user_id) do update set session_id=excluded.session_id,expires_at=excluded.expires_at;
 else delete from arcade_private.driving_leases where user_id=p_user and session_id=r.id;
 end if;
 update public.arcade_run_results set totals=response->'totals',source_revision=p_revision+1,
   status=case when p_finished then 'completed' else 'active' end,updated_at=now(),
   finished_at=case when p_finished then now() else null end,
   finish_reason=case when p_finished then reason else null end,
   rules_profile=r.rules_settings||jsonb_build_object('mixedDifficulty',p_state->'mixedDifficulty')
 where session_id=r.id;
 insert into public.arcade_events values(r.id,p_revision+1,p_key,p_request,response,now());
 return response;
end $$;
revoke all on function public.arcade_driving_commit(uuid,uuid,uuid,integer,uuid,jsonb,jsonb,jsonb,jsonb,boolean,numeric)
from public,anon,authenticated;
grant execute on function public.arcade_driving_commit(uuid,uuid,uuid,integer,uuid,jsonb,jsonb,jsonb,jsonb,boolean,numeric)
to service_role;
grant select on public.arcade_games to service_role;
revoke all on function arcade_private.require_service_player(uuid,uuid) from public,anon,authenticated;

-- Older browser builds may still use practice mode, but cannot overwrite a replay checkpoint.
alter function public.arcade_practice_finish(uuid,jsonb) rename to arcade_practice_finish_legacy;
revoke all on function public.arcade_practice_finish_legacy(uuid,jsonb) from public,anon,authenticated;
create function public.arcade_practice_finish(p_session uuid,p_metrics jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare uid uuid:=arcade_private.require_player();
begin
 perform 1 from public.arcade_profiles where user_id=uid for update;
 if not exists(select 1 from public.arcade_sessions where id=p_session and user_id=uid
   and validator_version='practice-v1') then raise exception 'This session requires replay evidence'; end if;
 perform public.arcade_practice_finish_legacy(p_session,p_metrics);
end $$;
revoke all on function public.arcade_practice_finish(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.arcade_practice_finish(uuid,jsonb) to authenticated;

alter function public.arcade_start(text,uuid,boolean) rename to arcade_start_legacy;
revoke all on function public.arcade_start_legacy(text,uuid,boolean) from public,anon,authenticated;
create function public.arcade_start(p_game text,p_key uuid,p_replace boolean default false)
returns public.arcade_sessions language plpgsql security definer set search_path='' as $$
declare uid uuid:=arcade_private.require_player();
begin
 perform 1 from public.arcade_profiles where user_id=uid for update;
 if exists(select 1 from public.arcade_run_results where session_id=p_key) or
   exists(select 1 from public.arcade_sessions where user_id=uid and game_id=p_game
     and status='active' and validator_version='driving-replay-v1')
 then raise exception 'Resume or finish the saved replay run first.' using errcode='40001'; end if;
 return public.arcade_start_legacy(p_game,p_key,p_replace);
end $$;
revoke all on function public.arcade_start(text,uuid,boolean) from public,anon,authenticated;
grant execute on function public.arcade_start(text,uuid,boolean) to authenticated;

create or replace function public.arcade_abandon(p_session uuid) returns void
language plpgsql security definer set search_path='' as $$
declare uid uuid:=arcade_private.require_player();
begin
 perform 1 from public.arcade_profiles where user_id=uid for update;
 update public.arcade_sessions set status='abandoned',clock_running=false,clock_budget=0,
   finished_at=now(),finish_reason='abandoned'
 where id=p_session and user_id=uid and status='active';
 update public.arcade_run_results set status='abandoned',finished_at=now(),finish_reason='abandoned',updated_at=now()
 where session_id=p_session and user_id=uid and status='active';
 delete from arcade_private.driving_leases where user_id=uid and session_id=p_session;
end $$;

create or replace function public.arcade_maintenance() returns void
language plpgsql security definer set search_path='' as $$
declare uid uuid;
begin
 update public.arcade_periods set frozen_at=now() where ends_at<now() and frozen_at is null;
 -- Use the same account-first lock as the commit path, and bound each expiry sweep.
 for uid in select distinct user_id from public.arcade_sessions
   where status='active' and expires_at<now() and validator_version='driving-replay-v1'
   order by user_id limit 200 loop
   perform 1 from public.arcade_profiles where user_id=uid for update;
   update public.arcade_run_results x set status='interrupted',finished_at=now(),finish_reason='expired',updated_at=now()
   from public.arcade_sessions s where s.id=x.session_id and x.status='active' and s.user_id=uid
     and s.expires_at<now() and s.validator_version='driving-replay-v1';
   update public.arcade_sessions set status='abandoned',clock_running=false,clock_budget=0,
     finished_at=now(),finish_reason='expired'
   where user_id=uid and status='active' and expires_at<now() and validator_version='driving-replay-v1';
 end loop;
 delete from arcade_private.driving_leases l where l.expires_at<now() or not exists(
   select 1 from public.arcade_sessions s where s.id=l.session_id and s.status='active' and s.expires_at>now());
 delete from arcade_private.rate_limits where bucket<now()-interval '2 days';
 delete from public.arcade_events e using public.arcade_sessions s
 where e.session_id=s.id and s.validator_version='driving-replay-v1' and e.created_at<now()-interval '30 days';
 delete from public.arcade_sessions where expires_at<now()-interval '30 days';
end $$;
