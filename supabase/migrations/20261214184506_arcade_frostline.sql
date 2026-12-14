-- Northstar, course 1. Replay, both rankings and wallet credits require separate rollout.
insert into public.arcade_games(id,name,category,enabled,validator)
values ('frostline','Frostline','arcade',true,'frostline-v1');
alter table arcade_private.economy_config add column frostline_rewards_enabled boolean not null default false;

insert into public.arcade_stat_definitions(game_id,stat,label,aggregation,unit,direction)
select 'frostline',stat,label,aggregation,unit,case when aggregation='min' then 'asc' else 'desc' end
from (values
 ('runs','Runs started','sum','count'),
 ('completed','Courses completed','sum','count'),
 ('distance','Distance ridden','sum','distance'),
 ('seconds','Time riding','sum','seconds'),
 ('jumps','Jumps landed','sum','count'),
 ('tricks','Tricks landed','sum','count'),
 ('crashes','Crashes','sum','count'),
 ('airtime','Time airborne','sum','seconds'),
 ('peak_mph','Top speed (mph)','max','count'),
 ('longest_ft','Longest jump (ft)','max','count'),
 ('rotations','Most rotations in a jump','max','count'),
 ('grabs','Grabs landed','sum','count'),
 ('switch_tricks','Switch tricks landed','sum','count'),
 ('backflips','Backflips landed','sum','count'),
 ('alpine_time_v1','Time Trial · Fastest finish','min','seconds'),
 ('best_section','Highest section reached','max','count'),
 ('checkpoints','Gates cleared','sum','count'),
 ('trials','Time Trials completed','sum','count'),
 ('alpine_score_v1','Trick Attack · Best finish','max','points'),
 ('best_trick','Best individual trick','max','points'),
 ('combo','Highest multiplier','max','multiplier'),
 ('combinations','Combined tricks','sum','count'),
 ('attacks','Trick Attacks completed','sum','count')
) as metrics(stat,label,aggregation,unit);

insert into public.arcade_achievement_definitions values
 ('fl-first','frostline','First Tracks','Finish either course.','completed',1),
 ('fl-clock','frostline','Against the Clock','Clear every gate in one Time Trial.','trials',1),
 ('fl-invert','frostline','Upside Down','Land a backflip.','backflips',1),
 ('fl-switch','frostline','Switch Hitter','Land ten tricks starting in switch.','switch_tricks',10),
 ('fl-triple','frostline','Spin Cycle','Land three full rotations in one jump.','rotations',3),
 ('fl-flyer','frostline','Frequent Flyer','Land 100 tricks.','tricks',100),
 ('fl-legend','frostline','Mountain Legend','Finish Trick Attack with 20,000 points.','alpine_score_v1',20000);

