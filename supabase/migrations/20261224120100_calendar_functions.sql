-- The functions that the app calls to change items. They run as the signed-in user, so row level
-- security and the column grants apply. Each call is one transaction.
--
-- Error codes that the app recognises (PostgREST turns PTxyz into HTTP status xyz):
--   PT409  the item changed since the caller read it
--   PT404  the item, calendar or occurrence does not exist or was deleted

-- Helpers ------------------------------------------------------------------------------------------

-- The date of the first occurrence, or null for a task without a date.
create function private.first_date(item public.items) returns date
language sql immutable set search_path = '' as $$
  select coalesce(item.start_date, (item.start_at at time zone item.timezone)::date);
$$;

-- Locks the item until the end of the transaction and checks that the caller knows its latest state.
-- rev leaves out fields such as notes. A caller that edits those passes updated_at as well.
create function private.lock_item(
  p_id uuid, p_expected_rev integer, p_expected_updated_at timestamptz default null
) returns public.items
language plpgsql set search_path = '' as $$
declare
  v_item public.items;
begin
  if p_expected_rev is null then
    raise exception 'expected_rev is required' using errcode = 'invalid_parameter_value';
  end if;
  select * into v_item from public.items where id = p_id for no key update;
  if not found then
    raise exception 'This item no longer exists.' using errcode = 'PT404';
  end if;
  if v_item.rev <> p_expected_rev or v_item.updated_at <> p_expected_updated_at then
    raise exception 'This item was changed on another device.' using errcode = 'PT409';
  end if;
  return v_item;
end;
$$;

create function private.require_not_deleted(item public.items) returns void
language plpgsql set search_path = '' as $$
begin
  if item.deleted_at is not null then
    raise exception 'This item was deleted.' using errcode = 'PT404';
  end if;
end;
$$;

-- Puts the fields of the payload over the given item. A missing field keeps its value.
create function private.merge_item(base public.items, payload jsonb) returns public.items
language plpgsql stable set search_path = '' as $$
declare
  v_item public.items;
begin
  if jsonb_typeof(payload) is distinct from 'object' or payload - array['category_id', 'title',
    'notes', 'location', 'url', 'course', 'priority', 'all_day', 'start_at', 'end_at', 'start_date',
    'end_date', 'timezone', 'rrule', 'reminders'] <> '{}'
  then
    raise exception 'The payload has unknown fields' using errcode = 'invalid_parameter_value';
  end if;
  v_item := jsonb_populate_record(base, payload - 'reminders');
  select categories.kind into v_item.kind from public.categories where id = v_item.category_id;
  if not found then
    raise exception 'This calendar no longer exists.' using errcode = 'PT404';
  end if;
  return v_item;
end;
$$;

create function private.insert_item(item public.items, p_id uuid default null) returns public.items
language plpgsql set search_path = '' as $$
declare
  v_item public.items;
begin
  insert into public.items (id, category_id, kind, title, notes, location, url, course, priority,
    all_day, start_at, end_at, start_date, end_date, timezone, rrule)
  values (coalesce(p_id, gen_random_uuid()), item.category_id, item.kind, item.title, item.notes,
    item.location, item.url, item.course, item.priority, item.all_day, item.start_at, item.end_at,
    item.start_date, item.end_date, item.timezone, item.rrule)
  returning * into v_item;
  return v_item;
end;
$$;

create function private.update_item(item public.items) returns void
language sql set search_path = '' as $$
  update public.items set (category_id, kind, title, notes, location, url, course, priority, all_day,
    start_at, end_at, start_date, end_date, timezone, rrule) = (item.category_id, item.kind,
    item.title, item.notes, item.location, item.url, item.course, item.priority, item.all_day,
    item.start_at, item.end_at, item.start_date, item.end_date, item.timezone, item.rrule)
  where id = item.id;
$$;

