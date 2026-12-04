insert into public.arcade_achievement_definitions (id, game_id, name, description, stat, threshold)
values
  ('cr-distance-100mi', 'cruise', 'Road Regular', 'Drive 100 miles across verified drives.', 'distance', 160934.4),
  ('cr-run-25mi', 'cruise', 'Long Way Home', 'Complete a verified drive of at least 25 miles.', 'longest_distance', 40233.6),
  ('cr-pistons-100', 'cruise', 'Piston Collector', 'Collect 100 pistons in verified play.', 'pistons', 100),
  ('cr-rotors-100', 'cruise', 'Rotor Collector', 'Collect 100 brake rotors in verified play.', 'rotors', 100),
  ('cr-drives-25', 'cruise', 'Scenic Regular', 'Complete 25 verified drives.', 'runs', 25),
  ('cu-passes-100', 'cutup', 'Thread the Gap', 'Pass 100 vehicles in verified play.', 'passes', 100),
  ('cu-nearmisses-100', 'cutup', 'Close Shave', 'Log 100 near misses in verified play.', 'near_misses', 100),
  ('cu-combo-10', 'cutup', 'Connected', 'Reach a 10-pass combo in a verified run.', 'combo', 10),
  ('cu-survival-300s', 'cutup', 'Five-Minute Flow', 'Survive five minutes in a verified run.', 'longest_seconds', 300),
  ('cu-score-50000', 'cutup', 'High Score Driver', 'Finish a verified run with at least 50,000 score.', 'score', 50000);

insert into public.arcade_achievements (user_id, achievement_id)
select stats.user_id, goal.id
from public.arcade_achievement_definitions as goal
join public.arcade_stats as stats
  on stats.game_id = goal.game_id
  and stats.stat = goal.stat
  and stats.value >= goal.threshold
where goal.game_id in ('cruise', 'cutup')
  and stats.period_id = 'all'
  and stats.verified
on conflict (user_id, achievement_id) do nothing;
