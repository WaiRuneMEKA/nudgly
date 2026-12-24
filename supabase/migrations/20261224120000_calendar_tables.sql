-- Calendars, items, their reminders and the state of each occurrence, and the tables that the
-- notification dispatcher will use.

-- Not exposed by the API. Functions in it still need explicit grants.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

-- Rules for values ---------------------------------------------------------------------------------
-- The check constraints below use these functions, so every role that writes needs to execute them.

-- Letters only, because Postgres reads something like "Foo+7" as a POSIX rule instead of a name.
-- An unknown name raises an error.
create function private.is_timezone(name text) returns boolean
language sql immutable set search_path = '' as $$
  select case
    when name ~ '^(UTC|GMT|Etc/GMT([+]([1-9]|1[0-2])|-([1-9]|1[0-4]))|[A-Z][A-Za-z_]*(/[A-Z][A-Za-z_-]*){1,2})$'
    then (timestamptz '2000-01-01 00:00+00' at time zone name) is not null
    else false
  end;
$$;

-- "2026-12-28" from 1900 to 2199, or null for anything else, such as "2026-02-30".
create function private.parse_date(value text) returns date
language sql immutable set search_path = '' as $$
  select case when value ~ '^(19|2[01])[0-9]{2}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' then
    case when right(value, 2)::integer <= extract(day from
      make_date(left(value, 4)::integer, substr(value, 6, 2)::integer, 1) + interval '1 month - 1 day')
    then make_date(left(value, 4)::integer, substr(value, 6, 2)::integer, right(value, 2)::integer)
    end
  end;
$$;

-- The last date on which a rule may still repeat, or null when it never ends.
create function private.rule_until(rule text) returns date
language sql immutable set search_path = '' as $$
  select private.parse_date(
    regexp_replace(substring(rule from ';UNTIL=([0-9]{8})$'), '^(....)(..)(..)$', '\1-\2-\3'));
$$;

-- The only rules the app stores, in exactly one spelling, which shared/repeatRule.ts also uses:
--   FREQ=DAILY | FREQ=WEEKLY[;INTERVAL=2];BYDAY=MO,TU,... | FREQ=MONTHLY | FREQ=YEARLY
-- followed by an optional ;UNTIL=YYYYMMDD. UNTIL is a local date in the timezone of the item and
-- includes that day. The days are in the order of the week.
create function private.is_rrule(rule text) returns boolean
language sql immutable set search_path = '' as $$
  select rule ~ '^FREQ=(DAILY|WEEKLY(;INTERVAL=2)?;BYDAY=[A-Z]{2}(,[A-Z]{2}){0,6}|MONTHLY|YEARLY)(;UNTIL=[0-9]{8})?$'
    and (rule !~ 'UNTIL' or private.rule_until(rule) is not null)
    and (rule !~ 'BYDAY' or substring(rule from 'BYDAY=([A-Z,]+)') = (
      select string_agg(day, ',' order by position)
      from unnest(array['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']) with ordinality as week (day, position)
      where day = any (string_to_array(substring(rule from 'BYDAY=([A-Z,]+)'), ','))
    ) is true);
$$;

-- Whether a series that starts on first_date has an occurrence on the given date.
create function private.is_occurrence(first_date date, rule text, on_date date) returns boolean
language sql immutable set search_path = '' as $$
  select on_date >= first_date
    and (rule !~ 'UNTIL' or on_date <= private.rule_until(rule))
    and case split_part(substr(rule, 6), ';', 1)
      when 'DAILY' then true
      when 'WEEKLY' then
        (array['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'])[extract(isodow from on_date)::integer]
          = any (string_to_array(substring(rule from 'BYDAY=([A-Z,]+)'), ','))
        -- Every second week, counted from the Monday of the first week.
        and (rule !~ 'INTERVAL=2' or (
          (on_date - extract(isodow from on_date)::integer)
          - (first_date - extract(isodow from first_date)::integer)) % 14 = 0)
      -- Months without that day, such as the 31st, have no occurrence. The same goes for 29 February.
      when 'MONTHLY' then extract(day from on_date) = extract(day from first_date)
      when 'YEARLY' then extract(day from on_date) = extract(day from first_date)
        and extract(month from on_date) = extract(month from first_date)
      else false
    end;