-- Makes the reminders of the item equal to the given list, or keeps them when it is null. Equal ones
-- stay untouched, so that saving without a change does not count as one.
create function private.save_reminders(item public.items, p_reminders jsonb) returns void
language plpgsql set search_path = '' as $$
begin
  if p_reminders is not null then
    delete from public.reminders r
    where r.item_id = item.id and not exists (
      select from jsonb_to_recordset(p_reminders) as n
        (type text, minutes_before integer, days_before integer, at_time time, remind_at timestamptz)
      where (n.type, n.minutes_before, n.days_before, n.at_time, n.remind_at)
        is not distinct from (r.type, r.minutes_before, r.days_before, r.at_time, r.remind_at)
    );
    insert into public.reminders (item_id, type, minutes_before, days_before, at_time, remind_at)
    select item.id, n.*
    from jsonb_to_recordset(p_reminders) as n
      (type text, minutes_before integer, days_before integer, at_time time, remind_at timestamptz)
    except
    select r.item_id, r.type, r.minutes_before, r.days_before, r.at_time, r.remind_at
    from public.reminders r where r.item_id = item.id;
  end if;

  if exists (
    select from public.reminders r
    where r.item_id = item.id and not case r.type
      when 'relative' then item.start_at is not null
      when 'all_day' then item.all_day
      else item.rrule is null
    end
  ) then
    raise exception 'An alert does not fit the schedule of the item.' using errcode = 'check_violation';
  end if;
end;
$$;

create function private.get_reminders(p_item_id uuid) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(r)), '[]') from public.reminders r where r.item_id = p_item_id;
$$;

-- The rule without its end.
create function private.pattern(rule text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(rule, ';UNTIL=.*$', '');
$$;

-- Moves the states from the given occurrence on to p_to, which is either another item or the same
-- item after a change. p_from is the item before the change. The given occurrence becomes the first
-- one of p_to, and the others follow it:
--   * Same frequency, interval and number of weekdays: the n-th occurrence becomes the n-th. Cancelled
--     ones count too.
--   * Another pattern: an occurrence keeps its date when p_to has that date as well.
--   * To a single item: only the given occurrence moves, and only whether it is completed.
-- All other states are dropped, among them those after the end of p_from, see delete_occurrence. No
-- two states can meet on one date. Events cannot be completed, so there only cancellations move.
create function private.move_states(p_from public.items, p_from_key text, p_to public.items)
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
begin
  select array_agg(s) into v_states from public.occurrence_states s
  where s.item_id = p_from.id and case
    when p_from_key = 'single' or s.occurrence_key = 'single' then s.occurrence_key = p_from_key
    else s.occurrence_key::date >= p_from_key::date
  end;

  if v_states is not null and p_from.rrule is not null and p_to.rrule is not null then
    select max(occurrence_key::date) into v_last from unnest(v_states);
    -- Two patterns that differ only in the names of the weekdays have the same length.
    if split_part(v_from_pattern, 'BYDAY=', 1) = split_part(v_to_pattern, 'BYDAY=', 1)
      and length(v_from_pattern) = length(v_to_pattern)
    then
      select v_from_keys || array_agg(to_char(o.on_date, 'YYYY-MM-DD') order by o.number),
        v_to_keys || array_agg(to_char(n.on_date, 'YYYY-MM-DD') order by o.number)
      into v_from_keys, v_to_keys
      from private.list_occurrences(
          private.first_date(p_from), p_from.rrule, p_from_key::date, v_last) o
        join private.list_occurrences(v_first, p_to.rrule, v_first,
          -- Days and weeks are equally dense in both series, up to two periods. Months are not.
          case when p_to.rrule ~ '^FREQ=(MONTHLY|YEARLY)' then '2199-12-31'
            else v_first + (v_last - p_from_key::date) + 28 end) n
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
      case when p_to.kind = 'task' then s.completed_at end as completed_at,
      s.is_cancelled and p_to.rrule is not null as is_cancelled
    from unnest(v_states) s
      join unnest(v_from_keys, v_to_keys) as keys (from_key, to_key) on keys.from_key = s.occurrence_key
  ) moved
  where moved.completed_at is not null or moved.is_cancelled;
end;
$$;

-- Fails unless the item has this occurrence. Returns when it was completed.
create function private.require_occurrence(item public.items, p_key text) returns timestamptz
language plpgsql stable set search_path = '' as $$
declare
  v_state public.occurrence_states;
begin
  if (case
    when item.rrule is null then p_key = 'single'
    else private.is_occurrence(private.first_date(item), item.rrule, private.parse_date(p_key))
  end) is not true then
    raise exception 'The item has no such occurrence' using errcode = 'invalid_parameter_value';
  end if;
  select * into v_state from public.occurrence_states
  where item_id = item.id and occurrence_key = p_key;
  if v_state.is_cancelled then
    raise exception 'This occurrence was deleted.' using errcode = 'PT404';
  end if;
  return v_state.completed_at;
end;
$$;

