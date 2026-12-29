-- The functions that the app calls to change items.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(229);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000000a', 'a@example.com'),
  ('00000000-0000-4000-8000-00000000000b', 'b@example.com');

create function pg_temp.sign_in(user_id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', user_id)::text, true);
$$;

-- Names for ids, because every call below creates or needs some.
create temporary table names (name text primary key, id uuid not null);
grant all on names to authenticated;
create function pg_temp.id(wanted text) returns uuid language sql as $$
  select id from names where name = wanted;
$$;
create function pg_temp.rev(wanted text) returns integer language sql as $$
  select rev from public.items where id = pg_temp.id(wanted);
$$;

create function pg_temp.category(wanted text) returns uuid language sql as $$
  select id from public.categories where name = wanted;
$$;

-- Creates an item with the given fields and gives its id a name.
create function pg_temp.create_item(new_name text, fields jsonb, category text default 'Homework')
returns void language sql as $$
  insert into names select new_name, id from public.save_item(
    jsonb_build_object('category_id', pg_temp.category(category), 'title', new_name) || fields)
  on conflict (name) do update set id = excluded.id;
$$;
create function pg_temp.update_item(wanted text, fields jsonb) returns setof public.items language sql as $$
  select * from public.save_item(
    jsonb_build_object('id', pg_temp.id(wanted), 'expected_rev', pg_temp.rev(wanted)) || fields);
$$;
create function pg_temp.complete(wanted text, variadic keys text[]) returns void language plpgsql as $$
declare key text;
begin
  foreach key in array keys loop
    perform public.set_occurrence_completed(pg_temp.id(wanted), key, true);
  end loop;
end;
$$;
-- For example "2026-12-07 done, 2026-12-14 cancelled"
create function pg_temp.states(wanted text) returns text language sql as $$
  select coalesce(string_agg(occurrence_key
    || case when completed_at is not null then ' done' else '' end
    || case when is_cancelled then ' cancelled' else '' end, ', ' order by occurrence_key), '')
  from public.occurrence_states where item_id = pg_temp.id(wanted);
$$;
create function pg_temp.reminders(wanted text) returns text language sql as $$
  select coalesce(string_agg(concat_ws(' ', type, minutes_before, days_before, at_time, remind_at at time zone 'UTC'),
    ', ' order by type, minutes_before, days_before), '')
  from public.reminders where item_id = pg_temp.id(wanted);
$$;
create function pg_temp.timed(start_at text) returns jsonb language sql as $$
  select jsonb_build_object('all_day', false, 'start_at', start_at, 'end_at', null,
    'start_date', null, 'end_date', null);
$$;
create function pg_temp.on_day(day text) returns jsonb language sql as $$
  select jsonb_build_object('all_day', true, 'start_at', null, 'end_at', null,
    'start_date', day, 'end_date', day);
$$;
-- Everything the user can see
create function pg_temp.snapshot() returns text language sql as $$
  select md5(concat(
    (select jsonb_agg(to_jsonb(t) order by id) from public.items t),
    (select jsonb_agg(to_jsonb(t) order by id) from public.reminders t),
    (select jsonb_agg(to_jsonb(t) order by item_id, occurrence_key) from public.occurrence_states t)));
$$;

-- Without a login ----------------------------------------------------------------------------------
set local role anon;
select throws_ok('select public.' || call, '42501', null, 'anon cannot call ' || call) from unnest(array[
  'bootstrap_user()', 'save_item(''{}'')', 'set_item_deleted(gen_random_uuid(), true, 1)',
  'set_occurrence_completed(gen_random_uuid(), ''single'', true)',
  'edit_occurrence(gen_random_uuid(), ''2026-12-28'', ''this_only'', 1, ''{}'')',
  'delete_occurrence(gen_random_uuid(), ''2026-12-28'', ''this_only'', 1)',
  'restore_occurrence(gen_random_uuid(), ''2026-12-28'', 1)'
]) call;

-- bootstrap_user -----------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.sign_in('00000000-0000-4000-8000-00000000000b');
select public.bootstrap_user();
select pg_temp.create_item('item of B', pg_temp.on_day('2026-12-07') || '{"rrule": "FREQ=DAILY"}');

select pg_temp.sign_in('00000000-0000-4000-8000-00000000000a');
select public.bootstrap_user();
select results_eq(
  'select name, kind, color, default_minutes_before from public.categories order by sort_order',
  $$values ('Homework', 'task', '#007AFF', '{1440,120}'::integer[]),
    ('Project', 'task', '#AF52DE', '{10080,1440}'),
    ('Meeting', 'event', '#34C759', '{15}'),
    ('Exam', 'event', '#FF3B30', '{10080,1440,60}'),
    ('Event', 'event', '#FF9500', '{60}')$$,
  'a new user gets the default categories');
select results_eq('select timezone, all_day_alert_time from public.user_settings',
  $$values ('Asia/Bangkok', '09:00'::time)$$, 'and settings');
delete from public.categories where name = 'Event';
update public.user_settings set timezone = 'Asia/Tokyo';
select public.bootstrap_user();
select is((select count(*)::integer from public.categories), 4, 'a second call adds nothing');
select is((select timezone from public.user_settings), 'Asia/Tokyo', 'and keeps the settings');

-- save_item: create --------------------------------------------------------------------------------
select lives_ok($$select pg_temp.create_item('task', pg_temp.timed('2026-12-28T09:00:00+07:00')
  || '{"reminders": [{"type": "relative", "minutes_before": 10}, {"type": "relative", "minutes_before": 10},
    {"type": "absolute", "remind_at": "2026-12-27T02:00:00Z"}]}')$$, 'creates an item with reminders');
select results_eq(
  $$select user_id, kind, title, notes, priority, timezone, deleted_at from public.items where id = pg_temp.id('task')$$,
  $$values ('00000000-0000-4000-8000-00000000000a'::uuid, 'task', 'task', '', 0::smallint, 'Asia/Tokyo', null::timestamptz)$$,
  'with the defaults, the kind of the category and the timezone of the settings');
select is(pg_temp.reminders('task'), 'absolute 2026-12-27 02:00:00, relative 10', 'and without duplicate reminders');
select lives_ok($$select pg_temp.create_item('undated',
  '{"reminders": [{"type": "absolute", "remind_at": "2026-12-27T02:00:00Z"}]}')$$,
  'a task without a date can have an alert at a time');
select is(
  (select id from public.save_item(jsonb_build_object('id', '20000000-0000-4000-8000-000000000001',
    'category_id', pg_temp.category('Homework'), 'title', 'Own id'))),
  '20000000-0000-4000-8000-000000000001'::uuid, 'a new item can bring its own id');
select throws_ok($$select public.save_item(jsonb_build_object('id', '20000000-0000-4000-8000-000000000001',
    'category_id', pg_temp.category('Homework'), 'title', 'Own id'))$$,
  '23505', null, 'so sending it twice creates one item');

select throws_ok(format('select pg_temp.create_item(''x'', %L, %L)', fields, category), code, null, description)
from (values
  ('{"title": " "}', 'Homework', '23514', 'a title is required'),
  ('{}', 'Exam', '23514', 'an event needs a time'),
  ('{"category_id": "10000000-0000-4000-8000-000000000001"}', 'Exam', 'PT404', 'the category must exist'),
  ('{"rev": 5}', 'Homework', '22023', 'unknown fields are rejected'),
  ('{"user_id": "00000000-0000-4000-8000-00000000000b"}', 'Homework', '22023', 'also the owner'),
  ('{"reminders": [{"type": "relative", "minutes_before": 5}]}', 'Homework', '23514',
    'no relative alert without a date'),
  ('{"all_day": true, "start_date": "2026-12-28", "end_date": "2026-12-28", "reminders": [{"type": "relative", "minutes_before": 5}]}',
    'Homework', '23514', 'no relative alert for an all-day item'),
  ('{"start_at": "2026-12-28T09:00:00Z", "reminders": [{"type": "all_day", "days_before": 1, "at_time": "09:00"}]}',
    'Homework', '23514', 'no all-day alert for a timed item'),
  ('{"start_at": "2026-12-28T09:00:00Z", "rrule": "FREQ=DAILY", "reminders": [{"type": "absolute", "remind_at": "2026-12-27T02:00:00Z"}]}',
    'Homework', '23514', 'no absolute alert for a series')
) as t (fields, category, code, description);
select throws_ok(
  format('select public.save_item(%L)', jsonb_build_object('title', 'x', 'category_id',
    (select '10000000-0000-4000-8000-00000000000b'))),
  'PT404', null, 'a category of someone else looks like none');

-- save_item: update --------------------------------------------------------------------------------
select is((select rev from pg_temp.update_item('task', '{"notes": "Page 4"}')), pg_temp.rev('task'),
  'returns the item with its current rev');
create temporary table saved as select rev, updated_at from public.items where id = pg_temp.id('task');
select results_eq(
  $$select title, notes, start_at from public.items where id = pg_temp.id('task')$$,
  $$values ('task', 'Page 4', '2026-12-28 02:00+00'::timestamptz)$$, 'missing fields keep their value');
select is(pg_temp.reminders('task'), 'absolute 2026-12-27 02:00:00, relative 10', 'missing reminders too');
select is(
  (select rev from pg_temp.update_item('task', '{"reminders": [{"type": "relative", "minutes_before": 10},
    {"type": "absolute", "remind_at": "2026-12-27T02:00:00Z"}]}')),
  (select rev from saved), 'the same reminders do not raise rev');
select throws_ok($$select pg_temp.update_item('task', pg_temp.on_day('2026-12-28'))$$, '23514', null,
  'the old reminders must fit the new schedule');
select lives_ok($$select pg_temp.update_item('task', pg_temp.on_day('2026-12-28')
  || '{"reminders": [{"type": "all_day", "days_before": 1, "at_time": "09:00"}]}')$$,
  'schedule and reminders can change together');
select is(pg_temp.reminders('task'), 'all_day 1 09:00:00', 'the reminders were replaced');

select throws_ok(
  format('select public.save_item(%L)', jsonb_build_object('id', pg_temp.id('task'),
    'expected_rev', (select rev from saved), 'title', 'Stale')),
  'PT409', 'This item was changed on another device.', 'an old rev is a conflict');
select throws_ok(
  format('select public.save_item(%L)', jsonb_build_object('id', pg_temp.id('task'),
    'expected_rev', pg_temp.rev('task'), 'expected_updated_at', '2026-01-01T00:00:00Z', 'notes', 'Stale')),
  'PT409', 'This item was changed on another device.', 'an old updated_at is a conflict');
select lives_ok(
  format('select public.save_item(%L)', jsonb_build_object('id', pg_temp.id('task'),
    'expected_rev', pg_temp.rev('task'), 'expected_updated_at',
    (select updated_at from public.items where id = pg_temp.id('task')))),
  'the current updated_at is fine');

-- Another user -------------------------------------------------------------------------------------
select throws_ok(format('select public.' || call, pg_temp.id('item of B')), 'PT404', null, 'A cannot call ' || call)
from unnest(array[
  'save_item(jsonb_build_object(''id'', %L, ''expected_rev'', 1, ''title'', ''x''))',
  'set_item_deleted(%L, true, 1)',
  'set_occurrence_completed(%L, ''2026-12-07'', true)',
  'edit_occurrence(%L, ''2026-12-07'', ''this_only'', 1, pg_temp.on_day(''2026-12-08''))',
  'delete_occurrence(%L, ''2026-12-07'', ''all_future'', 1)',
  'restore_occurrence(%L, ''2026-12-07'', 1)'
]) call;

-- set_item_deleted ---------------------------------------------------------------------------------
select throws_ok($$select public.set_item_deleted(pg_temp.id('task'), true, 0)$$, 'PT409', null,
  'deleting checks rev');
select throws_ok($$select public.set_item_deleted(pg_temp.id('task'), true, null)$$, '22023', null,
  'and requires it');
select isnt((select deleted_at from public.set_item_deleted(pg_temp.id('task'), true, pg_temp.rev('task'))),
  null, 'moves an item to the trash');
select pg_temp.create_item('trash', pg_temp.on_day('2026-12-07') || '{"rrule": "FREQ=DAILY"}');
select public.set_item_deleted(pg_temp.id('trash'), true, pg_temp.rev('trash'));
select throws_ok(call, 'PT404', 'This item was deleted.', 'not for a deleted item: ' || call) from unnest(array[
  $$select pg_temp.update_item('task', '{"title": "x"}')$$,
  $$select pg_temp.complete('task', 'single')$$,
  $$select public.edit_occurrence(pg_temp.id('trash'), '2026-12-08', 'this_only', pg_temp.rev('trash'),
    pg_temp.on_day('2026-12-09'))$$,
  $$select public.delete_occurrence(pg_temp.id('trash'), '2026-12-08', 'this_only', pg_temp.rev('trash'))$$,
  $$select public.restore_occurrence(pg_temp.id('trash'), '2026-12-08', pg_temp.rev('trash'))$$
]) call;
select is((select deleted_at from public.set_item_deleted(pg_temp.id('task'), false, pg_temp.rev('task'))),
  null, 'and brings it back');
select is(pg_temp.reminders('task'), 'all_day 1 09:00:00', 'with its reminders');

-- set_occurrence_completed -------------------------------------------------------------------------
select pg_temp.create_item('event', '{"start_at": "2026-12-28T02:00:00Z", "end_at": "2026-12-28T03:00:00Z"}', 'Exam');
select pg_temp.create_item('fortnight',
  pg_temp.on_day('2026-12-07') || '{"rrule": "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH;UNTIL=20270107"}');
select throws_ok($$select pg_temp.complete('event', 'single')$$, '22023', null, 'an event cannot be completed');
select throws_ok(format('select pg_temp.complete(%L, %L)', item, key), '22023', null, item || ' has no occurrence ' || key)
from (values ('task', '2026-12-28'), ('task', ''), ('fortnight', 'single'), ('fortnight', '2026-12-32'),
  ('fortnight', '2026-12-06'), ('fortnight', '2026-12-08'), ('fortnight', '2026-12-14'),
  ('fortnight', '2027-01-18'), ('fortnight', null)) as t (item, key);
select lives_ok($$select pg_temp.complete('fortnight', '2026-12-07', '2026-12-10', '2026-12-21', '2027-01-07')$$,
  'every date of the series can be completed, including the last day');
select is(pg_temp.rev('fortnight') - 1, 4, 'which raises rev each time');
select pg_temp.complete('fortnight', '2026-12-07');
select is(pg_temp.rev('fortnight') - 1, 4, 'but not when it was completed already');
select public.set_occurrence_completed(pg_temp.id('fortnight'), '2026-12-10', false);
select is(pg_temp.states('fortnight'), '2026-12-07 done, 2026-12-21 done, 2027-01-07 done', 'can be undone');

-- From single to repeating and back ----------------------------------------------------------------
select pg_temp.create_item('chore', pg_temp.timed('2026-12-07T20:00:00Z') || '{"timezone": "Asia/Bangkok"}');
select pg_temp.complete('chore', 'single');
select pg_temp.update_item('chore', '{"rrule": "FREQ=DAILY"}');
select is(pg_temp.states('chore'), '2026-12-08 done', 'the state moves to the first occurrence, by local date');
select pg_temp.complete('chore', '2026-12-10');
select pg_temp.update_item('chore', '{"notes": "x", "rrule": "FREQ=WEEKLY;BYDAY=TU,TH"}');
select is(pg_temp.states('chore'), '2026-12-08 done, 2026-12-10 done', 'another rule keeps the states');
select pg_temp.update_item('chore', '{"rrule": null}');
select is(pg_temp.states('chore'), 'single done', 'back to single keeps the state of the first occurrence');
select pg_temp.update_item('chore', jsonb_build_object('category_id', pg_temp.category('Exam'),
  'end_at', '2026-12-07T21:00:00Z'));
select is(pg_temp.states('chore'), '', 'a task that becomes an event is no longer completed');

-- Series for the tests below: Mondays from 7 December, with a completed and a cancelled occurrence on
-- both sides of 28 December.
create function pg_temp.create_series(name text) returns void language plpgsql as $$
begin
  perform pg_temp.create_item(name, pg_temp.timed('2026-12-07T09:00:00+07:00')
    || '{"timezone": "Asia/Bangkok", "rrule": "FREQ=WEEKLY;BYDAY=MO", "notes": "Room 1",
      "reminders": [{"type": "relative", "minutes_before": 30}]}');
  perform pg_temp.complete(name, '2026-12-07', '2026-12-28', '2027-01-11');
  perform public.delete_occurrence(pg_temp.id(name), key, 'this_only', pg_temp.rev(name))
    from unnest(array['2026-12-14', '2027-01-04']) key;
end;
$$;
-- Edits an occurrence and names the item that now has it.
create function pg_temp.edit(series text, key text, scope text, fields jsonb, new_name text)
returns integer language plpgsql as $$
declare ids uuid[];
begin
  select array_agg(id) into ids from public.edit_occurrence(
    pg_temp.id(series), key, scope, pg_temp.rev(series), fields);
  insert into names values (new_name, ids[1]) on conflict (name) do update set id = excluded.id;
  return cardinality(ids);
end;
$$;

-- edit_occurrence: this_only -----------------------------------------------------------------------
select pg_temp.create_series('s1');
select is(pg_temp.states('s1'),
  '2026-12-07 done, 2026-12-14 cancelled, 2026-12-28 done, 2027-01-04 cancelled, 2027-01-11 done',
  'delete_occurrence with this_only cancels');
select is(pg_temp.edit('s1', '2026-12-28', 'this_only',
  pg_temp.timed('2026-12-29T10:00:00+07:00') || '{"title": "Moved"}', 'n1'), 2, 'returns both items');
select results_eq(
  $$select title, notes, start_at, rrule from public.items where id = pg_temp.id('n1')$$,
  $$values ('Moved', 'Room 1', '2026-12-29 10:00+07'::timestamptz, null)$$, 'creates a single item');
select is(pg_temp.states('n1'), 'single done', 'which is completed like the occurrence was');
select is(pg_temp.reminders('n1'), 'relative 30', 'and has the same reminders');
select is(pg_temp.states('s1'),
  '2026-12-07 done, 2026-12-14 cancelled, 2026-12-28 done cancelled, 2027-01-04 cancelled, 2027-01-11 done',
  'and changes only that occurrence in the series');
select is((select rrule from public.items where id = pg_temp.id('s1')), 'FREQ=WEEKLY;BYDAY=MO', 'the rule stays');

-- With an id from the app, a repeated request cannot create the item twice.
select pg_temp.create_series('i1');
create temporary table edits as select name, id, pg_temp.rev('i1') as rev
from (values ('this_only', '20000000-0000-4000-8000-000000000011'::uuid),
  ('all_future', '20000000-0000-4000-8000-000000000012')) as t (name, id);
select is((select array_agg(id) from public.edit_occurrence(pg_temp.id('i1'), '2026-12-28', scope, pg_temp.rev('i1'),
    pg_temp.timed('2026-12-28T10:00:00+07:00'), p_new_id => edits.id)),
  array[edits.id, pg_temp.id('i1')], scope || ' gives the new item the id of the app')
from (values ('this_only')) as t (scope) join edits on name = scope;
select throws_ok(format('select public.edit_occurrence(pg_temp.id(''i1''), %L, %L, %s, pg_temp.timed(''2026-12-28T10:00:00+07:00''), p_new_id => %L)',
  key, 'this_only', case when is_old then (select rev from edits where name = 'this_only') else pg_temp.rev('i1') end,
  '20000000-0000-4000-8000-000000000011'), code, null, description)
from (values
  ('2026-12-28', true, 'PT409', 'the same request again is a conflict'),
  ('2026-12-28', false, 'PT404', 'also with the new rev the occurrence is gone'),
  ('2026-12-21', false, '23505', 'the id cannot be used twice')
) as t (key, is_old, code, description);
select is((select array_agg(id) from public.edit_occurrence(pg_temp.id('i1'), '2026-12-21', 'all_future', pg_temp.rev('i1'),
    pg_temp.timed('2026-12-21T10:00:00+07:00'), p_new_id => '20000000-0000-4000-8000-000000000012')),
  array['20000000-0000-4000-8000-000000000012'::uuid, pg_temp.id('i1')], 'all_future too');
select is((select array_agg(id) from public.edit_occurrence(pg_temp.id('i1'), '2026-12-07', 'all_future', pg_temp.rev('i1'),
    pg_temp.timed('2026-12-07T10:00:00+07:00'), p_new_id => '20000000-0000-4000-8000-000000000013')),
  array[pg_temp.id('i1')], 'which is not needed when the item itself changes');

-- edit_occurrence: all_future ----------------------------------------------------------------------
select pg_temp.create_series('s2');
select is(pg_temp.edit('s2', '2026-12-28', 'all_future', pg_temp.timed('2026-12-29T10:00:00+07:00')
  || '{"rrule": "FREQ=WEEKLY;BYDAY=TU", "reminders": []}', 'n2'), 2, 'returns both items');
select is((select rrule from public.items where id = pg_temp.id('s2')), 'FREQ=WEEKLY;BYDAY=MO;UNTIL=20261227',
  'the old series ends on the day before');
select is(pg_temp.states('s2'), '2026-12-07 done, 2026-12-14 cancelled', 'and keeps its history');
select is(pg_temp.reminders('s2') || '|' || pg_temp.reminders('n2'), 'relative 30|', 'and its reminders');
select is(pg_temp.states('n2'), '2026-12-29 done, 2027-01-05 cancelled, 2027-01-12 done',
  'the later states move with the occurrences');

select pg_temp.create_series('s3');
select pg_temp.edit('s3', '2026-12-28', 'all_future', pg_temp.timed('2026-12-28T15:00:00+07:00'), 'n3');
select is(pg_temp.states('n3'), '2026-12-28 done, 2027-01-04 cancelled, 2027-01-11 done',
  'the states keep their dates when only the time changes');
select is((select rrule from public.items where id = pg_temp.id('n3')), 'FREQ=WEEKLY;BYDAY=MO', 'a missing rule is kept');
select pg_temp.edit('n3', '2027-01-18', 'all_future', pg_temp.timed('2027-01-18T16:00:00+07:00'), 'n3b');
select is((select rrule from public.items where id = pg_temp.id('n3')), 'FREQ=WEEKLY;BYDAY=MO;UNTIL=20270117',
  'a series can be split again');

select pg_temp.create_series('s4');
select is(pg_temp.edit('s4', '2026-12-07', 'all_future', pg_temp.timed('2026-12-08T09:00:00+07:00')
  || '{"rrule": "FREQ=WEEKLY;BYDAY=TU"}', 'n4'), 1, 'from the first occurrence there is one item');
select is(pg_temp.id('n4'), pg_temp.id('s4'), 'which is the same one');
select is(pg_temp.states('s4'),
  '2026-12-08 done, 2026-12-15 cancelled, 2026-12-29 done, 2027-01-05 cancelled, 2027-01-12 done', 'with all its states');

select pg_temp.create_series('s5');
select public.delete_occurrence(pg_temp.id('s5'), '2026-12-07', 'this_only', pg_temp.rev('s5'));
select is(pg_temp.edit('s5', '2026-12-21', 'all_future', pg_temp.timed('2026-12-21T10:00:00+07:00'), 'n5'), 1,
  'no empty series remains when all earlier occurrences are cancelled');
select is(pg_temp.states('s5'), '2026-12-28 done, 2027-01-04 cancelled, 2027-01-11 done', 'nor their states');

select pg_temp.create_series('s6');
select pg_temp.edit('s6', '2026-12-28', 'all_future', pg_temp.timed('2026-12-28T09:00:00+07:00') || '{"rrule": null}', 'n6');
select is(pg_temp.states('n6'), 'single done', 'a series can end in a single item');
select is(pg_temp.states('s6'), '2026-12-07 done, 2026-12-14 cancelled', 'after its history');

-- delete_occurrence --------------------------------------------------------------------------------
select pg_temp.create_series('s7');
select is((select deleted_at from public.delete_occurrence(pg_temp.id('s7'), '2026-12-28', 'all_future', pg_temp.rev('s7'))),
  null, 'all_future keeps the earlier occurrences');
select is((select rrule from public.items where id = pg_temp.id('s7')), 'FREQ=WEEKLY;BYDAY=MO;UNTIL=20261227',
  'the series ends on the day before');
select is(pg_temp.states('s7'),
  '2026-12-07 done, 2026-12-14 cancelled, 2026-12-28 done, 2027-01-04 cancelled, 2027-01-11 done',
  'and all states stay, for undo');
select isnt((select deleted_at from public.delete_occurrence(pg_temp.id('s7'), '2026-12-07', 'all_future', pg_temp.rev('s7'))),
  null, 'from the first occurrence the whole item goes to the trash');
select public.set_item_deleted(pg_temp.id('s7'), false, pg_temp.rev('s7'));
select is((select deleted_at from public.delete_occurrence(pg_temp.id('s7'), '2026-12-21', 'this_only', pg_temp.rev('s7'))),
  null, 'this_only keeps the item while something is left');
select isnt((select deleted_at from public.delete_occurrence(pg_temp.id('s7'), '2026-12-07', 'this_only', pg_temp.rev('s7'))),
  null, 'the last occurrence takes the item with it');
select is(left(pg_temp.states('s7'), 15), '2026-12-07 done', 'but is not cancelled');
select public.set_item_deleted(pg_temp.id('s7'), false, pg_temp.rev('s7'));
select lives_ok($$select public.set_occurrence_completed(pg_temp.id('s7'), '2026-12-07', false)$$,
  'so undo brings it back');
select is(pg_temp.edit('s7', '2026-12-07', 'this_only', pg_temp.timed('2026-12-08T09:00:00+07:00'), 'n7'), 2,
  'editing the last occurrence creates an item');
select isnt((select deleted_at from public.items where id = pg_temp.id('s7')), null, 'and moves the series to the trash');
select public.set_item_deleted(pg_temp.id('s7'), false, pg_temp.rev('s7'));
select lives_ok($$select pg_temp.complete('s7', '2026-12-07')$$, 'from where it also comes back with its occurrence');

-- Undo of all_future: save the previous rule.
select pg_temp.create_series('u1');
create temporary table before_delete as select pg_temp.states('u1') as states;
select public.delete_occurrence(pg_temp.id('u1'), '2026-12-28', 'all_future', pg_temp.rev('u1'));
select throws_ok(format('select pg_temp.complete(''u1'', %L)', key), '22023', null, 'after the end there is no ' || key)
from unnest(array['2026-12-28', '2027-01-04', '2027-01-18']) key;
select pg_temp.update_item('u1', '{"rrule": "FREQ=WEEKLY;BYDAY=MO"}');
select is(pg_temp.states('u1'), (select states from before_delete),
  'undo brings back completed and cancelled later occurrences');
select throws_ok($$select pg_temp.complete('u1', '2027-01-04')$$, 'PT404', null, 'the cancelled one is still cancelled');

-- Undo of this_only
select pg_temp.create_series('r1');
create temporary table before_restore as select pg_temp.states('r1') as states,
  (select completed_at from public.occurrence_states where item_id = pg_temp.id('r1') and occurrence_key = '2026-12-28') as at;
update public.occurrence_states set completed_at = '2026-12-20T03:04:05Z'
  where item_id = pg_temp.id('r1') and occurrence_key = '2026-12-28';
select public.delete_occurrence(pg_temp.id('r1'), key, 'this_only', pg_temp.rev('r1'))
  from unnest(array['2026-12-21', '2026-12-28']) key;
select throws_ok($$select pg_temp.complete('r1', '2026-12-28')$$, 'PT404', null, 'a cancelled occurrence cannot be completed');
select throws_ok($$select public.set_occurrence_completed(pg_temp.id('r1'), '2026-12-28', false)$$, 'PT404', null,
  'nor opened, so it keeps its completion');
select throws_ok(format('select public.restore_occurrence(pg_temp.id(%1$L), %2$L, pg_temp.rev(%1$L) + %3$s)', item, key, rev_offset),
  code, null, 'restore: ' || description)
from (values
  ('r1', '2026-12-28', -1, 'PT409', 'checks rev'),
  ('r1', '2026-12-29', 0, '22023', 'a date without occurrence'),
  ('r1', 'single', 0, '22023', 'a series has no single one'),
  ('r1', null, 0, '22023', 'no key'),
  ('task', 'single', 0, '22023', 'an item that does not repeat')
) as t (item, key, rev_offset, code, description);
select is((select rev from public.restore_occurrence(pg_temp.id('r1'), '2026-12-28', pg_temp.rev('r1'))), pg_temp.rev('r1'),
  'restore_occurrence returns the item with its current rev');
select is((select completed_at from public.occurrence_states where item_id = pg_temp.id('r1') and occurrence_key = '2026-12-28'),
  '2026-12-20T03:04:05Z', 'an occurrence comes back with the time of its completion');
select public.restore_occurrence(pg_temp.id('r1'), '2026-12-21', pg_temp.rev('r1'));
select is(pg_temp.states('r1'), (select states from before_restore), 'and an open one is open again');
select is((select rev from public.restore_occurrence(pg_temp.id('r1'), '2026-12-28', pg_temp.rev('r1'))), pg_temp.rev('r1'),
  'restoring what is there changes nothing');
select is(pg_temp.states('r1'), (select states from before_restore), 'also not its completion');

-- A cancelled occurrence that was completed never becomes a completed one by itself.
select pg_temp.create_series('r2');
select public.delete_occurrence(pg_temp.id('r2'), key, 'this_only', pg_temp.rev('r2'))
  from unnest(array['2026-12-07', '2026-12-28']) key;
select pg_temp.edit('r2', '2026-12-21', 'all_future', pg_temp.timed('2026-12-22T09:00:00+07:00')
  || '{"rrule": "FREQ=WEEKLY;BYDAY=TU"}', 'r2 new');
select is(pg_temp.states('r2 new'), '2026-12-29 done cancelled, 2027-01-05 cancelled, 2027-01-12 done',
  'it moves along and can still be restored');
select pg_temp.create_series('r3');
select public.delete_occurrence(pg_temp.id('r3'), '2026-12-07', 'this_only', pg_temp.rev('r3'));
select pg_temp.update_item('r3', '{"rrule": null}');
select is(pg_temp.states('r3'), '', 'a series that becomes single does not take it over');

-- Undo of completing keeps the time.
select pg_temp.create_item('ticked', '{}');
select public.set_occurrence_completed(pg_temp.id('ticked'), 'single', true, '2026-01-02T03:04:05Z');
select is((select completed_at from public.occurrence_states where item_id = pg_temp.id('ticked')),
  '2026-01-02T03:04:05Z', 'a task can be completed with an earlier time');
select public.set_occurrence_completed(pg_temp.id('ticked'), 'single', true, '2026-01-03T03:04:05Z');
select public.set_occurrence_completed(pg_temp.id('ticked'), 'single', true);
select is((select completed_at from public.occurrence_states where item_id = pg_temp.id('ticked')),
  '2026-01-02T03:04:05Z', 'the first time stays');
select public.set_occurrence_completed(pg_temp.id('ticked'), 'single', false, '2026-01-02T03:04:05Z');
select is(pg_temp.states('ticked'), '', 'opening it ignores the time');
select public.set_occurrence_completed(pg_temp.id('ticked'), 'single', true, now() + interval '1 day');
select is((select completed_at from public.occurrence_states where item_id = pg_temp.id('ticked')), now(),
  'a time in the future becomes now');
select public.set_occurrence_completed(pg_temp.id('ticked'), 'single', false);
select public.set_occurrence_completed(pg_temp.id('ticked'), 'single', true, null);
select is((select completed_at from public.occurrence_states where item_id = pg_temp.id('ticked')), now(),
  'without a time it is now');

-- Both scopes at every position, for tasks and events, all day and timed, with and without an end.
-- Each series has the days from 7 to 11 December, or goes on. The first test edits the occurrence and
-- the second one deletes it and undoes that.
create function pg_temp.schedule(category text, is_timed boolean, day text) returns jsonb language sql as $$
  select case
    when not is_timed then pg_temp.on_day(day)
    else pg_temp.timed(day || 'T09:00:00+07:00') || case when category = 'Exam'
      then jsonb_build_object('end_at', day || 'T10:00:00+07:00') else '{}' end
  end || '{"timezone": "Asia/Bangkok"}';
$$;
create function pg_temp.occurrences(wanted text) returns text language sql as $$
  select coalesce(string_agg(to_char(day, 'DD') || case when s.completed_at is not null then '+' else '' end, ' ' order by day), '')
  from public.items i
    cross join lateral private.list_occurrences(private.first_date(i), i.rrule, '2026-12-01', '2026-12-13') as o (number, day)
    left join public.occurrence_states s on s.item_id = i.id and s.occurrence_key = to_char(day, 'YYYY-MM-DD')
  where i.id = pg_temp.id(wanted) and i.deleted_at is null and s.is_cancelled is not true;
$$;
create function pg_temp.check_scopes(category text, is_timed boolean, is_ending boolean, key text, scope text)
returns text language plpgsql as $$
declare
  v_name text := concat_ws(' ', 'all', category, is_timed, is_ending, key, scope);
  v_rule text := 'FREQ=DAILY' || case when is_ending then ';UNTIL=20261211' else '' end;
  v_before text;
  v_deleted public.items;
  v_undone text;
  v_result text;
begin
  perform pg_temp.create_item(v_name, pg_temp.schedule(category, is_timed, '2026-12-07')
    || jsonb_build_object('rrule', v_rule), category);
  if category = 'Homework' then
    perform pg_temp.complete(v_name, '2026-12-07', '2026-12-09', '2026-12-10');
  end if;
  v_before := pg_temp.states(v_name) || pg_temp.occurrences(v_name);
  select * into v_deleted from public.delete_occurrence(pg_temp.id(v_name), key, scope, pg_temp.rev(v_name));
  v_result := pg_temp.occurrences(v_name);
  if v_deleted.deleted_at is not null then
    perform public.set_item_deleted(v_deleted.id, false, v_deleted.rev);
  elsif scope = 'this_only' then
    perform public.restore_occurrence(v_deleted.id, key, v_deleted.rev);
  else
    perform pg_temp.update_item(v_name, jsonb_build_object('rrule', v_rule));
  end if;
  v_undone := case when pg_temp.states(v_name) || pg_temp.occurrences(v_name) = v_before then 'undone' else 'different' end;

  perform pg_temp.edit(v_name, key, scope, pg_temp.schedule(category, is_timed, key)
    || '{"title": "Changed"}' || case when scope = 'this_only' then '{"rrule": null}' else '{}'::jsonb end, v_name || ' new');
  return concat_ws(' | ', v_result, v_undone, pg_temp.occurrences(v_name), case
    when scope = 'this_only' then coalesce(nullif(pg_temp.states(v_name || ' new'), ''), 'open')
    when pg_temp.id(v_name) = pg_temp.id(v_name || ' new') then 'same item'
    else pg_temp.occurrences(v_name || ' new') end);
end;
$$;
select is(pg_temp.check_scopes(category, is_timed, is_ending, key, scope),
  case when is_ending then replace(expected, ' 12 13', '') else expected end,
  concat_ws(' ', scope, key, category, case when is_timed then 'timed' else 'all day' end, case when is_ending then 'with an end' end))
from unnest(array['Homework', 'Exam']) category, unnest(array[true, false]) is_timed, unnest(array[true, false]) is_ending,
  lateral (values
    ('2026-12-07', 'this_only', '08 09+ 10+ 11 12 13 | undone | 08 09+ 10+ 11 12 13 | single done'),
    ('2026-12-08', 'this_only', '07+ 09+ 10+ 11 12 13 | undone | 07+ 09+ 10+ 11 12 13 | open'),
    ('2026-12-09', 'this_only', '07+ 08 10+ 11 12 13 | undone | 07+ 08 10+ 11 12 13 | single done'),
    ('2026-12-07', 'all_future', ' | undone | 07+ 08 09+ 10+ 11 12 13 | same item'),
    ('2026-12-09', 'all_future', '07+ 08 | undone | 07+ 08 | 09+ 10+ 11 12 13')
  ) as t (key, scope, task_result),
  lateral (select case when category = 'Homework' then task_result
    else replace(replace(task_result, '+', ''), 'single done', 'open') end as expected) as e;

-- The last occurrence that is left
select pg_temp.create_item('last', pg_temp.on_day('2026-12-07') || '{"rrule": "FREQ=DAILY;UNTIL=20261208"}');
select pg_temp.complete('last', '2026-12-08');
select public.delete_occurrence(pg_temp.id('last'), '2026-12-07', 'this_only', pg_temp.rev('last'));
select is(pg_temp.edit('last', '2026-12-08', 'all_future', pg_temp.on_day('2026-12-10') || '{"rrule": "FREQ=DAILY;UNTIL=20261211"}',
  'last new'), 1, 'with all_future the item itself changes');
select is(pg_temp.states('last') || ' ' || pg_temp.occurrences('last'), '2026-12-10 done 10+ 11', 'and keeps the completion');

-- Without undo, the states after the end must not come back with a later edit.
select pg_temp.create_series('u2');
select public.delete_occurrence(pg_temp.id('u2'), '2026-12-28', 'all_future', pg_temp.rev('u2'));
select pg_temp.edit('u2', '2026-12-21', 'all_future',
  pg_temp.timed('2026-12-21T10:00:00+07:00') || '{"rrule": "FREQ=WEEKLY;BYDAY=MO"}', 'v2');
select is(pg_temp.states('u2') || '|' || pg_temp.states('v2'), '2026-12-07 done, 2026-12-14 cancelled|',
  'not after an edit of all future occurrences');
select pg_temp.create_series('u3');
select public.delete_occurrence(pg_temp.id('u3'), '2026-12-28', 'all_future', pg_temp.rev('u3'));
select pg_temp.update_item('u3', '{"rrule": "FREQ=DAILY"}');
select is(pg_temp.states('u3'), '2026-12-07 done, 2026-12-14 cancelled', 'not with another rule');
select pg_temp.create_series('u4');
select public.delete_occurrence(pg_temp.id('u4'), '2026-12-28', 'all_future', pg_temp.rev('u4'));
select pg_temp.update_item('u4', pg_temp.timed('2026-12-08T09:00:00+07:00') || '{"rrule": "FREQ=WEEKLY;BYDAY=TU"}');
select is(pg_temp.states('u4'), '2026-12-08 done, 2026-12-15 cancelled', 'not with another first date');

-- How states find their new date -------------------------------------------------------------------
create function pg_temp.moved(
  new_name text, first_day text, rule text, done text[], cancelled text[], edited text, new_day text, new_rule text,
  category text default 'Homework'
) returns text language plpgsql as $$
begin
  perform pg_temp.create_item(new_name, pg_temp.on_day(first_day) || jsonb_build_object('rrule', rule), category);
  perform pg_temp.complete(new_name, variadic done);
  perform public.delete_occurrence(pg_temp.id(new_name), key, 'this_only', pg_temp.rev(new_name))
    from unnest(cancelled) key;
  perform pg_temp.edit(new_name, edited, 'all_future',
    pg_temp.on_day(new_day) || jsonb_build_object('rrule', new_rule), new_name || ' new');
  return pg_temp.states(new_name || ' new');
end;
$$;
select is(pg_temp.moved('m' || number, first_day, rule, done, cancelled, edited, new_day, new_rule), expected, description)
from (values
  (1, '2026-12-07', 'FREQ=WEEKLY;BYDAY=MO,WE,FR', '{2026-12-09,2026-12-11}'::text[], '{2026-12-16}'::text[],
    '2026-12-07', '2026-12-08', 'FREQ=WEEKLY;BYDAY=TU,WE,FR',
    '2026-12-09 done, 2026-12-11 done, 2026-12-16 cancelled', 'one of three weekdays moves'),
  (2, '2026-12-07', 'FREQ=WEEKLY;BYDAY=MO,WE,FR', '{2026-12-14,2026-12-18}', '{2026-12-16}',
    '2026-12-14', '2026-12-15', 'FREQ=WEEKLY;BYDAY=TU,TH,SA',
    '2026-12-15 done, 2026-12-17 cancelled, 2026-12-19 done', 'all three move, from the middle on'),
  (3, '2026-09-28', 'FREQ=MONTHLY', '{2026-11-28,2027-02-28}', '{2026-12-28}',
    '2026-10-28', '2026-11-02', 'FREQ=MONTHLY',
    '2026-12-02 done, 2027-01-02 cancelled, 2027-03-02 done', 'monthly into the next month'),
  (4, '2026-01-31', 'FREQ=MONTHLY', '{2026-03-31,2026-05-31}', '{}',
    '2026-01-31', '2026-01-30', 'FREQ=MONTHLY',
    '2026-03-30 done, 2026-05-30 done', 'each month keeps its state, also when others were skipped'),
  (5, '2028-02-29', 'FREQ=YEARLY', '{2032-02-29}', '{2036-02-29}',
    '2028-02-29', '2028-03-01', 'FREQ=YEARLY',
    '2032-03-01 done, 2036-03-01 cancelled', 'yearly from 29 February'),
  (6, '2026-12-07', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH', '{2026-12-10,2026-12-21}', '{}',
    '2026-12-07', '2026-12-09', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=WE,SU',
    '2026-12-20 done, 2026-12-23 done', 'every second week'),
  (7, '2026-12-07', 'FREQ=DAILY', '{2026-12-07,2026-12-08,2026-12-09}', '{2026-12-10}',
    '2026-12-07', '2026-12-08', 'FREQ=DAILY',
    '2026-12-08 done, 2026-12-09 done, 2026-12-10 done, 2026-12-11 cancelled', 'neighbours do not collide'),
  (8, '2026-12-07', 'FREQ=DAILY', '{2026-12-07,2026-12-08,2026-12-09}', '{}',
    '2026-12-07', '2026-12-08', 'FREQ=DAILY;UNTIL=20261209',
    '2026-12-08 done, 2026-12-09 done', 'what is after the new end is dropped'),
  (9, '2026-12-07', 'FREQ=DAILY', '{2026-12-07,2026-12-08,2026-12-10,2026-12-11}', '{2026-12-15}',
    '2026-12-07', '2026-12-08', 'FREQ=WEEKLY;BYDAY=TU,FR',
    '2026-12-08 done, 2026-12-11 done, 2026-12-15 cancelled', 'another pattern keeps equal dates'),
  (10, '2026-12-07', 'FREQ=DAILY', '{2026-12-08}', '{}',
    '2026-12-07', '2026-12-08', 'FREQ=WEEKLY;BYDAY=TU',
    '', 'the first date belongs to the edited occurrence, which is open'),
  (11, '2026-12-07', 'FREQ=WEEKLY;BYDAY=MO', '{2026-12-07,2026-12-21}', '{2026-12-14}',
    '2026-12-07', '2026-12-07', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO',
    '2026-12-07 done, 2026-12-21 done', 'every week to every second week'),
  (12, '2026-01-30', 'FREQ=MONTHLY', '{2026-03-30,2026-04-30}', '{2026-05-30}',
    '2026-01-30', '2026-01-31', 'FREQ=MONTHLY',
    '2026-03-31 done, 2026-05-31 cancelled', 'a month without the new day loses its state'),
  (13, '2026-01-31', 'FREQ=MONTHLY', '{2026-05-31,2026-07-31}', '{2026-08-31}',
    '2026-03-31', '2026-03-30', 'FREQ=MONTHLY;UNTIL=20260730',
    '2026-05-30 done, 2026-07-30 done', 'by months from the middle on, up to the new end'),
  (14, '2026-12-31', 'FREQ=YEARLY', '{2027-12-31}', '{2028-12-31}',
    '2026-12-31', '2027-01-01', 'FREQ=YEARLY',
    '2028-01-01 done, 2029-01-01 cancelled', 'yearly into the next year'),
  (15, '2026-12-28', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE', '{2026-12-28,2026-12-30,2027-01-13}', '{2027-01-11}',
    '2026-12-28', '2027-01-01', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=FR,SU;WKST=TH',
    '2027-01-01 done, 2027-01-03 done, 2027-01-15 cancelled, 2027-01-17 done', 'every second week across Sunday'),
  (16, '2027-01-01', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=FR,SU;WKST=TH', '{2027-01-03,2027-01-17,2027-01-29}', '{2027-01-31}',
    '2027-01-15', '2027-01-11', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE',
    '2027-01-13 done, 2027-01-25 done, 2027-01-27 cancelled', 'and back again, from the middle on')
) as t (number, first_day, rule, done, cancelled, edited, new_day, new_rule, expected, description);
select is(pg_temp.states('m16') || ' ' || (select rrule from public.items where id = pg_temp.id('m16')),
  '2027-01-03 done FREQ=WEEKLY;INTERVAL=2;BYDAY=FR,SU;WKST=TH;UNTIL=20270114', 'the history stays, with its weeks');
select pg_temp.create_item('exam', '{"start_at": "2026-12-07T02:00:00Z", "end_at": "2026-12-07T03:00:00Z",
  "timezone": "Asia/Bangkok", "rrule": "FREQ=WEEKLY;BYDAY=MO"}', 'Exam');
select public.delete_occurrence(pg_temp.id('exam'), '2026-12-21', 'this_only', pg_temp.rev('exam'));
select pg_temp.edit('exam', '2026-12-14', 'all_future', '{"all_day": false, "start_at": "2026-12-15T02:00:00Z",
  "end_at": "2026-12-15T03:00:00Z", "start_date": null, "end_date": null, "rrule": "FREQ=WEEKLY;BYDAY=TU"}', 'exam new');
select is(pg_temp.states('exam new'), '2026-12-22 cancelled', 'an event series keeps its cancelled occurrences');

-- The same rules for save_item
select pg_temp.create_item('saved', pg_temp.on_day('2026-12-07') || '{"rrule": "FREQ=WEEKLY;BYDAY=MO,WE"}');
select pg_temp.complete('saved', '2026-12-07', '2026-12-09', '2026-12-16');
select pg_temp.update_item('saved', '{"rrule": "FREQ=WEEKLY;BYDAY=MO,FR"}');
select is(pg_temp.states('saved'), '2026-12-07 done, 2026-12-11 done, 2026-12-18 done',
  'save_item with another rule moves the states');
select pg_temp.update_item('saved', pg_temp.on_day('2026-12-08') || '{"rrule": "FREQ=WEEKLY;BYDAY=TU,FR"}');
select is(pg_temp.states('saved'), '2026-12-08 done, 2026-12-11 done, 2026-12-18 done', 'and with another first date');
select pg_temp.update_item('saved', pg_temp.on_day('2026-12-15'));
select is(pg_temp.states('saved'), '2026-12-15 done, 2026-12-18 done, 2026-12-25 done', 'also with the same rule');
select pg_temp.update_item('saved', '{"rrule": "FREQ=MONTHLY"}');
select is(pg_temp.states('saved'), '2026-12-15 done', 'and drops states without an occurrence');

select pg_temp.create_item('weeks', pg_temp.on_day('2027-01-01') || '{"rrule": "FREQ=WEEKLY;INTERVAL=2;BYDAY=FR,SU;WKST=TH"}');
select pg_temp.complete('weeks', '2027-01-03', '2027-01-15');
select pg_temp.update_item('weeks', '{"rrule": "FREQ=WEEKLY;INTERVAL=2;BYDAY=FR,SU"}');
select is(pg_temp.states('weeks'), '2027-01-10 done, 2027-01-15 done', 'other weeks alone keep the order of the occurrences');

-- A daily series of 30 years with a state on every fifth day
select pg_temp.create_item('long', pg_temp.on_day('1996-12-24') || '{"rrule": "FREQ=DAILY"}');
insert into public.occurrence_states (item_id, occurrence_key, completed_at)
  select pg_temp.id('long'), to_char(date '1996-12-24' + n, 'YYYY-MM-DD'), now() from generate_series(0, 10950, 5) n;
create temporary table started as select clock_timestamp() as at;
select pg_temp.update_item('long', pg_temp.on_day('1996-12-25'));
select ok(clock_timestamp() - (select at from started) < interval '3 seconds', 'moving many states is fast');
select is((select max(occurrence_key) || ' ' || count(*) from public.occurrence_states where item_id = pg_temp.id('long')),
  to_char(date '1996-12-25' + 10950, 'YYYY-MM-DD') || ' 2191', 'and moves all of them');

-- Rejected calls change nothing --------------------------------------------------------------------
select pg_temp.create_series('s8');
create temporary table before as select pg_temp.snapshot() as value;
grant select on before to authenticated;

select throws_ok(format('select public.edit_occurrence(pg_temp.id(%1$L), %2$L, %3$L, pg_temp.rev(%1$L) + %4$s, %5$L)',
  item, key, scope, rev_offset, pg_temp.timed('2026-12-28T10:00:00+07:00') || fields), code, null, description)
from (values
  ('s8', '2026-12-28', 'all_future', -1, '{}'::jsonb, 'PT409', 'editing checks rev'),
  ('s8', '2026-12-29', 'all_future', 0, '{}', '22023', 'a date without occurrence'),
  ('s8', '2026-12-14', 'this_only', 0, '{}', 'PT404', 'a cancelled occurrence'),
  ('s8', '2026-12-28', 'all', 0, '{}', '22023', 'an unknown scope'),
  ('s8', '2026-12-28', null, 0, '{}', '22023', 'no scope'),
  ('s8', '2026-12-28', 'this_only', 0, '{"rrule": "FREQ=DAILY"}', '22023', 'one occurrence that repeats'),
  ('s8', '2026-12-28', 'all_future', 0, '{"rrule": "FREQ=WEEKLY;BYDAY=TU"}', '23514', 'a start that the rule leaves out'),
  ('task', 'single', 'this_only', 0, '{}', '22023', 'an item that does not repeat'),
  ('s8', '2026-12-28', 'this_only', 0, '{"category_id": "10000000-0000-4000-8000-000000000001"}', 'PT404', 'a calendar that is gone'),
  ('s8', '2026-12-28', 'all_future', 0, '{"title": " "}', '23514', 'no title'),
  -- These two fail after the old series was cut and the new one created.
  ('s8', '2026-12-28', 'all_future', 0, '{"reminders": [{"type": "absolute", "remind_at": "2026-12-27T02:00:00Z"}]}',
    '23514', 'an alert that does not fit'),
  ('s8', '2026-12-28', 'this_only', 0, '{"reminders": [{"type": "relative", "minutes_before": -1}]}',
    '23514', 'an impossible alert')
) as t (item, key, scope, rev_offset, fields, code, description);
select throws_ok(format('select public.edit_occurrence(pg_temp.id(''s8''), ''2026-12-28'', ''this_only'', pg_temp.rev(''s8''), %L)', payload),
  '22023', null, 'the schedule is required')
from unnest(array['{"title": "x"}', '{"start_at": "2026-12-28T10:00:00Z"}', null]::jsonb[]) payload;
select throws_ok(format('select public.delete_occurrence(pg_temp.id(%1$L), %2$L, %3$L, pg_temp.rev(%1$L) + %4$s)',
  item, key, scope, rev_offset), code, null, 'delete: ' || description)
from (values
  ('s8', '2026-12-28', 'all_future', -1, 'PT409', 'checks rev'),
  ('s8', '2026-12-29', 'this_only', 0, '22023', 'a date without occurrence'),
  ('s8', '2026-12-28', 'all', 0, '22023', 'an unknown scope'),
  ('task', 'single', 'this_only', 0, '22023', 'an item that does not repeat')
) as t (item, key, scope, rev_offset, code, description);
select throws_ok(format('select public.edit_occurrence(pg_temp.id(''s8''), ''2026-12-28'', ''this_only'', pg_temp.rev(''s8''), %L, %L)',
    pg_temp.timed('2026-12-28T10:00:00+07:00'), '2026-01-01T00:00:00Z'),
  'PT409', null, 'editing checks updated_at');
select is(pg_temp.snapshot(), (select value from before), 'none of these calls changed anything');

-- A failure in the last step of an edit: moving the states to the new series.
reset role;
create function pg_temp.fail() returns trigger language plpgsql as $$
begin
  raise exception 'simulated failure';
end;
$$;
create trigger fail before insert on public.occurrence_states for each row execute function pg_temp.fail();
set local role authenticated;
select throws_ok(
  $$select pg_temp.edit('s8', '2026-12-28', 'all_future', pg_temp.timed('2026-12-28T10:00:00+07:00'), 'n8')$$,
  'P0001', 'simulated failure', 'an edit fails halfway');
select is(pg_temp.snapshot(), (select value from before), 'and leaves everything as it was');
-- Cancelling the occurrence is the last change of this_only. It has a state, so that is an update.
reset role;
create trigger fail_update before update on public.occurrence_states for each row execute function pg_temp.fail();
set local role authenticated;
select throws_ok(
  $$select pg_temp.edit('s8', '2026-12-28', 'this_only', pg_temp.timed('2026-12-28T10:00:00+07:00'), 'n8')$$,
  'P0001', 'simulated failure', 'this_only fails halfway');
select is(pg_temp.snapshot(), (select value from before), 'and leaves everything as it was, too');

select * from finish();
rollback;