$$;

-- The occurrences of a series between two dates, both included, numbered from 1.
create function private.list_occurrences(first_date date, rule text, from_date date, to_date date)
returns table (number bigint, on_date date)
language sql immutable set search_path = '' as $$
  with bounds as (
    select greatest(from_date, first_date) as low,
      least(to_date, private.rule_until(rule)) as high
  ), candidates as (
    select low + n as day from bounds, generate_series(0, high - low) as n
    where rule !~ '^FREQ=(MONTHLY|YEARLY)'
    union all
    -- One day per month, because these series can be read over centuries.
    select (make_date(extract(year from low)::integer, extract(month from low)::integer, 1)
      + make_interval(months => n))::date + extract(day from first_date)::integer - 1
    from bounds, generate_series(0, (extract(year from high) - extract(year from low))::integer * 12
      + (extract(month from high) - extract(month from low))::integer) as n
    where rule ~ '^FREQ=(MONTHLY|YEARLY)'
  )
  select row_number() over (order by day), day from candidates, bounds
  where day between low and high
    -- The check is slow for the thousands of days of an old daily series, which has every day.
    and (rule ~ '^FREQ=DAILY' or private.is_occurrence(first_date, rule, day));
$$;

-- Tables -------------------------------------------------------------------------------------------

create table public.user_settings (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  timezone text not null default 'Asia/Bangkok' check (private.is_timezone(timezone)),
  all_day_alert_time time not null default '09:00'
    check (all_day_alert_time < '24:00' and extract(second from all_day_alert_time) = 0),
  updated_at timestamptz not null default now()
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (char_length(name) <= 50 and name ~ '[^[:space:]]'),
  color text not null check (color ~ '^#[0-9A-Fa-f]{6}$'),
  -- The foreign key of items also keeps this from changing while the category has items.
  kind text not null check (kind in ('task', 'event')),
  default_minutes_before integer[] not null default '{}' check (
    cardinality(default_minutes_before) <= 10
    and coalesce(array_ndims(default_minutes_before), 1) = 1
    and array_position(default_minutes_before, null) is null
    and 0 <= all (default_minutes_before)
    and 40320 >= all (default_minutes_before)
  ),
  sort_order integer not null default 0,
  is_visible boolean not null default true,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id, kind)
);

create table public.items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  category_id uuid not null,
  kind text not null check (kind in ('task', 'event')),
  title text not null check (char_length(title) <= 200 and title ~ '[^[:space:]]'),
  notes text not null default '' check (char_length(notes) <= 10000),
  location text not null default '' check (char_length(location) <= 500),
  url text not null default ''
    check (url = '' or (url ~* '^https?://[^[:space:]]+$' and char_length(url) <= 2048)),
  course text not null default '' check (char_length(course) <= 100),
  priority smallint not null default 0 check (priority between 0 and 3),
  all_day boolean not null default false,
  start_at timestamptz,
  end_at timestamptz,
  start_date date,
  -- Includes the last day.
  end_date date,
  timezone text not null default 'Asia/Bangkok' check (private.is_timezone(timezone)),
  -- See private.is_rrule. The first occurrence is always the start of the item.
  rrule text,
  -- Counts the changes that matter for notifications, see the triggers.
  rev integer not null default 1,
  rev_changed_at timestamptz not null default now(),
  jobs_rev integer not null default 0,
  jobs_built_until timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (category_id, user_id, kind) references public.categories (id, user_id, kind),
  constraint valid_schedule check (
    -- A task without a date
    (kind = 'task' and not all_day and rrule is null
      and start_at is null and end_at is null
      and start_date is null and end_date is null)
    or
    -- At a time
    (not all_day and start_at is not null
      and start_date is null and end_date is null
      and ((kind = 'task' and end_at is null)
        or (kind = 'event' and end_at is not null and end_at > start_at)))
    or
    -- All day
    (all_day and start_at is null and end_at is null
      and start_date is not null and end_date is not null
      and end_date >= start_date
      and (kind = 'event' or end_date = start_date))
  ),
  -- Also keeps out "infinity".
  constraint valid_date_range check (
    start_at >= '1900-01-02 00:00+00' and coalesce(end_at, start_at) <= '2199-12-30 00:00+00'
    and start_date >= '1900-01-01' and end_date <= '2199-12-31'
  ),
  constraint valid_rrule check (
    case
      when rrule is null then true
      when private.is_rrule(rrule) then private.is_occurrence(
        coalesce(start_date, (start_at at time zone timezone)::date), rrule,
        coalesce(start_date, (start_at at time zone timezone)::date))
      else false
    end
  )
);