create function public.arcade_frostline_open(p_user uuid,p_auth_session uuid,p_key uuid,p_mode text,p_previous uuid,p_state jsonb)
returns public.arcade_sessions language plpgsql security definer set search_path='' as $$
declare r public.arcade_sessions; settings jsonb:=jsonb_build_object('mode',p_mode,'previous',p_previous);
begin
 perform arcade_private.require_service_player(p_user,p_auth_session);
 perform arcade_private.rate_limit(p_user,'frostline-start',10);
 perform 1 from public.arcade_profiles where user_id=p_user for update;
 if not found or p_key is null or p_mode is null or p_mode not in ('time','trick')
    or p_state->>'mode' is distinct from p_mode or p_state->>'version' is distinct from 'frostline-v1'
    or not exists(select 1 from public.arcade_games where id='frostline' and validator='frostline-v1'
      and enabled and replay_enabled)
 then raise exception 'Frostline replay is unavailable'; end if;
 select * into r from public.arcade_sessions where id=p_key;
 if found then
   if r.user_id<>p_user or r.game_id<>'frostline' or r.validator_version<>'frostline-v1'
      or r.rules_settings<>settings then raise exception 'Start key already used' using errcode='40001'; end if;
   return r;
 end if;
 if exists(select 1 from public.arcade_run_results where session_id=p_key)
 then raise exception 'Start key expired' using errcode='40001'; end if;
 select * into r from public.arcade_sessions where user_id=p_user and game_id='frostline' and status='active' for update;
 if found then
   if r.expires_at>now() and r.id is distinct from p_previous
   then raise exception 'Resume or explicitly replace the active run' using errcode='40001'; end if;
   update public.arcade_sessions set status='abandoned',clock_running=false,clock_budget=0,
     finished_at=now(),finish_reason=case when expires_at<=now() then 'expired' else 'replaced' end
   where id=r.id;
   update public.arcade_run_results set status=case when r.expires_at<=now() then 'interrupted' else 'abandoned' end,
     finished_at=now(),finish_reason=case when r.expires_at<=now() then 'expired' else 'replaced' end,updated_at=now()
   where session_id=r.id;
   delete from arcade_private.driving_leases where user_id=p_user and session_id=r.id;
 end if;
 if exists(select 1 from arcade_private.driving_leases l join public.arcade_sessions s on s.id=l.session_id
   where l.user_id=p_user and s.status='active' and l.expires_at>now() and s.expires_at>now())
 then raise exception 'Pause or finish the other active run first' using errcode='40001'; end if;
 insert into public.arcade_sessions(id,user_id,game_id,validator_version,seed,state,rules_settings,expires_at,
   verification_level,clock_running)
 values(p_key,p_user,'frostline','frostline-v1',1,p_state,settings,now()+interval '5 minutes',
   'deterministic-input-replay',true) returning * into r;
 insert into public.arcade_run_results(session_id,user_id,game_id,validator_version,verification_level,status,
   rules_profile,totals,source_revision,started_at)
 values(r.id,p_user,r.game_id,r.validator_version,r.verification_level,'active',settings,'{}',0,now());
 insert into arcade_private.driving_leases values(p_user,r.id,now()+interval '5 minutes')
 on conflict(user_id) do update set session_id=excluded.session_id,expires_at=excluded.expires_at;
 perform arcade_private.add_stats(p_user,'arcade','{"runs_started":1}',true);
 perform arcade_private.add_stats(p_user,'frostline','{"runs":1}',true);
 return r;
