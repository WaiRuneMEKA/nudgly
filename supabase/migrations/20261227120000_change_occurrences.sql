-- What the app needs to change and delete the occurrences of a series, and to undo that.
--
-- Two functions get another parameter with a default. They are dropped first, because two functions with
-- the same name would make the calls without it ambiguous. The calls of older versions of the app work as
-- before.

-- A rule for every second week can say where its weeks start. When a series moves by some days, that moves
-- along, so that the weekdays of one week stay together: MO,WE four days later is FR,SU;WKST=TH, because its
-- Sunday is a Thursday then. The rules are the ones from before, and
--   FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TU,...;WKST=TH[;UNTIL=YYYYMMDD]
-- with two weekdays or more. Without WKST the weeks start on Sunday, so WKST=SU is not allowed. All rules that
-- were valid before still are, and mean the same. Replacing the functions keeps their grants.
create or replace function private.is_rrule(rule text) returns boolean
language sql immutable set search_path = '' as $$
  select rule ~ ('^FREQ=(DAILY|MONTHLY|YEARLY|WEEKLY(;INTERVAL=2)?;BYDAY=[A-Z]{2}(,[A-Z]{2}){0,6}'
      || '|WEEKLY;INTERVAL=2;BYDAY=[A-Z]{2}(,[A-Z]{2}){1,6};WKST=(MO|TU|WE|TH|FR|SA))(;UNTIL=[0-9]{8})?$')
    and (rule !~ 'UNTIL' or private.rule_until(rule) is not null)
    and (rule !~ 'BYDAY' or substring(rule from 'BYDAY=([A-Z,]+)') = (
      select string_agg(day, ',' order by position)
      from unnest(array['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']) with ordinality as week (day, position)
      where day = any (string_to_array(substring(rule from 'BYDAY=([A-Z,]+)'), ','))
    ) is true);
$$;

create or replace function private.is_occurrence(first_date date, rule text, on_date date) returns boolean
language sql immutable set search_path = '' as $$
  select on_date >= first_date
    and (rule !~ 'UNTIL' or on_date <= private.rule_until(rule))
    and case split_part(substr(rule, 6), ';', 1)
      when 'DAILY' then true
      when 'WEEKLY' then
        (array['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'])[extract(isodow from on_date)::integer]
          = any (string_to_array(substring(rule from 'BYDAY=([A-Z,]+)'), ','))
        -- Every second week, counted from the start of the first week. Monday is day 1, and Sunday day 7.
        and (rule !~ 'INTERVAL=2' or (
          select (
            (on_date - (extract(isodow from on_date)::integer - week_start + 7) % 7)
            - (first_date - (extract(isodow from first_date)::integer - week_start + 7) % 7)) % 14 = 0
          from coalesce(array_position(array['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'],
            substring(rule from 'WKST=([A-Z]{2})')), 7) as week_start))
      -- Months without that day, such as the 31st, have no occurrence. The same goes for 29 February.
      when 'MONTHLY' then extract(day from on_date) = extract(day from first_date)
      when 'YEARLY' then extract(day from on_date) = extract(day from first_date)
        and extract(month from on_date) = extract(month from first_date)
      else false
    end;
$$;

-- Moves the states from the given occurrence on to p_to, which is either another item or the same
-- item after a change. p_from is the item before the change. The given occurrence becomes the first
-- one of p_to, and the others follow it:
--   * Same frequency, interval and number of weekdays: the n-th occurrence becomes the n-th. Cancelled
--     ones count too. It does not matter where the weeks start.
--   * The same for every month or year, but there the n-th month becomes the n-th month, because months
--     without that day are skipped. A state whose new month has no such day is dropped.
--   * Another pattern: an occurrence keeps its date when p_to has that date as well.
--   * To a single item: only the given occurrence moves, and only whether it is completed.
-- All other states are dropped, among them those after the end of p_from, see delete_occurrence. No
-- two states can meet on one date. Events cannot be completed, so there only cancellations move.
create or replace function private.move_states(p_from public.items, p_from_key text, p_to public.items)
returns void
language plpgsql set search_path = '' as $$
declare
  v_states public.occurrence_states[];
  v_first date := private.first_date(p_to);
  v_last date;
  v_from_keys text[] := array[p_from_key];
  v_to_keys text[] := array[case when p_to.rrule is null then 'single' else to_char(v_first, 'YYYY-MM-DD') end];
  v_from_pattern text := private.pattern(p_from.rrule);
  v_to_pattern text := private.pattern(p_to.rrule);
  v_from_shape text := regexp_replace(v_from_pattern, ';WKST=..$', '');
  v_to_shape text := regexp_replace(v_to_pattern, ';WKST=..$', '');