create table public.occurrence_states (
  item_id uuid not null,
  user_id uuid not null default auth.uid(),
  -- "single", or the original date of the occurrence in the timezone of the item.
  occurrence_key text not null
    check (occurrence_key = 'single' or private.parse_date(occurrence_key) is not null),
  completed_at timestamptz,
  is_cancelled boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (item_id, occurrence_key),
  foreign key (item_id, user_id) references public.items (id, user_id) on delete cascade
);

create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null,
  user_id uuid not null default auth.uid(),
  type text not null check (type in ('relative', 'all_day', 'absolute')),
  minutes_before integer check (minutes_before between 0 and 40320),
  days_before integer check (days_before between 0 and 28),
  at_time time check (at_time < '24:00' and extract(second from at_time) = 0),
  remind_at timestamptz check (remind_at between '1900-01-02 00:00+00' and '2199-12-30 00:00+00'),
  foreign key (item_id, user_id) references public.items (id, user_id) on delete cascade,
  check (
    (type = 'relative' and minutes_before is not null
      and days_before is null and at_time is null and remind_at is null)
    or (type = 'all_day' and days_before is not null and at_time is not null
      and minutes_before is null and remind_at is null)
    or (type = 'absolute' and remind_at is not null
      and minutes_before is null and days_before is null and at_time is null)
  ),
  unique nulls not distinct (item_id, type, minutes_before, days_before, at_time, remind_at)
);

create table public.notification_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  item_id uuid not null,
  occurrence_key text not null
    check (occurrence_key = 'single' or private.parse_date(occurrence_key) is not null),
  occurs_at timestamptz,
  fire_at timestamptz not null,
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'sent', 'failed', 'missed')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null,
  locked_until timestamptz,
  last_error text,
  sent_at timestamptz,
  unique (item_id, occurrence_key, fire_at),
  foreign key (item_id, user_id) references public.items (id, user_id) on delete cascade
);

create table public.notification_deliveries (
  job_id uuid not null references public.notification_jobs on delete cascade,
  subscription_id uuid not null references public.push_subscriptions on delete cascade,
  delivered_at timestamptz not null default now(),
  primary key (job_id, subscription_id)
);

create index categories_user_idx on public.categories (user_id);
create index items_active_idx on public.items (user_id) where deleted_at is null;
create index items_category_idx on public.items (category_id);
create index items_dirty_idx on public.items (id) where jobs_rev <> rev;
create index occurrence_states_user_idx on public.occurrence_states (user_id);
create index reminders_user_idx on public.reminders (user_id);
create index jobs_due_idx on public.notification_jobs (next_attempt_at)
  where status in ('pending', 'processing');
create index deliveries_subscription_idx on public.notification_deliveries (subscription_id);

-- Triggers -----------------------------------------------------------------------------------------

create function private.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger set_updated_at before update on public.user_settings
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.categories
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.occurrence_states
  for each row execute function private.set_updated_at();

create function private.track_item_changes() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- The time of deletion decides when the row is removed for good, so the client cannot choose it.
  if new.deleted_at is not null then
    new.deleted_at := coalesce(old.deleted_at, now());
  end if;

  if (new.title, new.category_id, new.kind, new.all_day, new.start_at, new.end_at, new.start_date,
      new.end_date, new.timezone, new.rrule, new.deleted_at)
    is distinct from
     (old.title, old.category_id, old.kind, old.all_day, old.start_at, old.end_at, old.start_date,
      old.end_date, old.timezone, old.rrule, old.deleted_at)
  then
    new.rev := old.rev + 1;
    new.rev_changed_at := now();
  end if;

  -- Bookkeeping of the dispatcher is not an edit.
  if (new.jobs_rev, new.jobs_built_until) is not distinct from (old.jobs_rev, old.jobs_built_until) then
    new.updated_at := now();
  end if;
  return new;
end;
$$;