end $$;
revoke all on function public.arcade_frostline_open(uuid,uuid,uuid,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.arcade_frostline_open(uuid,uuid,uuid,text,uuid,jsonb) to service_role;

create or replace function public.arcade_start(p_game text,p_key uuid,p_replace boolean default false)
returns public.arcade_sessions language plpgsql security definer set search_path='' as $$
declare uid uuid:=arcade_private.require_player();
begin
 if p_game='frostline' then raise exception 'Use verified Frostline start'; end if;
 perform 1 from public.arcade_profiles where user_id=uid for update;
 if exists(select 1 from public.arcade_run_results where session_id=p_key) or
   exists(select 1 from public.arcade_sessions where user_id=uid and game_id=p_game
     and status='active' and validator_version='driving-replay-v1')
 then raise exception 'Resume or finish the saved replay run first.' using errcode='40001'; end if;
 return public.arcade_start_legacy(p_game,p_key,p_replace);
end $$;

create or replace function public.arcade_maintenance() returns void
language plpgsql security definer set search_path='' as $$
declare uid uuid;
begin
 update public.arcade_periods set frozen_at=now() where ends_at<now() and frozen_at is null;
 -- Use the same account-first lock as the commit path, and bound each expiry sweep.
 for uid in select distinct user_id from public.arcade_sessions
   where status='active' and expires_at<now() and validator_version in ('driving-replay-v1','frostline-v1')
   order by user_id limit 200 loop
   perform 1 from public.arcade_profiles where user_id=uid for update;
   update public.arcade_run_results x set status='interrupted',finished_at=now(),finish_reason='expired',updated_at=now()
   from public.arcade_sessions s where s.id=x.session_id and x.status='active' and s.user_id=uid
     and s.expires_at<now() and s.validator_version in ('driving-replay-v1','frostline-v1');
   update public.arcade_sessions set status='abandoned',clock_running=false,clock_budget=0,
     finished_at=now(),finish_reason='expired'
   where user_id=uid and status='active' and expires_at<now() and validator_version in ('driving-replay-v1','frostline-v1');
 end loop;
 delete from arcade_private.driving_leases l where l.expires_at<now() or not exists(
   select 1 from public.arcade_sessions s where s.id=l.session_id and s.status='active' and s.expires_at>now());
 delete from arcade_private.rate_limits where bucket<now()-interval '2 days';
 delete from public.arcade_events e using public.arcade_sessions s
 where e.session_id=s.id and s.validator_version in ('driving-replay-v1','frostline-v1') and e.created_at<now()-interval '30 days';
 delete from public.arcade_sessions where expires_at<now()-interval '30 days';
end $$;

create or replace function arcade_private.award_gameplay_points(
  run public.arcade_sessions, next_state jsonb, operation text, metrics jsonb
) returns integer
language plpgsql set search_path = '' as $$
declare
  units_per_point constant bigint := 600000000000;
  config arcade_private.economy_config;
  budget arcade_private.gameplay_point_budgets;
  previous_trial jsonb := run.state -> 'pointTrial';
  next_trial jsonb := next_state -> 'pointTrial';
  policy text;
  window_start timestamptz;
  window_end timestamptz := now();
  eligible_us bigint;
  admitted_us bigint;
  new_units bigint;
  carried_units bigint;
  award_day date;
  used_today integer;
  award integer;
begin
  select * into strict config from arcade_private.economy_config where singleton;
  if not config.gameplay_rewards_enabled then return null; end if;

  if run.game_id in ('cruise', 'cutup') and run.validator_version = 'driving-replay-v1'
      and run.verification_level = 'deterministic-input-replay' and run.clock_running
      and operation in ('checkpoint', 'pause', 'finish') then
    policy := 'driving-activity-trial-v1';
    -- Include the partial observation window that the prior commit left unsampled.
    window_start := run.clock_anchor_at - interval '1 second' *
      least(15, run.clock_budget + coalesce((previous_trial #>> '{window,timeUs}')::numeric, 0) / 1000000);
  elsif run.game_id = 'frostline' and run.validator_version = 'frostline-v1'
      and run.verification_level = 'deterministic-input-replay' and run.clock_running
      and operation in ('checkpoint','pause','finish') then
    if not config.frostline_rewards_enabled then return null; end if;
    policy := 'frostline-activity-v1';
    window_start := run.clock_anchor_at - interval '1 second' * run.clock_budget;
  elsif run.game_id = 'ripagolf' and run.validator_version = 'golf-v1' and operation = 'shot'
      and metrics ->> 'holes' = '1' and previous_trial #>> '{hole,startedAt}' is not null then
    policy := 'golf-prediction-trial-v1';
    window_start := to_timestamp((previous_trial #>> '{hole,startedAt}')::double precision / 1000);
  else
    return 0;
  end if;

  if previous_trial ->> 'version' is distinct from policy
      or next_trial ->> 'version' is distinct from policy then return 0; end if;
  eligible_us := (next_trial #>> '{estimate,eligibleUs}')::bigint
    - (previous_trial #>> '{estimate,eligibleUs}')::bigint;
  new_units := (next_trial #>> '{estimate,units}')::bigint
    - (previous_trial #>> '{estimate,units}')::bigint;
  if coalesce(eligible_us, 0) <= 0 or coalesce(new_units, 0) <= 0
      or new_units > 150000::numeric * eligible_us then return 0; end if;

  -- The wallet lock also serializes the shared earning allowance across games and tabs.
  perform 1 from public.arcade_wallets where user_id = run.user_id for update;
  select * into budget from arcade_private.gameplay_point_budgets where user_id = run.user_id;
  window_start := greatest(window_start, run.started_at, budget.credited_through);
  admitted_us := least(eligible_us, floor(greatest(0, extract(epoch from window_end - window_start)) * 1000000)::bigint);
  if admitted_us = 0 then return 0; end if;

  award_day := (clock_timestamp() at time zone 'UTC')::date;
  used_today := case when budget.utc_day = award_day then budget.daily_points else 0 end;
  carried_units := coalesce(budget.fractional_units, 0)
    + floor(new_units::numeric * admitted_us / eligible_us)::bigint;
  award := least(carried_units / units_per_point, greatest(0, config.gameplay_daily_points_cap - used_today));
  if award > 0 then
    -- The surrounding commit records one receipt per revision. A separate wallet key
    -- keeps the internal credit independent of browser-supplied operation keys.
    perform arcade_private.move_wallet(run.user_id, gen_random_uuid(), 'reward',
      jsonb_build_object('game', run.game_id, 'session', run.id,
        'revision', run.revision + 1, 'policy', 'gameplay-v1'), award, 0);
  end if;
  insert into arcade_private.gameplay_point_budgets (user_id, credited_through, utc_day, daily_points, fractional_units)
  values (run.user_id, window_start + admitted_us * interval '1 microsecond', award_day, used_today + award,
    case when used_today + award >= config.gameplay_daily_points_cap then 0 else carried_units % units_per_point end)
  on conflict (user_id) do update set credited_through = excluded.credited_through,
    utc_day = excluded.utc_day, daily_points = excluded.daily_points, fractional_units = excluded.fractional_units;
  return award;
end $$;
revoke all on function arcade_private.award_gameplay_points(public.arcade_sessions, jsonb, text, jsonb)
  from public, anon, authenticated, service_role;

-- Store credits with verified results and their original retry responses.
create or replace function public.arcade_frostline_commit(
 p_user uuid,p_auth_session uuid,p_session uuid,p_revision integer,p_key uuid,
 p_request jsonb,p_state jsonb,p_metrics jsonb,p_response jsonb,p_finished boolean,p_seconds numeric)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.arcade_sessions; e public.arcade_events; l arcade_private.driving_leases;
 bank numeric; op text:=p_request->>'operation'; running boolean; reason text; response jsonb; awarded integer;
begin
 perform arcade_private.require_service_player(p_user,p_auth_session);
 perform 1 from public.arcade_profiles where user_id=p_user for update;
 select * into r from public.arcade_sessions where id=p_session and user_id=p_user for update;
 if not found or r.game_id<>'frostline' or r.validator_version<>'frostline-v1' then raise exception 'Run unavailable'; end if;
 select * into e from public.arcade_events where session_id=r.id and request_key=p_key;
 if found then
   if e.request<>p_request or e.sequence<>p_revision+1 then raise exception 'Idempotency key reused with different evidence'; end if;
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
    p_state->'mode' is distinct from r.rules_settings->'mode' or
    (p_state->>'ended')::boolean is distinct from p_finished or
    octet_length(p_state::text)>32768 or octet_length(p_request::text)>98304 or
    octet_length(p_response::text)>49152
 then raise exception 'Invalid Frostline commit'; end if;
 if abs(coalesce((p_metrics->>'seconds')::numeric,-1)-p_seconds)>0.000001
 then raise exception 'Invalid Frostline time delta'; end if;
 if op='resume' and (r.clock_running or p_seconds<>0 or jsonb_array_length(p_request->'frames')<>0 or p_finished)
 then raise exception 'Invalid resume evidence'; end if;
 if op='finish' and not p_finished then raise exception 'Invalid finish evidence'; end if;
 reason:=p_state->>'finishReason';
 if p_finished and (reason is null or reason not in ('finish','timeout','missed'))
 then raise exception 'Invalid Frostline finish reason'; end if;
 select * into l from arcade_private.driving_leases where user_id=p_user for update;
 if op='resume' then
   if l.session_id is not null and l.session_id<>r.id and l.expires_at>now()
   then raise exception 'Another verified run is active.' using errcode='40001'; end if;
   bank:=0;
 else
   if p_seconds>0 and (not r.clock_running or l.session_id is distinct from r.id or l.expires_at<=now())
   then raise exception 'Replay clock is paused or owned by another run.' using errcode='40001'; end if;
   bank:=case when r.clock_running then least(15,r.clock_budget+
     greatest(0,extract(epoch from now()-r.clock_anchor_at))) else 0 end;
   if p_seconds>bank+0.000001 then raise exception 'Evidence exceeds real elapsed time'; end if;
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
 awarded := arcade_private.award_gameplay_points(r, p_state, op, p_metrics);
 if awarded is not null then
   response := response || jsonb_build_object('rewardsEnabled', true, 'arcadePointsAwarded', awarded);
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
   rules_profile=r.rules_settings
 where session_id=r.id;
 insert into public.arcade_events values(r.id,p_revision+1,p_key,p_request,response,now());
 return response;
end $$;

revoke all on function public.arcade_frostline_commit(uuid,uuid,uuid,integer,uuid,jsonb,jsonb,jsonb,jsonb,boolean,numeric) from public,anon,authenticated;
grant execute on function public.arcade_frostline_commit(uuid,uuid,uuid,integer,uuid,jsonb,jsonb,jsonb,jsonb,boolean,numeric) to service_role;