-- Whether the series has an occurrence up to the given date that is not cancelled. One can be left out.
create function private.has_occurrence(item public.items, p_to date, p_except text default null)
returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select from generate_series(0, p_to - private.first_date(item)) as n,
      to_char(private.first_date(item) + n, 'YYYY-MM-DD') as key
    where private.is_occurrence(private.first_date(item), item.rrule, private.first_date(item) + n)
      and key is distinct from p_except
      and not exists (
        select from public.occurrence_states s
        where s.item_id = item.id and s.is_cancelled and s.occurrence_key = key
      )
  );
$$;

-- When it is the last one, the item moves to the trash instead. Without any occurrence it would show
-- nowhere, and bringing it back from the trash must bring back the occurrence.
create function private.cancel_occurrence(item public.items, p_key text) returns void
language plpgsql set search_path = '' as $$
begin
  if private.rule_until(item.rrule) is not null
    and not private.has_occurrence(item, private.rule_until(item.rrule), p_key)
  then
    update public.items set deleted_at = now() where id = item.id;
  else
    insert into public.occurrence_states (item_id, occurrence_key, is_cancelled)
    values (item.id, p_key, true)
    on conflict (item_id, occurrence_key) do update set completed_at = null, is_cancelled = true;
  end if;
end;
$$;

-- Ends the series on the day before the given occurrence.
create function private.end_series_before(item public.items, p_key text) returns void
language sql set search_path = '' as $$
  update public.items
  set rrule = private.pattern(item.rrule) || ';UNTIL=' || to_char(p_key::date - 1, 'YYYYMMDD')
  where id = item.id;
$$;

create function private.require_scope(item public.items, p_scope text) returns void
language plpgsql set search_path = '' as $$
begin
  if item.rrule is null then
    raise exception 'The item does not repeat' using errcode = 'invalid_parameter_value';
  end if;
  if (p_scope in ('this_only', 'all_future')) is not true then
    raise exception 'Unknown scope' using errcode = 'invalid_parameter_value';
  end if;
end;
$$;

-- API ----------------------------------------------------------------------------------------------

-- Creates the settings and the first categories of a new user. Later calls change nothing, also when
-- the user has deleted some of the categories.
create function public.bootstrap_user() returns void
language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.user_settings (timezone) values ('Asia/Bangkok') on conflict do nothing;
  -- Not found means that the row existed. A second device waits above until the first one is done.
  if found then
    insert into public.categories (name, kind, color, default_minutes_before, sort_order) values
      ('Homework', 'task', '#007AFF', '{1440,120}', 0),
      ('Project', 'task', '#AF52DE', '{10080,1440}', 1),
      ('Meeting', 'event', '#34C759', '{15}', 2),
      ('Exam', 'event', '#FF3B30', '{10080,1440,60}', 3),
      ('Event', 'event', '#FF9500', '{60}', 4);
  end if;
end;
$$;

-- Creates an item, or updates it when the payload has expected_rev. Fields that are missing keep their
-- value (or get the default), and the same goes for the list of reminders. The kind follows from the
-- category. A new item may bring its own id, so that sending it twice cannot create it twice.
create function public.save_item(payload jsonb) returns setof public.items
language plpgsql security invoker set search_path = '' as $$
declare
  v_fields jsonb := payload - array['id', 'expected_rev', 'expected_updated_at'];
  v_id uuid := (payload ->> 'id')::uuid;
  v_old public.items;
  v_new public.items;
begin
  if payload ->> 'expected_rev' is null then
    v_new := private.insert_item(private.merge_item(
      jsonb_populate_record(null::public.items, jsonb_build_object(
        'notes', '', 'location', '', 'url', '', 'course', '', 'priority', 0, 'all_day', false,
        'timezone', coalesce(
          (select timezone from public.user_settings where user_id = (select auth.uid())),
          'Asia/Bangkok'))),
      v_fields), v_id);
  else
    v_old := private.lock_item(v_id, (payload ->> 'expected_rev')::integer,
      (payload ->> 'expected_updated_at')::timestamptz);
    perform private.require_not_deleted(v_old);
    v_new := private.merge_item(v_old, v_fields);
    perform private.update_item(v_new);
    -- Another end alone keeps every state, so that it can be undone.
    if private.pattern(v_old.rrule) is distinct from private.pattern(v_new.rrule)
      or v_old.kind <> v_new.kind
      or (v_new.rrule is not null and private.first_date(v_old) <> private.first_date(v_new))
    then
      perform private.move_states(v_old,
        case when v_old.rrule is null then 'single'
          else to_char(private.first_date(v_old), 'YYYY-MM-DD') end,
        v_new);
    end if;
  end if;
  perform private.save_reminders(v_new, v_fields -> 'reminders');
  return query select * from public.items where id = v_new.id;
