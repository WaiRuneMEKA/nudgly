-- Row level security, constraints and triggers of the calendar tables.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(218);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000000a', 'a@example.com'),
  ('00000000-0000-4000-8000-00000000000b', 'b@example.com');

create function pg_temp.sign_in(user_id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', user_id)::text, true);
$$;

-- The same rows for A and B, written by the owner of the tables. The ids end in the user's letter.
create function pg_temp.fixture(letter text) returns void language plpgsql as $$
declare
  u uuid := ('00000000-0000-4000-8000-00000000000' || letter)::uuid;
  category uuid := ('10000000-0000-4000-8000-00000000000' || letter)::uuid;
  item uuid := ('20000000-0000-4000-8000-00000000000' || letter)::uuid;
begin
  insert into public.user_settings (user_id) values (u);
  insert into public.categories (id, user_id, name, color, kind) values
    (category, u, 'Homework', '#007AFF', 'task');
  insert into public.items (id, user_id, category_id, kind, title, start_at, rrule) values
    (item, u, category, 'task', 'Lab', '2026-12-28 09:00+07', 'FREQ=DAILY');
  insert into public.occurrence_states (item_id, user_id, occurrence_key, completed_at) values
    (item, u, '2026-12-28', now());
  insert into public.reminders (id, item_id, user_id, type, minutes_before) values
    (('30000000-0000-4000-8000-00000000000' || letter)::uuid, item, u, 'relative', 10);
  insert into public.push_subscriptions (id, user_id, endpoint, p256dh, auth) values
    (('40000000-0000-4000-8000-00000000000' || letter)::uuid, u,
      'https://web.push.apple.com/' || letter, repeat('b', 87), repeat('b', 22));
  insert into public.notification_jobs (id, user_id, item_id, occurrence_key, fire_at, next_attempt_at) values
    (('50000000-0000-4000-8000-00000000000' || letter)::uuid, u, item, '2026-12-29', now(), now());
  insert into public.notification_deliveries (job_id, subscription_id) values
    (('50000000-0000-4000-8000-00000000000' || letter)::uuid,
     ('40000000-0000-4000-8000-00000000000' || letter)::uuid);
end;
$$;
select pg_temp.fixture('a');
select pg_temp.fixture('b');

create function pg_temp.tables(include_jobs boolean) returns setof text language sql as $$
  select unnest(array['user_settings', 'categories', 'items', 'occurrence_states', 'reminders']
    || case when include_jobs then array['notification_jobs', 'notification_deliveries'] else '{}' end);
$$;

-- Without a login ----------------------------------------------------------------------------------
set local role anon;
select throws_ok(format('select * from public.%I', t), '42501', null, 'anon cannot read ' || t)
from pg_temp.tables(true) t;
select throws_ok(format('insert into public.%I default values', t), '42501', null, 'anon cannot insert into ' || t)
from pg_temp.tables(true) t;
select throws_ok(format('delete from public.%I', t), '42501', null, 'anon cannot delete from ' || t)
from pg_temp.tables(true) t;
select throws_ok(sql, '42501', null, 'anon cannot update: ' || sql) from unnest(array[
  'update public.user_settings set timezone = ''UTC''',
  'update public.categories set name = ''x''',
  'update public.items set title = ''x''',
  'update public.occurrence_states set completed_at = null',
  'update public.reminders set minutes_before = 1',
  'update public.notification_jobs set attempts = 1',
  'update public.notification_deliveries set delivered_at = now()'
]) sql;

-- Signed in as user A ------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.sign_in('00000000-0000-4000-8000-00000000000a');

select results_eq(
  format('select user_id from public.%I', t),
  $$values ('00000000-0000-4000-8000-00000000000a'::uuid)$$,
  'A sees only the own row of ' || t)
from pg_temp.tables(false) t;

-- The where clause names the rows of B. Row level security must hide them.
select is_empty(sql || ' returning 1', 'A cannot change B: ' || sql) from unnest(array[
  'update public.user_settings set timezone = ''UTC'' where user_id = ''00000000-0000-4000-8000-00000000000b''',
  'update public.categories set name = ''x'' where id = ''10000000-0000-4000-8000-00000000000b''',
  'update public.items set title = ''x'' where id = ''20000000-0000-4000-8000-00000000000b''',
  'update public.occurrence_states set completed_at = null where item_id = ''20000000-0000-4000-8000-00000000000b''',
  'delete from public.categories where id = ''10000000-0000-4000-8000-00000000000b''',
  'delete from public.occurrence_states where item_id = ''20000000-0000-4000-8000-00000000000b''',
  'delete from public.reminders where item_id = ''20000000-0000-4000-8000-00000000000b'''
]) sql;

select throws_ok(sql, '42501', null, 'A has no right to: ' || sql) from unnest(array[
  'select * from public.notification_jobs',
  'select * from public.notification_deliveries',
  'insert into public.notification_jobs default values',
  'insert into public.notification_deliveries default values',
  'update public.notification_jobs set attempts = 1',
  'update public.notification_deliveries set delivered_at = now()',
  'delete from public.notification_jobs',
  'delete from public.notification_deliveries',
  'delete from public.items',
  'delete from public.user_settings',
  'update public.reminders set minutes_before = 1',
  -- Another owner
  'insert into public.user_settings (user_id) values (''00000000-0000-4000-8000-00000000000b'')',
  'insert into public.categories (user_id, name, color, kind) values (''00000000-0000-4000-8000-00000000000b'', ''x'', ''#000000'', ''task'')',
  'insert into public.items (user_id, category_id, kind, title) values (''00000000-0000-4000-8000-00000000000b'', ''10000000-0000-4000-8000-00000000000b'', ''task'', ''x'')',
  'insert into public.occurrence_states (user_id, item_id, occurrence_key) values (''00000000-0000-4000-8000-00000000000b'', ''20000000-0000-4000-8000-00000000000b'', ''single'')',
  'insert into public.reminders (user_id, item_id, type, minutes_before) values (''00000000-0000-4000-8000-00000000000b'', ''20000000-0000-4000-8000-00000000000b'', ''relative'', 5)',
  'update public.user_settings set user_id = ''00000000-0000-4000-8000-00000000000b''',
  'update public.categories set user_id = ''00000000-0000-4000-8000-00000000000b''',
  'update public.items set user_id = ''00000000-0000-4000-8000-00000000000b''',
  'update public.occurrence_states set user_id = ''00000000-0000-4000-8000-00000000000b''',
  -- Bookkeeping
  'update public.items set rev = 9',
  'update public.items set rev_changed_at = now()',
  'update public.items set jobs_rev = 9',
  'update public.items set jobs_built_until = now()',
  'update public.items set created_at = now()',
  'update public.items set updated_at = now()',
  'insert into public.items (category_id, kind, title, rev) values (''10000000-0000-4000-8000-00000000000a'', ''task'', ''x'', 9)'
]) sql;

-- The foreign keys contain the user id, which is always the one of the signed-in user.
select throws_ok(sql, '23503', null, 'A cannot refer to rows of B: ' || sql) from unnest(array[
  'insert into public.items (category_id, kind, title) values (''10000000-0000-4000-8000-00000000000b'', ''task'', ''x'')',
  'update public.items set category_id = ''10000000-0000-4000-8000-00000000000b'''
]) sql;

-- The answer must not depend on what B has stored: a row like that, another one, or no item at all.
select throws_ok(sql, '42501', null, 'A learns nothing about B from: ' || sql) from unnest(array[
  'insert into public.occurrence_states (item_id, occurrence_key) values (''20000000-0000-4000-8000-00000000000b'', ''2026-12-28'')',
  'insert into public.occurrence_states (item_id, occurrence_key) values (''20000000-0000-4000-8000-00000000000b'', ''2026-12-30'')',
  'insert into public.occurrence_states (item_id, occurrence_key) values (''20000000-0000-4000-8000-00000000000c'', ''2026-12-30'')',
  'insert into public.occurrence_states (item_id, occurrence_key) values (''20000000-0000-4000-8000-00000000000b'', ''2026-12-28'')
    on conflict (item_id, occurrence_key) do update set completed_at = null',
  'insert into public.occurrence_states (item_id, occurrence_key) values (''20000000-0000-4000-8000-00000000000b'', ''2026-12-28'')
    on conflict do nothing',
  'insert into public.reminders (item_id, type, minutes_before) values (''20000000-0000-4000-8000-00000000000b'', ''relative'', 10)',
  'insert into public.reminders (item_id, type, minutes_before) values (''20000000-0000-4000-8000-00000000000b'', ''relative'', 5)',
  'insert into public.reminders (item_id, type, minutes_before) values (''20000000-0000-4000-8000-00000000000c'', ''relative'', 5)'
]) sql;

select lives_ok(sql, 'A can: ' || sql) from unnest(array[
  'update public.user_settings set timezone = ''Europe/Paris'', all_day_alert_time = ''08:30''',
  'update public.categories set name = ''Homework 2'', is_visible = false',
  'update public.items set notes = ''x''',
  'insert into public.categories (name, color, kind) values (''งาน'', ''#112233'', ''event'')',
  'delete from public.categories where kind = ''event'''
]) sql;

-- A token without a user
select set_config('request.jwt.claims', '{}', true);
select is_empty(format('select * from public.%I', t), 'without a user id nothing is visible in ' || t)
from pg_temp.tables(false) t;

-- Constraints --------------------------------------------------------------------------------------
select pg_temp.sign_in('00000000-0000-4000-8000-00000000000a');

select throws_ok(sql, '23503', null, 'a category with items keeps its kind and stays')
from unnest(array[
  'update public.categories set kind = ''event''',
  'delete from public.categories'
]) sql;
update public.items set deleted_at = now();
select throws_ok('update public.categories set kind = ''event''', '23503', null,
  'items in the trash also keep the kind of their category');
update public.items set deleted_at = null;

select throws_ok('update public.categories set ' || change, '23514', null, 'category: ' || change)
from unnest(array[
  'name = '' ''', 'name = repeat(''x'', 51)', 'color = ''red''',
  'default_minutes_before = ''{-1}''', 'default_minutes_before = ''{40321}''',
  'default_minutes_before = ''{null}''', 'default_minutes_before = ''{{1},{2}}''',
  'default_minutes_before = ''{1,2,3,4,5,6,7,8,9,10,11}'''
]) change;

select throws_ok('update public.items set ' || change, '23514', null, 'item: ' || change)
from unnest(array[
  'title = E'' \n''', 'title = ''x'' || repeat('' '', 200)', 'notes = repeat(''x'', 10001)',
  'location = repeat(''x'', 501)', 'course = repeat(''x'', 101)', 'priority = 4',
  'url = ''javascript:alert(1)''', 'url = ''https://a b''', 'url = ''https://'' || repeat(''x'', 2041)',
  'timezone = ''Foo+7''', 'timezone = ''asia/bangkok''', 'timezone = ''''',
  'end_at = ''2026-12-29''', 'all_day = true', 'start_date = ''2026-12-28''',
  'start_at = ''infinity''', 'start_at = null'
]) change;
select throws_ok('update public.items set timezone = ''Mars/Olympus''', '22023', null,
  'item: a timezone that does not exist');

select lives_ok(format('update public.items set rrule = %L', rule), 'accepts ' || rule)
from unnest(array[
  'FREQ=DAILY', 'FREQ=WEEKLY;BYDAY=MO', 'FREQ=WEEKLY;BYDAY=MO,WE,SU', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO',
  'FREQ=MONTHLY', 'FREQ=YEARLY;UNTIL=20281228', 'FREQ=DAILY;UNTIL=20261228',
  'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;WKST=MO', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,SU;WKST=SA;UNTIL=20270107'
]) rule;
select throws_ok(format('update public.items set rrule = %L', rule), '23514', null, 'rejects ' || rule)
from unnest(array[
  '', 'FREQ=SECONDLY', 'FREQ=HOURLY', 'FREQ=DAILY;INTERVAL=2', 'FREQ=DAILY;COUNT=5', 'freq=daily',
  'RRULE:FREQ=DAILY', E'FREQ=DAILY\n', 'FREQ=WEEKLY', 'FREQ=WEEKLY;BYDAY=WE,MO', 'FREQ=WEEKLY;BYDAY=MO,MO',
  'FREQ=WEEKLY;BYDAY=XX', 'FREQ=WEEKLY;INTERVAL=1;BYDAY=MO', 'FREQ=WEEKLY;INTERVAL=3;BYDAY=MO',
  'FREQ=DAILY;UNTIL=20261228T000000Z', 'FREQ=DAILY;UNTIL=20270230',
  'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;WKST=SU', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;WKST=XX',
  'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;WKST=', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO;WKST=TH',
  'FREQ=WEEKLY;BYDAY=MO,WE;WKST=TH', 'FREQ=WEEKLY;INTERVAL=2;WKST=TH;BYDAY=MO,WE',
  'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;UNTIL=20270107;WKST=TH', 'FREQ=DAILY;WKST=TH',
  -- The start (a Monday) must be the first occurrence.
  'FREQ=WEEKLY;BYDAY=TU', 'FREQ=DAILY;UNTIL=20261227'
]) rule;

select throws_ok(
  format('insert into public.occurrence_states (item_id, occurrence_key)
    values (''20000000-0000-4000-8000-00000000000a'', %L)', key),
  '23514', null, 'rejects the key ' || key)
from unnest(array['', 'x', '2027-02-29', '2027-1-1', '1026-12-28']) key;

select throws_ok(
  'insert into public.reminders (item_id, type, ' || rest,
  '23514', null, 'reminder: ' || rest)
from (select replace(r, '(', '(''20000000-0000-4000-8000-00000000000a'', ') as rest from unnest(array[
  'minutes_before) values (''relative'', 40321)',
  'days_before) values (''relative'', 1)',
  'days_before, at_time) values (''all_day'', 1, ''24:00'')',
  'days_before, at_time) values (''all_day'', 29, ''09:00'')',
  'remind_at) values (''absolute'', ''infinity'')'
]) r) reminders;
select throws_ok(
  $$insert into public.reminders (item_id, type, minutes_before)
    select '20000000-0000-4000-8000-00000000000a', 'relative', n from generate_series(11, 20) n$$,
  '23514', null, 'an item has at most 10 reminders');

-- Dates of a series. tests/db/occurrences.test.ts compares many more with the code of the app.
select is(private.is_occurrence('2026-01-31', rule, day::date), expected, rule || ' on ' || day)
from (values
  ('FREQ=MONTHLY', '2026-03-31', true), ('FREQ=MONTHLY', '2026-03-30', false),
  ('FREQ=MONTHLY', '2026-03-01', false), ('FREQ=MONTHLY', '2025-12-31', false),
  ('FREQ=YEARLY', '2027-01-31', true), ('FREQ=YEARLY', '2027-01-30', false),
  ('FREQ=YEARLY', '2026-03-31', false),
  ('FREQ=DAILY;UNTIL=20260202', '2026-02-02', true), ('FREQ=DAILY;UNTIL=20260202', '2026-02-03', false)
) as t (rule, day, expected);

-- Weeks start on Sunday. From Monday 28 December 2026, the Sunday six days later is in the next week.
select is(private.is_occurrence('2026-12-28', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,SU', day::date), expected,
  'every second week from Sunday, on ' || day)
from (values
  ('2026-12-27', false), ('2026-12-28', true), ('2027-01-03', false), ('2027-01-04', false),
  ('2027-01-10', true), ('2027-01-11', true), ('2027-01-17', false)
) as t (day, expected);
select is((select array_agg(on_date order by number) from private.list_occurrences(
    '2026-12-28', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,SU', '2026-12-01', '2027-01-31')),
  '{2026-12-28,2027-01-10,2027-01-11,2027-01-24,2027-01-25}'::date[], 'and in the list of dates');
-- The weeks of a series that moved by four days start on Thursday.
select is((select array_agg(on_date order by number) from private.list_occurrences(
    '2027-01-01', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=FR,SU;WKST=TH', '2026-12-01', '2027-01-31')),
  '{2027-01-01,2027-01-03,2027-01-15,2027-01-17,2027-01-29,2027-01-31}'::date[], 'every second week from Thursday');
select ok((select provolatile = 'i' and not prosecdef and proconfig = array['search_path=""']
    and has_function_privilege('authenticated', oid, 'EXECUTE')
    and has_function_privilege('service_role', oid, 'EXECUTE')
  from pg_proc where oid = name::regprocedure),
  name || ' is immutable, has an empty search_path and can be executed by those who write items')
from unnest(array['private.is_occurrence(date, text, date)', 'private.is_rrule(text)']) name;

-- rev ----------------------------------------------------------------------------------------------
create function pg_temp.bump_of(sql text) returns integer language plpgsql as $$
declare
  before integer := (select rev from public.items where id = '20000000-0000-4000-8000-00000000000a');
begin
  execute sql;
  return (select rev from public.items where id = '20000000-0000-4000-8000-00000000000a') - before;
end;
$$;

select is(pg_temp.bump_of(sql), 1, 'raises rev: ' || sql) from unnest(array[
  'update public.items set title = ''New''',
  'update public.items set start_at = ''2026-12-28 10:00+07''',
  'update public.items set rrule = ''FREQ=MONTHLY''',
  'update public.items set timezone = ''Asia/Tokyo''',
  'update public.items set deleted_at = now()',
  'update public.items set deleted_at = null',
  'insert into public.reminders (item_id, type, minutes_before) values (''20000000-0000-4000-8000-00000000000a'', ''relative'', 5)',
  'delete from public.reminders where minutes_before = 5',
  'insert into public.occurrence_states (item_id, occurrence_key) values (''20000000-0000-4000-8000-00000000000a'', ''2027-01-28'')',
  'update public.occurrence_states set is_cancelled = true where occurrence_key = ''2027-01-28''',
  'delete from public.occurrence_states where occurrence_key = ''2027-01-28'''
]) sql;
select is(pg_temp.bump_of(sql), 0, 'does not raise rev: ' || sql) from unnest(array[
  'update public.items set notes = ''n'', location = ''l'', url = ''http://example.com'', course = ''c'', priority = 1',
  'update public.items set title = title',
  'delete from public.reminders where minutes_before = 999'
]) sql;

insert into public.categories (name, color, kind) values ('Project', '#AF52DE', 'task');
select is(
  pg_temp.bump_of('update public.items set category_id = (select id from public.categories where name = ''Project'')'),
  1, 'raises rev: another category');

-- Times. Everything here is one transaction, so now() stays the same and the old values must be older.
create function pg_temp.set_old() returns void language plpgsql as $$
begin
  alter table public.items disable trigger user;
  alter table public.categories disable trigger user;
  alter table public.user_settings disable trigger user;
  alter table public.occurrence_states disable trigger user;
  update public.items set rev_changed_at = '2026-01-01', updated_at = '2026-01-01';
  update public.categories set updated_at = '2026-01-01';
  update public.user_settings set updated_at = '2026-01-01';
  update public.occurrence_states set updated_at = '2026-01-01';
  alter table public.items enable trigger user;
  alter table public.categories enable trigger user;
  alter table public.user_settings enable trigger user;
  alter table public.occurrence_states enable trigger user;
end;
$$;
-- Runs the statement as A on old rows and tells whether the column is now up to date.
create function pg_temp.sets_time(sql text, table_name text, column_name text)
returns boolean language plpgsql as $$
declare result boolean;
begin
  reset role;
  perform pg_temp.set_old();
  set local role authenticated;
  execute sql;
  execute format('select bool_and(%I = now()) from public.%I', column_name, table_name) into result;
  return result;
end;
$$;
select ok(pg_temp.sets_time(sql, changed_table, changed_column), 'sets ' || changed_column || ': ' || sql)
from (values
  ('update public.items set title = ''Newer''', 'items', 'rev_changed_at'),
  ('insert into public.reminders (item_id, type, minutes_before) values (''20000000-0000-4000-8000-00000000000a'', ''relative'', 7)',
    'items', 'rev_changed_at'),
  ('update public.occurrence_states set completed_at = now()', 'items', 'rev_changed_at'),
  ('update public.items set notes = ''Newer''', 'items', 'updated_at'),
  ('update public.categories set color = ''#000000''', 'categories', 'updated_at'),
  ('update public.user_settings set timezone = ''UTC''', 'user_settings', 'updated_at'),
  ('update public.occurrence_states set completed_at = now()', 'occurrence_states', 'updated_at')
) as t (sql, changed_table, changed_column);
select ok(not pg_temp.sets_time('update public.items set notes = ''Newest''', 'items', 'rev_changed_at'),
  'notes do not set rev_changed_at');

update public.items set deleted_at = '1999-01-01';
select ok((select deleted_at = now() from public.items), 'the client cannot choose the time of deletion');

-- The dispatcher -----------------------------------------------------------------------------------
reset role;
alter table public.items disable trigger track_changes;
update public.items set updated_at = '2026-01-01' where id = '20000000-0000-4000-8000-00000000000a';
alter table public.items enable trigger track_changes;

set local role service_role;
select is(
  pg_temp.bump_of('update public.items set jobs_rev = rev, jobs_built_until = now()'), 0,
  'the update of the dispatcher does not raise rev');
select ok(
  (select jobs_rev = rev and updated_at = '2026-01-01' from public.items
    where id = '20000000-0000-4000-8000-00000000000a'),
  'and does not count as an edit');
select throws_ok('update public.items set title = ''x''', '42501', null, 'the server cannot edit items');
select is((select count(*)::integer from public.notification_jobs), 2, 'the server reads all jobs');
select isnt_empty('update public.notification_jobs set status = ''sent'' returning 1', 'and updates them');
select isnt_empty('delete from public.notification_deliveries returning 1', 'and deletes deliveries');

reset role;
delete from auth.users where id = '00000000-0000-4000-8000-00000000000b';
select results_eq(
  format('select distinct user_id from public.%I', t),
  $$values ('00000000-0000-4000-8000-00000000000a'::uuid)$$,
  'deleting B leaves only rows of A in ' || t)
from pg_temp.tables(false) t;
select is((select count(*)::integer from public.notification_jobs), 1, 'and only the job of A');

select * from finish();
rollback;