begin
  select array_agg(s) into v_states from public.occurrence_states s
  where s.item_id = p_from.id and case
    when p_from_key = 'single' or s.occurrence_key = 'single' then s.occurrence_key = p_from_key
    else s.occurrence_key::date >= p_from_key::date
  end;

  if v_states is not null and p_from.rrule is not null and p_to.rrule is not null then
    select max(occurrence_key::date) into v_last from unnest(v_states);
    if v_from_pattern = v_to_pattern and v_to_pattern in ('FREQ=MONTHLY', 'FREQ=YEARLY') then
      select v_from_keys || array_agg(occurrence_key), v_to_keys || array_agg(to_char(on_date, 'YYYY-MM-DD'))
      into v_from_keys, v_to_keys
      from (
        -- The 31st of a shorter month becomes a day of the next one, which is no occurrence.
        select occurrence_key, (make_date(extract(year from v_first)::integer, extract(month from v_first)::integer, 1)
          + make_interval(months => (
            (extract(year from occurrence_key::date) - extract(year from p_from_key::date)) * 12
            + extract(month from occurrence_key::date) - extract(month from p_from_key::date))::integer)
          )::date + extract(day from v_first)::integer - 1 as on_date
        from unnest(v_states)
        where occurrence_key <> p_from_key
          and private.is_occurrence(private.first_date(p_from), p_from.rrule, occurrence_key::date)
      ) moved
      where on_date <= '2199-12-31' and private.is_occurrence(v_first, p_to.rrule, on_date);
    -- Two patterns that differ only in the names of the weekdays have the same length.
    elsif split_part(v_from_shape, 'BYDAY=', 1) = split_part(v_to_shape, 'BYDAY=', 1)
      and length(v_from_shape) = length(v_to_shape)
    then
      select v_from_keys || array_agg(to_char(o.on_date, 'YYYY-MM-DD') order by o.number),
        v_to_keys || array_agg(to_char(n.on_date, 'YYYY-MM-DD') order by o.number)
      into v_from_keys, v_to_keys
      from private.list_occurrences(
          private.first_date(p_from), p_from.rrule, p_from_key::date, v_last) o
        join private.list_occurrences(v_first, p_to.rrule, v_first,
          -- Both series are equally dense, up to two periods.
          v_first + (v_last - p_from_key::date) + 28) n
        using (number)
      where o.number > 1;
    else
      select v_from_keys || array_agg(occurrence_key), v_to_keys || array_agg(occurrence_key)
      into v_from_keys, v_to_keys
      from unnest(v_states)
      where occurrence_key <> p_from_key and occurrence_key::date <> v_first
        and private.is_occurrence(private.first_date(p_from), p_from.rrule, occurrence_key::date)
        and private.is_occurrence(v_first, p_to.rrule, occurrence_key::date);
    end if;
  end if;

  delete from public.occurrence_states s
  where s.item_id = p_from.id
    and (p_from.id = p_to.id or s.occurrence_key in (select occurrence_key from unnest(v_states)));

  insert into public.occurrence_states (item_id, occurrence_key, completed_at, is_cancelled)
  select p_to.id, moved.key, moved.completed_at, moved.is_cancelled
  from (
    select keys.to_key as key,
      -- A cancelled occurrence remembers its completion, but a single item cannot be cancelled.
      case when p_to.kind = 'task' and not (s.is_cancelled and p_to.rrule is null)
        then s.completed_at end as completed_at,
      s.is_cancelled and p_to.rrule is not null as is_cancelled
    from unnest(v_states) s
      join unnest(v_from_keys, v_to_keys) as keys (from_key, to_key) on keys.from_key = s.occurrence_key
  ) moved
  where moved.completed_at is not null or moved.is_cancelled;
end;
$$;

-- When it is the last one, the item moves to the trash instead. Without any occurrence it would show
-- nowhere, and bringing it back from the trash must bring back the occurrence. A cancelled occurrence
-- keeps the time of its completion for restore_occurrence. It does not count as completed.
create or replace function private.cancel_occurrence(item public.items, p_key text) returns void
language plpgsql set search_path = '' as $$
begin
  if private.rule_until(item.rrule) is not null
    and not private.has_occurrence(item, private.rule_until(item.rrule), p_key)
  then
    update public.items set deleted_at = now() where id = item.id;
  else
    insert into public.occurrence_states (item_id, occurrence_key, is_cancelled)
    values (item.id, p_key, true)
    on conflict (item_id, occurrence_key) do update set is_cancelled = true;
  end if;
end;
$$;

-- Takes back that one occurrence was deleted, with its completion. For an item in the trash, see
-- set_item_deleted. Restoring an occurrence that is there changes nothing.
create function public.restore_occurrence(p_item_id uuid, p_key text, p_expected_rev integer)
returns setof public.items
language plpgsql security invoker set search_path = '' as $$
declare
  v_item public.items := private.lock_item(p_item_id, p_expected_rev);