create trigger track_changes before update on public.items
  for each row execute function private.track_item_changes();

-- Security definer, because users may not write rev themselves.
create function private.bump_item_rev() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.items set rev = rev + 1, rev_changed_at = now()
  where id in (select item_id from changed);

  -- The update above holds a lock on the item, so two devices cannot pass the limit together.
  if tg_table_name = 'reminders' and tg_op = 'INSERT' and exists (
    select from public.reminders
    where item_id in (select item_id from changed)
    group by item_id having count(*) > 10
  ) then
    raise exception 'An item can have at most 10 alerts.' using errcode = 'check_violation';
  end if;
  return null;
end;
$$;

create trigger bump_rev_insert after insert on public.reminders
  referencing new table as changed for each statement execute function private.bump_item_rev();
create trigger bump_rev_update after update on public.reminders
  referencing new table as changed for each statement execute function private.bump_item_rev();
create trigger bump_rev_delete after delete on public.reminders
  referencing old table as changed for each statement execute function private.bump_item_rev();
create trigger bump_rev_insert after insert on public.occurrence_states
  referencing new table as changed for each statement execute function private.bump_item_rev();
create trigger bump_rev_update after update on public.occurrence_states
  referencing new table as changed for each statement execute function private.bump_item_rev();
create trigger bump_rev_delete after delete on public.occurrence_states
  referencing old table as changed for each statement execute function private.bump_item_rev();

-- Row level security -------------------------------------------------------------------------------

alter table public.user_settings enable row level security;
alter table public.categories enable row level security;
alter table public.items enable row level security;
alter table public.occurrence_states enable row level security;
alter table public.reminders enable row level security;
-- No policies on these two: only the server uses them.
alter table public.notification_jobs enable row level security;
alter table public.notification_deliveries enable row level security;

create policy "Users manage their own settings" on public.user_settings
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Users manage their own categories" on public.categories
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Users manage their own items" on public.items
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- The next two also check the item. Otherwise the kind of error of an insert for an item of someone
-- else would depend on what that user has stored.
create policy "Users manage their own occurrence states" on public.occurrence_states
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (
    select from public.items where id = occurrence_states.item_id and user_id = (select auth.uid())
  ));
create policy "Users manage their own reminders" on public.reminders
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (
    select from public.items where id = reminders.item_id and user_id = (select auth.uid())
  ));

-- Grants -------------------------------------------------------------------------------------------
-- Users write only the listed columns: never the owner, and never the bookkeeping columns.

revoke all on table public.user_settings, public.categories, public.items, public.occurrence_states,
  public.reminders, public.notification_jobs, public.notification_deliveries
  from public, anon, authenticated, service_role;

grant select, insert (timezone, all_day_alert_time), update (timezone, all_day_alert_time)
  on table public.user_settings to authenticated;

grant select, delete,
  insert (name, color, kind, default_minutes_before, sort_order, is_visible, archived_at),
  update (name, color, kind, default_minutes_before, sort_order, is_visible, archived_at)
  on table public.categories to authenticated;

-- No delete: users only move items to the trash.
grant select,
  insert (id, category_id, kind, title, notes, location, url, course, priority, all_day, start_at,
    end_at, start_date, end_date, timezone, rrule),
  update (category_id, kind, title, notes, location, url, course, priority, all_day, start_at,
    end_at, start_date, end_date, timezone, rrule, deleted_at)
  on table public.items to authenticated;

grant select, delete, insert (item_id, occurrence_key, completed_at, is_cancelled),
  update (completed_at, is_cancelled)
  on table public.occurrence_states to authenticated;

grant select, delete, insert (item_id, type, minutes_before, days_before, at_time, remind_at)
  on table public.reminders to authenticated;

grant select on table public.user_settings, public.categories, public.items,
  public.occurrence_states, public.reminders to service_role;
grant update (jobs_rev, jobs_built_until) on table public.items to service_role;
grant select, insert, update, delete
  on table public.notification_jobs, public.notification_deliveries to service_role;

revoke all on all functions in schema private from public, anon, authenticated, service_role;
grant execute on function private.is_timezone, private.parse_date, private.rule_until,
  private.is_rrule, private.is_occurrence to authenticated, service_role;
grant execute on function private.list_occurrences to authenticated;
