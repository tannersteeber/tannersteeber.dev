alter table arcade_private.economy_config
  add column gameplay_rewards_enabled boolean not null default false,
  add column gameplay_daily_points_cap integer not null default 3600
    check (gameplay_daily_points_cap between 1 and 3600);

create table arcade_private.gameplay_point_budgets (
  user_id uuid primary key references public.arcade_profiles on delete cascade,
  credited_through timestamptz not null,
  utc_day date not null,
  daily_points integer not null check (daily_points between 0 and 3600),
  fractional_units bigint not null check (fractional_units between 0 and 599999999999)
);
alter table arcade_private.gameplay_point_budgets enable row level security;
revoke all on arcade_private.gameplay_point_budgets from public, anon, authenticated, service_role;

-- Both validators accumulate fixed-point units. Take the new work from the old and
-- new accepted state so earlier trial estimates never become wallet credits.
create function arcade_private.award_gameplay_points(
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
create or replace function public.arcade_driving_commit(
 p_user uuid,p_auth_session uuid,p_session uuid,p_revision integer,p_key uuid,
 p_request jsonb,p_state jsonb,p_metrics jsonb,p_response jsonb,p_finished boolean,p_seconds numeric)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.arcade_sessions; e public.arcade_events; l arcade_private.driving_leases;
 bank numeric; op text:=p_request->>'operation'; running boolean; reason text; response jsonb; awarded integer;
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
   rules_profile=r.rules_settings||jsonb_build_object('mixedDifficulty',p_state->'mixedDifficulty')
 where session_id=r.id;
 insert into public.arcade_events values(r.id,p_revision+1,p_key,p_request,response,now());
 return response;
end $$;

create or replace function public.arcade_verified_commit(p_user uuid,p_session uuid,p_revision int,p_key uuid,p_request jsonb,p_state jsonb,p_metrics jsonb,p_response jsonb,p_finished boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.arcade_sessions; e public.arcade_events; rule arcade_private.reward_rules; amount bigint; used bigint; awarded integer; begin
 perform 1 from auth.users where id=p_user and email_confirmed_at is not null and (banned_until is null or banned_until<now()); if not found then raise exception 'Account unavailable'; end if;
 perform 1 from public.arcade_profiles where user_id=p_user for update;
 select * into r from public.arcade_sessions where id=p_session and user_id=p_user for update;
 if not found then raise exception 'Session unavailable'; end if;
 select * into e from public.arcade_events where session_id=r.id and request_key=p_key;
 if found then if e.request<>p_request then raise exception 'Idempotency key reused with different request'; end if; return e.response; end if;
 if r.status<>'active' or r.expires_at<now() or r.revision<>p_revision then raise exception 'Session changed. Reload the saved run.' using errcode='40001'; end if;
 perform arcade_private.rate_limit(p_user,'verified',30);
 perform arcade_private.add_stats(p_user,r.game_id,p_metrics,true);
 awarded := arcade_private.award_gameplay_points(r, p_state, p_request->>'operation', p_metrics);
 if awarded is not null then
   p_response := p_response || jsonb_build_object('rewardsEnabled', true, 'arcadePointsAwarded', awarded);
 else
   select * into rule from arcade_private.reward_rules where game_id=r.game_id and enabled;
   if found and p_metrics ? rule.metric then
   -- Lock before calculating the daily allowance, so simultaneous sessions cannot exceed it.
   perform 1 from public.arcade_wallets where user_id=p_user for update;
   select coalesce(sum(l.delta),0) into used from public.arcade_ledger l join public.arcade_operations o on o.id=l.operation_id where l.user_id=p_user and l.currency='arcade_points' and o.kind='reward' and o.payload->>'game'=r.game_id and l.created_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC';
   amount:=greatest(0,least(rule.per_event_cap,rule.daily_cap-used,floor((p_metrics->>rule.metric)::numeric/rule.units)*rule.points));
   if amount>0 then perform arcade_private.move_wallet(p_user,p_key,'reward',jsonb_build_object('game',r.game_id,'session',r.id,'revision',p_revision),amount,0); end if;
   end if;
 end if;
 update public.arcade_sessions set revision=revision+1,state=p_state,status=case when p_finished then 'completed' else 'active' end where id=r.id;
 insert into public.arcade_events values(r.id,p_revision+1,p_key,p_request,p_response,now()); return p_response;
end $$;