begin
  perform private.require_not_deleted(v_item);
  if v_item.rrule is null then
    raise exception 'The item does not repeat' using errcode = 'invalid_parameter_value';
  end if;
  if private.is_occurrence(private.first_date(v_item), v_item.rrule, private.parse_date(p_key)) is not true then
    raise exception 'The item has no such occurrence' using errcode = 'invalid_parameter_value';
  end if;
  delete from public.occurrence_states
  where item_id = p_item_id and occurrence_key = p_key and is_cancelled and completed_at is null;
  update public.occurrence_states set is_cancelled = false
  where item_id = p_item_id and occurrence_key = p_key and is_cancelled;
  return query select * from public.items where id = p_item_id;
end;
$$;

drop function public.set_occurrence_completed(uuid, text, boolean);
-- No expected_rev: ticking a task off twice, or on two devices, means the same thing. Undo gives the time
-- at which it was completed before. A time in the future becomes now.
create function public.set_occurrence_completed(
  p_item_id uuid, p_key text, p_completed boolean, p_completed_at timestamptz default null
) returns setof public.items
language plpgsql security invoker set search_path = '' as $$
declare
  v_item public.items;
  v_completed_at timestamptz;
begin
  select * into v_item from public.items where id = p_item_id for no key update;
  if not found then
    raise exception 'This item no longer exists.' using errcode = 'PT404';
  end if;
  perform private.require_not_deleted(v_item);
  if v_item.kind <> 'task' then
    raise exception 'Only tasks can be completed' using errcode = 'invalid_parameter_value';
  end if;
  v_completed_at := private.require_occurrence(v_item, p_key);

  if p_completed and v_completed_at is null then
    insert into public.occurrence_states (item_id, occurrence_key, completed_at)
    values (p_item_id, p_key, least(coalesce(p_completed_at, now()), now()))
    on conflict (item_id, occurrence_key) do update set completed_at = excluded.completed_at;
  elsif not p_completed then
    delete from public.occurrence_states where item_id = p_item_id and occurrence_key = p_key;
  end if;
  return query select * from public.items where id = p_item_id;
end;
$$;

drop function public.edit_occurrence(uuid, text, text, integer, jsonb, timestamptz);
-- Changes one occurrence of a series, or that one and all later ones. The payload is the one of
-- save_item, but it must contain the whole schedule: the date of the series would be the wrong default.
-- Returns the item that now has the occurrence, followed by the rest of the series if that is another
-- item. That new item gets p_new_id, so that a repeated request cannot create it twice, and the app can
-- find out whether an earlier one has arrived. When nothing is left before the occurrence, all_future
-- changes the item itself and p_new_id is not used.
create function public.edit_occurrence(
  p_item_id uuid, p_key text, p_scope text, p_expected_rev integer, payload jsonb,
  p_expected_updated_at timestamptz default null, p_new_id uuid default null
) returns setof public.items
language plpgsql security invoker set search_path = '' as $$
declare
  v_old public.items := private.lock_item(p_item_id, p_expected_rev, p_expected_updated_at);
  v_new public.items;
  v_completed_at timestamptz;
  v_reminders jsonb := coalesce(payload -> 'reminders', private.get_reminders(p_item_id));
begin
  perform private.require_not_deleted(v_old);
  perform private.require_scope(v_old, p_scope);
  v_completed_at := private.require_occurrence(v_old, p_key);
  if (payload ?& array['all_day', 'start_at', 'end_at', 'start_date', 'end_date']) is not true then
    raise exception 'The payload needs the whole schedule' using errcode = 'invalid_parameter_value';
  end if;
  v_new := private.merge_item(v_old, payload);

  if p_scope = 'this_only' then
    if payload ->> 'rrule' is not null then
      raise exception 'A single occurrence cannot repeat' using errcode = 'invalid_parameter_value';
    end if;
    v_new.rrule := null;
    v_new := private.insert_item(v_new, p_new_id);
    if v_completed_at is not null and v_new.kind = 'task' then
      insert into public.occurrence_states (item_id, occurrence_key, completed_at)
      values (v_new.id, 'single', v_completed_at);
    end if;
    perform private.cancel_occurrence(v_old, p_key);
  else
    if private.has_occurrence(v_old, p_key::date - 1) then
      perform private.end_series_before(v_old, p_key);
      v_new := private.insert_item(v_new, p_new_id);
    else
      perform private.update_item(v_new);
    end if;
    perform private.move_states(v_old, p_key, v_new);
  end if;

  perform private.save_reminders(v_new, v_reminders);
  return query select * from public.items where id in (v_new.id, p_item_id)
    order by id <> v_new.id;
end;
$$;

-- New functions can be executed by everyone until this is taken away. Replacing one keeps its grants.
revoke all on function public.restore_occurrence, public.set_occurrence_completed, public.edit_occurrence
  from public, anon, authenticated, service_role;
grant execute on function public.restore_occurrence, public.set_occurrence_completed, public.edit_occurrence
  to authenticated;
