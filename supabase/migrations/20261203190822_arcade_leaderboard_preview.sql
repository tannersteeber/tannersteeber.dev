-- Define the initial boards. Each game's existing competitive flag controls rollout.
update public.arcade_stat_definitions
set ranked = true
where (game_id, stat) in (
  ('cruise', 'longest_distance'), ('cutup', 'score'), ('ripagolf', 'score')
);

create or replace function public.arcade_leaderboard(
  p_game text, p_stat text, p_period text default 'all', p_page int default 0
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := arcade_private.require_player();
  result jsonb;
  direction text;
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
  if not found or not exists (select 1 from public.arcade_periods where id = p_period) then
    return '{"enabled":false,"rows":[],"total":0,"own":null}';
  end if;

  with ranked as (
    select s.user_id, p.username, s.value, s.attained_at,
      rank() over (order by case when direction = 'asc' then s.value else -s.value end) as rank
    from public.arcade_stats s
    join public.arcade_profiles p using (user_id)
    join auth.users u on u.id = s.user_id
    where s.game_id = p_game and s.stat = p_stat and s.period_id = p_period
      and s.verified and s.value > 0 and p.leaderboard_opt_in and not p.ranking_suspended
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