end;
$$;

-- Moves an item to the trash, or brings it back. To undo, pass the rev that deleting returned.
create function public.set_item_deleted(p_item_id uuid, p_deleted boolean, p_expected_rev integer)
returns setof public.items
language plpgsql security invoker set search_path = '' as $$
begin
  perform private.lock_item(p_item_id, p_expected_rev);
  update public.items set deleted_at = case when p_deleted then now() end where id = p_item_id;
  return query select * from public.items where id = p_item_id;
end;
$$;

-- No expected_rev: ticking a task off twice, or on two devices, means the same thing.
create function public.set_occurrence_completed(p_item_id uuid, p_key text, p_completed boolean)
returns setof public.items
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
    values (p_item_id, p_key, now())
    on conflict (item_id, occurrence_key) do update set completed_at = excluded.completed_at;
  elsif not p_completed then
    delete from public.occurrence_states where item_id = p_item_id and occurrence_key = p_key;
  end if;
  return query select * from public.items where id = p_item_id;
end;
$$;

-- Changes one occurrence of a series, or that one and all later ones. The payload is the one of
-- save_item, but it must contain the whole schedule: the date of the series would be the wrong default.
-- Returns the item that now has the occurrence, followed by the rest of the series if that is another
-- item.
create function public.edit_occurrence(
  p_item_id uuid, p_key text, p_scope text, p_expected_rev integer, payload jsonb,
  p_expected_updated_at timestamptz default null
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
    v_new := private.insert_item(v_new);
    if v_completed_at is not null and v_new.kind = 'task' then
      insert into public.occurrence_states (item_id, occurrence_key, completed_at)
      values (v_new.id, 'single', v_completed_at);
    end if;
    perform private.cancel_occurrence(v_old, p_key);
  else
    if private.has_occurrence(v_old, p_key::date - 1) then
      perform private.end_series_before(v_old, p_key);
      v_new := private.insert_item(v_new);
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

-- Deletes one occurrence of a series, or that one and all later ones. When nothing else is left, the
-- whole item moves to the trash and set_item_deleted can bring it back. Ending the series keeps the
-- later states. They count for nothing after the end, and saving the item with its previous rule
-- brings the later occurrences back as they were.
create function public.delete_occurrence(
  p_item_id uuid, p_key text, p_scope text, p_expected_rev integer
) returns setof public.items
language plpgsql security invoker set search_path = '' as $$
declare
  v_item public.items := private.lock_item(p_item_id, p_expected_rev);
begin
  perform private.require_not_deleted(v_item);
  perform private.require_scope(v_item, p_scope);
  perform private.require_occurrence(v_item, p_key);

  if p_scope = 'this_only' then
    perform private.cancel_occurrence(v_item, p_key);
  elsif private.has_occurrence(v_item, p_key::date - 1) then
    perform private.end_series_before(v_item, p_key);
  else
    update public.items set deleted_at = now() where id = p_item_id;
  end if;
  return query select * from public.items where id = p_item_id;
end;
$$;

-- Grants -------------------------------------------------------------------------------------------

-- New functions can be executed by everyone until this is taken away.
revoke all on function public.bootstrap_user, public.save_item, public.set_item_deleted,
  public.set_occurrence_completed, public.edit_occurrence, public.delete_occurrence
  from public, anon, authenticated, service_role;
grant execute on function public.bootstrap_user, public.save_item, public.set_item_deleted,
  public.set_occurrence_completed, public.edit_occurrence, public.delete_occurrence
  to authenticated;

revoke all on function private.first_date, private.lock_item, private.require_not_deleted,
  private.merge_item, private.insert_item, private.update_item, private.save_reminders,
  private.get_reminders, private.pattern, private.move_states, private.require_occurrence,
  private.has_occurrence, private.cancel_occurrence, private.end_series_before,
  private.require_scope
  from public, anon, authenticated, service_role;
grant execute on function private.first_date, private.lock_item, private.require_not_deleted,
  private.merge_item, private.insert_item, private.update_item, private.save_reminders,
  private.get_reminders, private.pattern, private.move_states, private.require_occurrence,
  private.has_occurrence, private.cancel_occurrence, private.end_series_before,
  private.require_scope
  to authenticated;
