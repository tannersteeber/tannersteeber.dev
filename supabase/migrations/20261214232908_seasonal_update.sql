-- v0.9.12 changes the price of future exchanges only. Keep existing receipts and balances.
do $$
begin
  update arcade_private.economy_config
  set points_per_unit = 1, chips_per_unit = 1, frostline_rewards_enabled = false
  where singleton;
  if not found then raise exception 'Missing Arcade economy configuration'; end if;

  update public.arcade_games
  set replay_enabled = true, competitive_enabled = true
  where id = 'frostline' and enabled and validator = 'frostline-v1';
  if not found then raise exception 'Missing Frostline v1 registration'; end if;

  update public.arcade_stat_definitions
  set ranked = true
  where game_id = 'frostline' and stat in ('alpine_time_v1', 'alpine_score_v1');
  if (select count(*) from public.arcade_stat_definitions
      where game_id = 'frostline' and ranked) <> 2 then
    raise exception 'Expected both Frostline v1 leaderboards';
  end if;
end $$;
