alter table public.arcade_wallets
  add column chip_counts jsonb not null default '{}' check (jsonb_typeof(chip_counts) = 'object');

create function arcade_private.wallet_chip_change(
  counts jsonb, delta bigint, selected_denomination integer default null
) returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  denominations constant integer[] := array[1000, 500, 100, 25, 10, 5, 1];
  denomination integer;
  remaining bigint := abs(delta);
  held bigint;
  used bigint;
begin
  if selected_denomination is not null then
    held := coalesce((counts ->> selected_denomination::text)::bigint, 0);
    return jsonb_set(counts, array[selected_denomination::text],
      to_jsonb(held + delta / selected_denomination));
  end if;

  if delta < 0 then
    foreach denomination in array denominations loop
      held := coalesce((counts ->> denomination::text)::bigint, 0);
      used := least(held, remaining / denomination);
      if used = 0 then continue; end if;
      counts := jsonb_set(counts, array[denomination::text], to_jsonb(held - used));
      remaining := remaining - used * denomination;
      if remaining = 0 then return counts; end if;
    end loop;

    -- The existing value-based casino RPC can make change from one held chip.
    for i in reverse cardinality(denominations)..1 loop
      denomination := denominations[i];
      held := coalesce((counts ->> denomination::text)::bigint, 0);
      if held = 0 then continue; end if;
      counts := jsonb_set(counts, array[denomination::text], to_jsonb(held - 1));
      remaining := denomination - remaining;
      exit;
    end loop;
  end if;

  foreach denomination in array denominations loop
    exit when remaining = 0;
    if remaining < denomination then continue; end if;
    held := coalesce((counts ->> denomination::text)::bigint, 0);
    counts := jsonb_set(counts, array[denomination::text], to_jsonb(held + remaining / denomination));
    remaining := remaining % denomination;
  end loop;
  return counts;
end $$;
revoke all on function arcade_private.wallet_chip_change(jsonb,bigint,integer)
  from public, anon, authenticated;

-- Older exchanges only stored a total. Start those wallets at the breakdown already shown.
update public.arcade_wallets
set chip_counts = arcade_private.wallet_chip_change('{}', casino_chips)
where casino_chips > 0;

create or replace function arcade_private.move_wallet(
  uid uuid, k uuid, kind text, body jsonb, points_delta bigint, chips_delta bigint
) returns uuid language plpgsql set search_path = '' as $$
declare
  w public.arcade_wallets;
  op public.arcade_operations;
  counts jsonb;
begin
  select * into strict w from public.arcade_wallets where user_id = uid for update;
  select * into op from public.arcade_operations where user_id = uid and request_key = k;
  if found then
    if op.kind <> kind or op.payload <> body then raise exception 'Idempotency key reused with different request'; end if;
    return op.id;
  end if;
  if w.arcade_points + points_delta < 0 or w.casino_chips + chips_delta < 0 then
    raise exception 'Insufficient balance';
  end if;

  counts := w.chip_counts;
  if chips_delta <> 0 then
    counts := arcade_private.wallet_chip_change(counts, chips_delta,
      case when kind = 'exchange' then (body ->> 'denomination')::integer end);
  end if;
  insert into public.arcade_operations(user_id, request_key, kind, payload)
  values (uid, k, kind, body) returning * into op;
  update public.arcade_wallets
  set arcade_points = arcade_points + points_delta,
      casino_chips = casino_chips + chips_delta,
      chip_counts = counts,
      lifetime_earned = lifetime_earned + case when kind = 'reward' then greatest(points_delta, 0) else 0 end,
      lifetime_spent = lifetime_spent + greatest(-points_delta, 0)
  where user_id = uid;
  if points_delta <> 0 then
    insert into public.arcade_ledger(operation_id, user_id, currency, delta, balance_after)
    values (op.id, uid, 'arcade_points', points_delta, w.arcade_points + points_delta);
  end if;
  if chips_delta <> 0 then
    insert into public.arcade_ledger(operation_id, user_id, currency, delta, balance_after)
    values (op.id, uid, 'casino_chips', chips_delta, w.casino_chips + chips_delta);
  end if;
  if kind = 'reward' and points_delta > 0 then
    perform arcade_private.add_stats(uid, 'arcade', jsonb_build_object('points_earned', points_delta), true);
  end if;
  return op.id;
end $$;

create function arcade_private.exchange_points(
  p_key uuid, p_points bigint, p_denomination integer, p_quantity bigint
) returns public.arcade_wallets language plpgsql set search_path = '' as $$
declare
  uid uuid := arcade_private.require_player();
  c arcade_private.economy_config;
  w public.arcade_wallets;
  old public.arcade_operations;
  chip_value bigint;
  body jsonb;
begin
  perform arcade_private.rate_limit(uid, 'exchange', 6);
  select * into w from public.arcade_wallets where user_id = uid for update;
  select * into old from public.arcade_operations where user_id = uid and request_key = p_key;
  if found then
    if old.kind <> 'exchange' or (old.payload ->> 'points') is distinct from p_points::text
      or (old.payload ->> 'denomination') is distinct from p_denomination::text
      or (old.payload ->> 'quantity') is distinct from p_quantity::text
    then raise exception 'Idempotency key reused with different request'; end if;
    return w;
  end if;

  select * into c from arcade_private.economy_config where singleton;
  if not c.exchange_enabled or c.points_per_unit is null or c.chips_per_unit is null then
    raise exception 'Exchange is awaiting an approved rate';
  end if;
  if p_points is null or p_points <= 0 or p_points > c.max_exchange_points
    or p_points % c.points_per_unit <> 0 then raise exception 'Invalid exchange amount'; end if;

  chip_value := (p_points / c.points_per_unit) * c.chips_per_unit;
  body := jsonb_build_object('points', p_points,
    'points_per_unit', c.points_per_unit, 'chips_per_unit', c.chips_per_unit);
  if p_denomination is not null or p_quantity is not null then
    if p_denomination is null or p_denomination not in (1, 5, 10, 25, 100, 500, 1000)
      or p_quantity is null or p_quantity <= 0 or p_quantity::numeric * p_denomination <> chip_value
    then raise exception 'Invalid exchange amount'; end if;
    body := body || jsonb_build_object('denomination', p_denomination, 'quantity', p_quantity);
  end if;
  perform arcade_private.move_wallet(uid, p_key, 'exchange', body, -p_points, chip_value);
  select * into w from public.arcade_wallets where user_id = uid;
  return w;
end $$;
revoke all on function arcade_private.exchange_points(uuid,bigint,integer,bigint)
  from public, anon, authenticated;

create or replace function public.arcade_exchange(p_key uuid, p_points bigint)
returns public.arcade_wallets language sql security definer set search_path = '' as $$
  select arcade_private.exchange_points(p_key, p_points, null, null);
$$;

create function public.arcade_exchange(p_key uuid, p_points bigint, p_denomination integer, p_quantity bigint)
returns public.arcade_wallets language plpgsql security definer set search_path = '' as $$
begin
  if p_denomination is null or p_quantity is null then raise exception 'Invalid exchange amount'; end if;
  return arcade_private.exchange_points(p_key, p_points, p_denomination, p_quantity);
end $$;
revoke all on function public.arcade_exchange(uuid,bigint,integer,bigint) from public, anon, authenticated;
grant execute on function public.arcade_exchange(uuid,bigint,integer,bigint) to authenticated;
