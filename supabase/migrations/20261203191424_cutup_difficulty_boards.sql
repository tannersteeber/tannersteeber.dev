-- Keep the combined high score in personal stats and rank completed runs by traffic density.
update public.arcade_stat_definitions set ranked = false where game_id = 'cutup' and stat = 'score';
insert into public.arcade_stat_definitions (game_id, stat, label, aggregation, ranked, unit) values
  ('cutup', 'score_low', 'Light', 'max', true, 'points'),
  ('cutup', 'score_medium', 'Normal', 'max', true, 'points'),
  ('cutup', 'score_high', 'Heavy', 'max', true, 'points'),
  ('cutup', 'score_extreme', 'Rush hour', 'max', true, 'points');

create index arcade_cutup_rank_by_density
  on public.arcade_run_results ((rules_profile->>'density'), finished_at, user_id)
  where game_id = 'cutup' and status = 'completed'
    and validator_version = 'driving-replay-v1'
    and verification_level = 'deterministic-input-replay'
    and rules_profile->'mixedDifficulty' = 'false'::jsonb
    and jsonb_typeof(totals->'score') = 'number' and finished_at is not null;

create or replace function public.arcade_leaderboard(
  p_game text, p_stat text, p_period text default 'all', p_page int default 0
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := arcade_private.require_player();
  result jsonb;
  direction text;
  period_start timestamptz;
  period_end timestamptz;
begin
  perform arcade_private.rate_limit(uid, 'ranking', 30);
  if p_page is null or p_page < 0 or p_page > 10000 then
    raise exception 'Invalid page';
  end if;

  select d.direction into direction
  from public.arcade_stat_definitions d
  join public.arcade_games g on g.id = d.game_id
  where d.game_id = p_game and d.stat = p_stat and d.ranked
    and g.enabled and g.competitive_enabled;
  if found then
    select starts_at, ends_at into period_start, period_end
    from public.arcade_periods where id = p_period;
  end if;
  if not found then
    return '{"enabled":false,"rows":[],"total":0,"own":null}';
  end if;

  with cutup_bests as (
    select distinct on (r.user_id)
      r.user_id, (r.totals->>'score')::numeric as value, r.finished_at as attained_at
    from public.arcade_run_results r
    where p_game = 'cutup' and r.game_id = 'cutup' and r.status = 'completed'
      and r.validator_version = 'driving-replay-v1'
      and r.verification_level = 'deterministic-input-replay'
      and r.rules_profile->'mixedDifficulty' = 'false'::jsonb
      and r.rules_profile->>'density' = substring(p_stat from 7)
      and jsonb_typeof(r.totals->'score') = 'number'
      and r.finished_at is not null
      and (period_start is null or r.finished_at >= period_start)
      and (period_end is null or r.finished_at < period_end)
    order by r.user_id, value desc, r.finished_at, r.session_id
  ), candidates as (
    select user_id, value, attained_at from cutup_bests
    union all
    select s.user_id, s.value, s.attained_at
    from public.arcade_stats s
    where p_game <> 'cutup' and s.game_id = p_game and s.stat = p_stat
      and s.period_id = p_period and s.verified
  ), ranked as (
    select s.user_id, p.username, s.value, s.attained_at,
      rank() over (order by case when direction = 'asc' then s.value else -s.value end) as rank
    from candidates s
    join public.arcade_profiles p using (user_id)
    join auth.users u on u.id = s.user_id
    where s.value > 0 and p.leaderboard_opt_in and not p.ranking_suspended
      and u.email_confirmed_at is not null and not coalesce(u.is_anonymous, false)
      and (u.banned_until is null or u.banned_until <= now())
  ), page as (
    select * from ranked order by rank, attained_at, user_id limit 25 offset p_page * 25
  )
  select jsonb_build_object(
    'enabled', true,
    'rows', coalesce((select jsonb_agg(to_jsonb(page) - 'attained_at' order by rank, attained_at, user_id) from page), '[]'),
    'total', (select count(*) from ranked),
    'own', (select to_jsonb(r) - 'attained_at' from ranked r where user_id = uid)
  ) into result;
  return result;
end $$;

revoke all on function public.arcade_leaderboard(text, text, text, int) from public, anon, authenticated;
grant execute on function public.arcade_leaderboard(text, text, text, int) to authenticated;
