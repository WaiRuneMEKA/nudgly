-- The functions of the notification dispatcher. Time stands still in here, because now() is the start of
-- the transaction. So the tests move the rows instead.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(132);

-- Whatever else is in the local database must not take part.
delete from auth.users;
delete from vault.secrets where name in ('project_url', 'dispatch_secret');
delete from net.http_request_queue;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000000a', 'a@example.com'),
  ('00000000-0000-4000-8000-00000000000b', 'b@example.com');
insert into public.user_settings (user_id, timezone) values
  ('00000000-0000-4000-8000-00000000000a', 'Asia/Tokyo');
insert into public.categories (id, user_id, name, color, kind) values
  ('10000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-00000000000a', 'Homework', '#007AFF', 'task'),
  ('10000000-0000-4000-8000-0000000000ea', '00000000-0000-4000-8000-00000000000a', 'Exam', '#007AFF', 'event'),
  ('10000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-00000000000b', 'Homework', '#007AFF', 'task');
insert into public.push_subscriptions (id, user_id, endpoint, p256dh, auth)
select ('30000000-0000-4000-8000-0000000000' || name)::uuid, ('00000000-0000-4000-8000-00000000000' || left(name, 1))::uuid,
  'https://push.example/' || name, repeat('p', 87), repeat('a', 22)
from unnest(array['a1', 'a2', 'b1']) name;

create temporary table names (name text primary key, id uuid not null default gen_random_uuid());
grant all on names to service_role;
create function pg_temp.id(wanted text) returns uuid language sql as $$ select id from names where name = wanted; $$;
create function pg_temp.device(name text) returns uuid language sql immutable as $$
  select ('30000000-0000-4000-8000-0000000000' || name)::uuid;
$$;
-- The start of the current minute, moved by some minutes. Alerts are set to the minute.
create function pg_temp.at(minutes numeric) returns timestamptz language sql stable as $$
  select date_trunc('minute', now()) + minutes * interval '1 minute';
$$;
create function pg_temp.create_item(new_name text, owner text default 'a', category text default null) returns void
language sql as $$
  insert into names (name) values (new_name);
  insert into public.items (id, user_id, category_id, kind, title, start_at, end_at)
  select pg_temp.id(new_name), ('00000000-0000-4000-8000-00000000000' || owner)::uuid, c.id, c.kind, new_name,
    pg_temp.at(60), case when c.kind = 'event' then pg_temp.at(120) end
  from public.categories c
  where c.id = ('10000000-0000-4000-8000-0000000000' || coalesce(category, '0' || owner))::uuid;
$$;
create function pg_temp.alerts(variadic minutes numeric[]) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object('occurrence_key', 'single', 'occurs_at', pg_temp.at(60),
    'fire_at', pg_temp.at(m))), '[]') from unnest(minutes) m;
$$;
create function pg_temp.save(wanted text, alerts jsonb, at_rev integer default null) returns boolean
language sql as $$
  select public.save_item_jobs(pg_temp.id(wanted),
    coalesce(at_rev, (select rev from public.items where id = pg_temp.id(wanted))), now() + interval '35 days', alerts);
$$;
-- For example "-5 pending, 10 sent"
create function pg_temp.jobs(wanted text) returns text language sql as $$
  select coalesce(string_agg(
    trim_scale(extract(epoch from fire_at - pg_temp.at(0)) / 60) || ' ' || status, ', ' order by fire_at), '')
  from public.notification_jobs where item_id = pg_temp.id(wanted);
$$;
create function pg_temp.job(wanted text) returns public.notification_jobs language sql as $$
  select * from public.notification_jobs where item_id = pg_temp.id(wanted);
$$;
-- Changes the item, and pretends that it was so many seconds after the start of this minute.
create function pg_temp.set_changed(wanted text, seconds integer) returns void language sql as $$
  update public.items set rev = rev + 1, rev_changed_at = pg_temp.at(0) + seconds * interval '1 second' where id = pg_temp.id(wanted);
$$;
-- The names of the claimed items, in order
create function pg_temp.claim(p_limit integer default 100) returns text language sql as $$
  select coalesce(string_agg(job ->> 'title', ', ' order by job ->> 'title'), '')
  from jsonb_array_elements(public.claim_jobs(p_limit)) job;
$$;
create function pg_temp.finish(
  wanted text, delivered text[] default '{}', gone text[] default '{}', error text default null,
  can_retry boolean default false, attempt integer default null
) returns text language sql as $$
  select public.finish_job(j.id, coalesce(attempt, j.attempts),
    array(select pg_temp.device(d) from unnest(delivered) d), array(select pg_temp.device(d) from unnest(gone) d),
    error, can_retry)
  from pg_temp.job(wanted) j;
$$;
create function pg_temp.create_due(new_name text, owner text default 'a', category text default null) returns void
language plpgsql as $$
begin
  perform pg_temp.create_item(new_name, owner, category);
  perform pg_temp.set_changed(new_name, -600);
  perform pg_temp.save(new_name, pg_temp.alerts(-1));
end;
$$;
-- The time passes for the job: the lock runs out, or the next attempt is due.
create function pg_temp.let_wait(wanted text) returns void language sql as $$
  update public.notification_jobs set locked_until = now(), next_attempt_at = least(next_attempt_at, now())
  where item_id = pg_temp.id(wanted);
$$;
create function pg_temp.wake() returns bigint language plpgsql as $$
declare v_before bigint := (select count(*) from net.http_request_queue);
begin
  perform private.invoke_dispatch_if_needed();
  return (select count(*) from net.http_request_queue) - v_before;
end;
$$;

-- Access -------------------------------------------------------------------------------------------
create temporary view api as select * from (values
  ('public.get_items_to_build(1)'), ('public.save_item_jobs(gen_random_uuid(), 1, now(), ''[]'')'),
  ('public.claim_jobs(1)'), ('public.finish_job(gen_random_uuid(), 1, ''{}'', ''{}'', null, false)')
) as api (call);
grant select on api to anon, authenticated, service_role;
create temporary view internal as select * from (values
  ('private.invoke_dispatch_if_needed()'), ('private.clean_up_notifications()')) as internal (call);
grant select on internal to anon, authenticated, service_role;

set local role anon;
select throws_ok('select ' || call, '42501', null, 'anon cannot call ' || call) from api;
set local role authenticated;
select throws_ok('select ' || call, '42501', null, 'a user cannot call ' || call) from api;
select throws_ok('select ' || call, '42501', null, 'a user cannot call ' || call) from internal;
set local role service_role;
select lives_ok('select ' || call, 'the dispatcher can call ' || call) from api;
select throws_ok('select ' || call, '42501', null, 'the dispatcher cannot call ' || call) from internal;
reset role;
select results_eq(
  $$select jobname, schedule, command from cron.job where jobname like '%notifications' order by jobname$$,
  $$values ('clean-up-notifications', '17 20 * * *', 'select private.clean_up_notifications()'),
    ('dispatch-notifications', '* * * * *', 'select private.invoke_dispatch_if_needed()')$$,
  'cron runs both jobs');

-- get_items_to_build -------------------------------------------------------------------------------
create function pg_temp.to_build() returns text language sql as $$
  select coalesce(string_agg(name, ', ' order by name), '')
  from jsonb_array_elements(public.get_items_to_build(100)) i join names on id = (i ->> 'id')::uuid;
$$;
select pg_temp.create_item('new');
select pg_temp.create_item('done');
select pg_temp.create_item('ending');
select pg_temp.create_item('deleted');
select pg_temp.create_item('ending deleted');
update public.items set deleted_at = now() where id in (pg_temp.id('deleted'), pg_temp.id('ending deleted'));
update public.items set jobs_rev = rev, jobs_built_until = now() + case id
    when pg_temp.id('done') then interval '7 days' else interval '7 days - 1 second' end
  where id not in (pg_temp.id('new'), pg_temp.id('deleted'));
select is(pg_temp.to_build(), 'deleted, ending, new', 'changed items and those that end soon are built');
insert into public.reminders (item_id, user_id, type, minutes_before)
  select id, '00000000-0000-4000-8000-00000000000a', 'relative', 10 from names where name = 'done';
select is(pg_temp.to_build(), 'deleted, done, ending, new', 'a new reminder counts as a change');
insert into public.occurrence_states (item_id, user_id, occurrence_key, completed_at)
  select id, '00000000-0000-4000-8000-00000000000a', 'single', now() from names where name = 'done';
select is(
  (select jsonb_build_array(i -> 'rev', i -> 'title', i -> 'start_at' = to_jsonb(pg_temp.at(60)), i -> 'rrule',
      i -> 'reminders', i #> '{states,0,occurrence_key}', i #> '{states,0,is_cancelled}')
    from jsonb_array_elements(public.get_items_to_build(100)) i where i ->> 'id' = pg_temp.id('done')::text),
  '[3, null, true, null, [{"type": "relative", "at_time": null, "remind_at": null, "days_before": null, "minutes_before": 10}], "single", false]',
  'an item has its schedule, reminders and states, but no title');
select is(
  (with recursive pages as (
    select public.get_items_to_build(1) as page
    union all
    select public.get_items_to_build(1, (page -> 0 ->> 'id')::uuid) from pages where page <> '[]'
  ) select array_agg((page -> 0 ->> 'id')::uuid) from pages where page <> '[]'),
  (select array_agg(id order by id) from names where name <> 'ending deleted'),
  'the pages follow each other in the order of the id');
delete from public.items;
delete from names;

-- save_item_jobs -----------------------------------------------------------------------------------
select pg_temp.create_item('a');
select pg_temp.set_changed('a', 20);
select ok(pg_temp.save('a', pg_temp.alerts(-1, 0, 5, 5, 60)), 'jobs are saved');
select is(pg_temp.jobs('a'), '0 pending, 5 pending, 60 pending',
  'an alert in the minute of the change counts, one from before does not');
select results_eq(
  $$select user_id, occurs_at, next_attempt_at = fire_at, attempts from public.notification_jobs
    where fire_at = pg_temp.at(5)$$,
  $$values ('00000000-0000-4000-8000-00000000000a'::uuid, pg_temp.at(60), true, 0)$$, 'with all columns');
select results_eq(
  $$select jobs_rev, rev, jobs_built_until from public.items where id = pg_temp.id('a')$$,
  $$values (2, 2, now() + interval '35 days')$$, 'the item remembers what was built');

-- Changed while its jobs were calculated
update public.items set title = 'b' where id = pg_temp.id('a');
select is(pg_temp.save('a', pg_temp.alerts(30), 2), false, 'alerts of an older version are refused');
select is(pg_temp.jobs('a'), '0 pending, 5 pending, 60 pending', 'and change nothing');
select is((select jobs_rev from public.items where id = pg_temp.id('a')), 2, 'so that the item is built again');
select is(public.save_item_jobs(gen_random_uuid(), 1, now(), '[]'), false, 'an item that is gone is no error');

-- The title changed in the minute after the alert, before it was sent.
select pg_temp.set_changed('a', 70);
select pg_temp.save('a', pg_temp.alerts(0, 1, 5));
select is(pg_temp.jobs('a'), '0 pending, 1 pending, 5 pending',
  'a pending alert stays although it is older than the change, and others are deleted');
select pg_temp.set_changed('a', 70);
select pg_temp.save('a', pg_temp.alerts(0, 2, 5));
select is(pg_temp.jobs('a'), '0 pending, 2 pending, 5 pending', 'moving an alert replaces its job');

-- Everything that is over stays, and is not repeated.
update public.notification_jobs set status = 'sent' where fire_at = pg_temp.at(2);
update public.notification_jobs set status = 'missed' where fire_at = pg_temp.at(5);
select pg_temp.set_changed('a', 0);
select pg_temp.save('a', '[]');
select is(pg_temp.jobs('a'), '2 sent, 5 missed', 'without alerts all pending jobs go');
select pg_temp.set_changed('a', 0);
select pg_temp.save('a', pg_temp.alerts(2, 5, 6));
select is(pg_temp.jobs('a'), '2 sent, 5 missed, 6 pending', 'an alert never comes twice');

-- While it is being sent
update public.notification_jobs set status = 'processing', attempts = 1, locked_until = now() + interval '1 second'
  where fire_at = pg_temp.at(6);
select pg_temp.save('a', '[]');
select is(pg_temp.jobs('a'), '2 sent, 5 missed, 6 processing', 'a job that is being sent stays');
select ok((select is_withdrawn from public.notification_jobs where fire_at = pg_temp.at(6)), 'but is withdrawn');
select pg_temp.save('a', pg_temp.alerts(6));
select ok((select not is_withdrawn from public.notification_jobs where fire_at = pg_temp.at(6)),
  'until the alert is back');
update public.notification_jobs set locked_until = now() where fire_at = pg_temp.at(6);
select pg_temp.save('a', '[]');
select is(pg_temp.jobs('a'), '2 sent, 5 missed', 'after its lock a job can be deleted');

-- Items from before the dispatcher existed, and new ones
select pg_temp.create_item('old');
update public.items set rev_changed_at = now() - interval '10 days', updated_at = now() - interval '9 days'
  where id = pg_temp.id('old');
-- The trigger has set updated_at to now.
alter table public.items disable trigger track_changes;
update public.items set updated_at = now() - interval '9 days' where id = pg_temp.id('old');
alter table public.items enable trigger track_changes;
update public.items set jobs_built_until = pg_temp.at(-30) where jobs_rev = 0;
select results_eq($$select updated_at, rev, rev_changed_at from public.items where id = pg_temp.id('old')$$,
  $$values (now() - interval '9 days', 1, now() - interval '10 days')$$, 'setting the start is no edit');
select pg_temp.save('old', pg_temp.alerts(-60, -31, -30, 5));
select is(pg_temp.jobs('old'), '-30 pending, 5 pending', 'an old item sends nothing from before the start');
select is((select updated_at from public.items where id = pg_temp.id('old')), now() - interval '9 days',
  'building is no edit either');
select ok(pg_temp.save('old', pg_temp.alerts(-60, -31, -30, 5)), 'another dispatcher can build the same version');
select is(pg_temp.jobs('old'), '-30 pending, 5 pending', 'and still sends nothing from before the start');

select pg_temp.save('old', pg_temp.alerts(-60, -31, -30, 65));
select is(pg_temp.jobs('old'), '-30 pending, 65 pending',
  'an alert whose time is calculated differently moves, although the item did not change');
select pg_temp.save('old', pg_temp.alerts(-30, 5));

-- The next part of a series: everything from where the last build ended
update public.items set jobs_built_until = pg_temp.at(10) where id = pg_temp.id('old');
select pg_temp.save('old', pg_temp.alerts(-30, 5, 10, 11));
select is(pg_temp.jobs('old'), '-30 pending, 5 pending, 10 pending, 11 pending',
  'a later build continues without a gap');
select pg_temp.create_item('edited old');
update public.items set jobs_built_until = pg_temp.at(-30) where id = pg_temp.id('edited old');
select pg_temp.set_changed('edited old', -300);
select pg_temp.save('edited old', pg_temp.alerts(-10, -5));
select is(pg_temp.jobs('edited old'), '-5 pending', 'an old item that changed since then counts from the change');
delete from public.items;
delete from names;

-- The alert came a moment ago, and then the occurrence gets another key or item ---------------------
grant select on public.notification_jobs to authenticated;
grant all on names to authenticated;
create function pg_temp.day(days integer default 0) returns text language sql stable as $$
  select to_char(pg_temp.at(0) at time zone 'Asia/Bangkok' + days * interval '1 day', 'YYYY-MM-DD');
$$;
create function pg_temp.alerts_on(key text, variadic minutes numeric[]) returns jsonb language sql stable as $$
  select jsonb_agg(a || jsonb_build_object('occurrence_key', key)) from jsonb_array_elements(pg_temp.alerts(variadic minutes)) a;
$$;
-- A daily series since yesterday whose alert of today is being sent
create function pg_temp.create_series(new_name text, rule text default 'FREQ=DAILY', first_day integer default -1)
returns void language plpgsql as $$
begin
  perform pg_temp.create_item(new_name);
  update public.items set start_at = pg_temp.at(0) + first_day * interval '1 day', rrule = rule,
    created_at = now() - interval '9 days' where id = pg_temp.id(new_name);
  perform pg_temp.set_changed(new_name, -600);
  perform pg_temp.save(new_name, pg_temp.alerts_on(pg_temp.day(), 0));
  perform public.claim_jobs(20);
end;
$$;
create function pg_temp.edit(wanted text, new_name text, scope text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-00000000000a"}', true);
  set local role authenticated;
  insert into names select new_name, id from public.edit_occurrence(pg_temp.id(wanted), pg_temp.day(), scope,
    (select rev from public.items where id = pg_temp.id(wanted)),
    jsonb_build_object('title', new_name, 'all_day', false, 'start_at', pg_temp.at(0), 'end_at', null,
      'start_date', null, 'end_date', null)
      || case scope when 'this_only' then '{"rrule": null}' else '{}' end::jsonb) limit 1;
  reset role;
end;
$$;

select pg_temp.create_series('one');
select pg_temp.finish('one', '{a1}');
select pg_temp.edit('one', 'one of it', 'this_only');
select ok(pg_temp.save('one of it', pg_temp.alerts(0, 5)), 'one occurrence was edited just after its alert');
select is(pg_temp.jobs('one of it'), '5 pending', 'which does not come again');

select pg_temp.create_series('all');
select pg_temp.finish('all', '{a1}');
select pg_temp.edit('all', 'rest', 'all_future');
select isnt(pg_temp.id('rest'), pg_temp.id('all'), 'all later occurrences are another item');
select pg_temp.save('rest', pg_temp.alerts_on(pg_temp.day(), 0, 5));
select is(pg_temp.jobs('rest'), '5 pending', 'and their first alert does not come again');
delete from public.notification_jobs where item_id = pg_temp.id('rest');
update public.items set jobs_rev = 0, jobs_built_until = null where id = pg_temp.id('rest');
update public.items set rev = rev + 1, rev_changed_at = now() + interval '1 second' where id in (pg_temp.id('all'), pg_temp.id('rest'));
select pg_temp.save('rest', pg_temp.alerts_on(pg_temp.day(), 0, 5));
select is(pg_temp.jobs('rest'), '5 pending', 'also when both changed again');

select pg_temp.create_series('last', 'FREQ=DAILY;UNTIL=' || replace(pg_temp.day(), '-', ''), 0);
select pg_temp.finish('last', '{a1}');
select pg_temp.edit('last', 'last alone', 'this_only');
select ok((select deleted_at is not null from public.items where id = pg_temp.id('last')), 'a series without occurrences is deleted');
select pg_temp.save('last alone', pg_temp.alerts(0));
select is(pg_temp.jobs('last alone'), '', 'and its last alert does not come again');

select pg_temp.create_due('single');
update public.notification_jobs set fire_at = pg_temp.at(0) where item_id = pg_temp.id('single');
select pg_temp.claim();
select pg_temp.finish('single', '{a1}');
select pg_temp.set_changed('single', 59);
select pg_temp.save('single', pg_temp.alerts_on(pg_temp.day(), 0, 5));
select is(pg_temp.jobs('single'), '0 sent, 5 pending', 'an item that starts to repeat does not repeat its last alert');

delete from public.items;
delete from names;

select pg_temp.create_series('two days');
select pg_temp.finish('two days', '{a1}');
select pg_temp.set_changed('two days', 59);
select pg_temp.save('two days', pg_temp.alerts_on(pg_temp.day(), 0) || pg_temp.alerts_on(pg_temp.day(1), 0));
select results_eq(
  $$select occurrence_key, status from public.notification_jobs where item_id = pg_temp.id('two days') order by 1$$,
  $$values (pg_temp.day(), 'sent'), (pg_temp.day(1), 'pending')$$,
  'a new alert for tomorrow comes, although the one of today came in the same minute');
update public.items set rrule = null where id = pg_temp.id('two days');
select pg_temp.set_changed('two days', 59);
select pg_temp.save('two days', pg_temp.alerts(0));
select is(pg_temp.jobs('two days'), '0 sent', 'an item that stops repeating does not repeat its last alert');

-- Items that have nothing to do with it, although the user has just deleted what came
select pg_temp.create_series('ended');
select pg_temp.create_series('cancelled one');
select pg_temp.finish(name, '{a1}') from unnest(array['ended', 'cancelled one']) name;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-00000000000a"}', true);
set local role authenticated;
select public.delete_occurrence(pg_temp.id(name), pg_temp.day(), scope, 3)
from (values ('ended', 'all_future'), ('cancelled one', 'this_only')) as deleted (name, scope);
reset role;
select pg_temp.create_item('stranger');
update public.items set created_at = now() + interval '1 millisecond', rev_changed_at = now() + interval '1 millisecond'
  where id = pg_temp.id('stranger');
select pg_temp.save('stranger', pg_temp.alerts(0));
select is(pg_temp.jobs('stranger'), '0 pending', 'another item at the same time sends its alert');
select pg_temp.create_item('not mine', 'b');
select pg_temp.save('not mine', pg_temp.alerts(0));
select is(pg_temp.jobs('not mine'), '0 pending', 'and so does one of somebody else');

delete from public.items;
delete from names;

-- The message is still on its way.
select pg_temp.create_series('sending');
select pg_temp.edit('sending', 'waiting', 'this_only');
select is(pg_temp.save('waiting', pg_temp.alerts(0, 5)), false, 'the new item waits for the message');
select is(pg_temp.jobs('waiting'), '', 'without any job');
select is(pg_temp.finish('sending', '{}', '{}', '500', true), 'pending', 'it fails');
select ok(pg_temp.save('waiting', pg_temp.alerts(0, 5)), 'now the new item can be built');
select is(pg_temp.jobs('waiting'), '0 pending, 5 pending', 'and sends the alert itself');
delete from public.items;
delete from names;
select pg_temp.create_series('crashed');
select pg_temp.edit('crashed', 'after the crash', 'this_only');
select pg_temp.let_wait('crashed');
select ok(pg_temp.save('after the crash', pg_temp.alerts(0)), 'it does not wait longer than the lock');
select is(pg_temp.jobs('after the crash'), '0 pending', 'and sends the alert then');
revoke select on public.notification_jobs from authenticated;
delete from public.items;
delete from names;

-- claim_jobs ---------------------------------------------------------------------------------------
select pg_temp.create_item('due');
select pg_temp.set_changed('due', -600);
select pg_temp.save('due', pg_temp.alerts(-1));
select pg_temp.create_item('later');
select pg_temp.save('later', pg_temp.alerts(5));
create temporary table claimed as select public.claim_jobs(20) as jobs;
select is((select jsonb_array_length(jobs) from claimed), 1, 'only what is due is claimed');
select is((select jobs -> 0 from claimed), (select jsonb_build_object(
    'id', j.id, 'attempt', 1, 'item_id', pg_temp.id('due'), 'occurrence_key', 'single',
    'fire_at', pg_temp.at(-1), 'title', 'due', 'category', 'Homework', 'timezone', 'Asia/Tokyo',
    'item', jsonb_build_object('kind', 'task', 'all_day', false, 'start_at', pg_temp.at(60), 'end_at', null,
      'start_date', null, 'end_date', null, 'timezone', 'Asia/Bangkok', 'rrule', null, 'deleted_at', null),
    'subscriptions', jsonb_build_array(
      jsonb_build_object('id', pg_temp.device('a1'), 'endpoint', 'https://push.example/a1',
        'p256dh', repeat('p', 87), 'auth', repeat('a', 22)),
      jsonb_build_object('id', pg_temp.device('a2'), 'endpoint', 'https://push.example/a2',
        'p256dh', repeat('p', 87), 'auth', repeat('a', 22))))
  from pg_temp.job('due') j), 'with its message and all devices of its user');
select results_eq($$select status, attempts, locked_until from pg_temp.job('due')$$,
  $$values ('processing', 1, now() + interval '5 minutes')$$, 'the job is locked for 5 minutes');
select is(pg_temp.claim(), '', 'nobody else gets it');
update public.notification_jobs set locked_until = now() + interval '1 second' where item_id = pg_temp.id('due');
select is(pg_temp.claim(), '', 'also just before the lock runs out');
select pg_temp.let_wait('due');
select is(pg_temp.claim(), 'due', 'then another one gets it');
select is((select attempts from pg_temp.job('due')), 2, 'which is the next attempt');
delete from public.items;
delete from names;

-- What must not be sent, although a job is there
select pg_temp.create_due(name) from unnest(array['changed', 'completed', 'cancelled', 'deleted', 'fine', 'withdrawn']) name;
select pg_temp.create_due('event', 'a', 'ea');
insert into public.occurrence_states (item_id, user_id, occurrence_key, completed_at, is_cancelled)
select id, '00000000-0000-4000-8000-00000000000a', key, case when name <> 'cancelled' then now() end, name = 'cancelled'
from names, unnest(case name when 'fine' then array['2026-01-01'] else array['single'] end) key
where name in ('completed', 'cancelled', 'fine', 'event');
update public.items set deleted_at = now() where id = pg_temp.id('deleted');
-- As if they had been built, to see that this check does not depend on it
update public.items set jobs_rev = rev;
update public.items set title = 'changed!' where id = pg_temp.id('changed');
update public.notification_jobs set is_withdrawn = true, status = 'processing', attempts = 1, locked_until = now()
  where item_id = pg_temp.id('withdrawn');
select is(pg_temp.claim(), 'event, fine', 'only alerts that are still right are claimed');
select is(
  (select string_agg(name || ' ' || status, ', ' order by name) from names join public.notification_jobs on item_id = names.id),
  'cancelled pending, changed pending, completed pending, deleted pending, event processing, fine processing, withdrawn processing',
  'and the others stay as they are');
select pg_temp.save('changed', pg_temp.alerts(-1));
select is(pg_temp.claim(), 'changed!', 'a changed item sends its alert with the new title once it is built');
delete from public.items;
delete from names;

-- Hidden and archived calendars, other users
update public.categories set is_visible = false, archived_at = now() where id = '10000000-0000-4000-8000-00000000000a';
select pg_temp.create_due('hidden');
select pg_temp.create_due('other', 'b');
select results_eq(
  $$select job ->> 'title', job ->> 'timezone', (select array_agg(s ->> 'id') from jsonb_array_elements(job -> 'subscriptions') s)
    from jsonb_array_elements(public.claim_jobs(20)) job order by 1$$,
  $$values ('hidden', 'Asia/Tokyo', array[pg_temp.device('a1')::text, pg_temp.device('a2')::text]),
    ('other', 'Asia/Bangkok', array[pg_temp.device('b1')::text])$$,
  'hidden calendars send alerts, and every user has only the own devices');
delete from public.items;
delete from names;

select pg_temp.create_due('limit ' || n) from generate_series(1, 5) n;
update public.notification_jobs set next_attempt_at = now() - interval '1 hour' where item_id = pg_temp.id('limit 4');
select is(pg_temp.claim(1), 'limit 4', 'the one that waits longest comes first');
select is((select jsonb_array_length(public.claim_jobs(3))), 3, 'not more than the limit are claimed');
select is((select jsonb_array_length(public.claim_jobs(3))), 1, 'and then the rest');
delete from public.items;
delete from names;

-- 12 hours
select pg_temp.create_due(name) from unnest(array['late', 'too late', 'partly', 'locked', 'dirty']) name;
update public.notification_jobs set fire_at = now() - interval '12 hours', next_attempt_at = now() - interval '12 hours'
  where item_id = pg_temp.id('late');
update public.notification_jobs set fire_at = now() - interval '12 hours 1 second',
  next_attempt_at = now() - interval '12 hours 1 second'
  where item_id <> pg_temp.id('late');
insert into public.notification_deliveries (job_id, subscription_id) select id, pg_temp.device('a1') from pg_temp.job('partly');
update public.notification_jobs set status = 'processing', locked_until = now() + interval '1 minute'
  where item_id = pg_temp.id('locked');
update public.items set title = 'dirty!' where id = pg_temp.id('dirty');
select is(pg_temp.claim(), 'late', 'after more than 12 hours nothing is sent');
select is(
  (select string_agg(name || ' ' || status, ', ' order by name) from names join public.notification_jobs on item_id = names.id),
  'dirty missed, late processing, locked processing, partly sent, too late missed',
  'such jobs are missed, unless a device has got the message or somebody is sending it');
delete from public.items;
delete from names;

-- finish_job ---------------------------------------------------------------------------------------
select pg_temp.create_due('job');
select pg_temp.claim();
select is(pg_temp.finish('job', '{a1}', '{}', '500', true), 'pending', 'one device failed, so there is another attempt');
select results_eq(
  $$select status, attempts, next_attempt_at, locked_until, last_error, sent_at from pg_temp.job('job')$$,
  $$values ('pending', 1, now() + interval '1 minute', null::timestamptz, '500', null::timestamptz)$$, 'after 1 minute');
select results_eq('select id from public.push_subscriptions where last_success_at = now()',
  $$values (pg_temp.device('a1'))$$, 'the device that got it is marked');
select is(pg_temp.claim(), '', 'it is not claimed before that');
select pg_temp.let_wait('job');
select is((select jsonb_path_query_array(public.claim_jobs(20), '$[*].subscriptions[*].id')),
  jsonb_build_array(pg_temp.device('a2')), 'the second attempt goes to the other device only');
select is(pg_temp.finish('job', '{}', '{}', 'timeout', true), 'pending', 'the second attempt failed');
select is((select next_attempt_at from pg_temp.job('job')), now() + interval '5 minutes', '5 minutes for the third');
select pg_temp.let_wait('job');
select pg_temp.claim();
select is(pg_temp.finish('job', '{}', '{}', '503', true), 'pending', 'the third attempt failed');
select is((select next_attempt_at from pg_temp.job('job')), now() + interval '15 minutes', '15 minutes for the fourth');
select pg_temp.let_wait('job');
select pg_temp.claim();
select is(pg_temp.finish('job', '{}', '{}', '503', true), 'sent', 'after the fourth it is sent, because one device got it');
select results_eq($$select status, attempts, sent_at, last_error from pg_temp.job('job')$$,
  $$values ('sent', 4, now(), '503')$$, 'with the last error');
select pg_temp.let_wait('job');
select is(pg_temp.claim(), '', 'and never again');

select pg_temp.create_due('failing');
update public.notification_jobs set attempts = 3 where item_id = pg_temp.id('failing');
select pg_temp.claim();
select is(pg_temp.finish('failing', '{}', '{}', '403, 500', true), 'failed', 'when no device ever got it, it failed');
select is((select last_error from pg_temp.job('failing')), '403, 500', 'with the reason');
select pg_temp.create_due('refused');
select pg_temp.claim();
select is(pg_temp.finish('refused', '{}', '{}', '403'), 'failed', 'an error that stays is not tried again');
select pg_temp.create_due('no device');
select pg_temp.claim();
select is(pg_temp.finish('no device'), 'failed', 'without a device it failed');
select is((select last_error from pg_temp.job('no device')), 'no_device', 'and says so');

-- A device that is gone
select pg_temp.create_due('gone');
select pg_temp.claim();
select is(pg_temp.finish('gone', '{a1}', '{a2}', '410'), 'sent', 'a device that is gone needs no other attempt');
select is((select array_agg(id order by id) from public.push_subscriptions),
  array[pg_temp.device('a1'), pg_temp.device('b1')], 'and is removed');
select pg_temp.create_due('removed');
select pg_temp.claim();
select is(pg_temp.finish('removed', '{a2}'), 'sent', 'a device can be removed while the message is on its way');

-- Slower than the lock
select pg_temp.create_due('slow');
select pg_temp.claim();
select pg_temp.let_wait('slow');
select pg_temp.claim();
update public.push_subscriptions set last_success_at = null;
select is(pg_temp.finish('slow', '{a1}', '{}', null, false, 1), null, 'a late first attempt does not end the second');
select is((select status || attempts from pg_temp.job('slow')), 'processing2', 'which goes on');
select ok(exists (select from public.notification_deliveries where job_id = (pg_temp.job('slow')).id)
    and (select last_success_at = now() from public.push_subscriptions where id = pg_temp.device('a1')),
  'but the delivery counts');
select is(pg_temp.finish('slow', '{}', '{}', '500', true), 'pending', 'the second attempt ends on its own');
select is(pg_temp.finish('slow', '{}', '{}', null, false), null, 'finishing twice changes nothing');
select pg_temp.let_wait('slow');
select is((select jsonb_path_query_array(public.claim_jobs(20), '$[*].subscriptions[*].id')), '[]',
  'the third one has nobody left');
select is(pg_temp.finish('slow'), 'sent', 'and is sent');
select is(public.finish_job(gen_random_uuid(), 1, array[pg_temp.device('b1')], array[pg_temp.device('a1')], null, false),
  null, 'the job can be gone');
select is((select array_agg(id) from public.push_subscriptions where last_success_at = now()),
  array[pg_temp.device('b1')], 'and what happened to the devices is still stored');

-- A dispatcher that never comes back
select pg_temp.create_due('stuck');
update public.notification_jobs set attempts = 4, status = 'processing', locked_until = now()
  where item_id = pg_temp.id('stuck');
select is(pg_temp.claim(), '', 'there is no fifth attempt');
select results_eq($$select status, attempts, last_error, locked_until from pg_temp.job('stuck')$$,
  $$values ('failed', 4, 'interrupted', null::timestamptz)$$, 'the job failed');

-- The alert disappeared while it was sent.
select pg_temp.create_due('moved');
select pg_temp.claim();
select pg_temp.set_changed('moved', 0);
select pg_temp.save('moved', pg_temp.alerts(30));
select is(pg_temp.finish('moved', '{}', '{}', '500', true), 'withdrawn', 'an alert that is gone is not tried again');
select is(pg_temp.jobs('moved'), '30 pending', 'and its job is deleted');
select pg_temp.create_due('moved late');
select pg_temp.claim();
select pg_temp.save('moved late', '[]');
select is(pg_temp.finish('moved late', '{b1}', '{}', '500', true), 'sent', 'one that arrived was sent');
delete from public.items;
delete from names;

-- invoke_dispatch_if_needed ------------------------------------------------------------------------
select is(pg_temp.wake(), 0::bigint, 'without work nobody is called, and no secret is needed');
select pg_temp.create_item('wake');
select throws_like('select private.invoke_dispatch_if_needed()', '%project_url and dispatch_secret to Vault%',
  'without the secrets it says what is missing');
select vault.create_secret(' https://project.example/ ', 'project_url');
select throws_like('select private.invoke_dispatch_if_needed()', '%project_url and dispatch_secret to Vault%',
  'also when one is there');
select vault.create_secret('secret ', 'dispatch_secret');
select is(pg_temp.wake(), 1::bigint, 'an item to build wakes the dispatcher');
select results_eq(
  $$select method::text, url, headers ->> 'x-dispatch-secret', timeout_milliseconds from net.http_request_queue$$,
  $$values ('POST', 'https://project.example/functions/v1/dispatch', 'secret', 30000)$$,
  'with the address and the secret');
select pg_temp.save('wake', pg_temp.alerts(5));
select is(pg_temp.wake(), 0::bigint, 'a job in the future does not');
select pg_temp.let_wait('wake');
select is(pg_temp.wake(), 1::bigint, 'a job that is due does');
select pg_temp.claim();
select is(pg_temp.wake(), 0::bigint, 'but not while it is being sent');
select pg_temp.let_wait('wake');
select is(pg_temp.wake(), 1::bigint, 'and again when that takes too long');
update public.notification_jobs set attempts = 4;
select is(pg_temp.wake(), 1::bigint, 'also after the last attempt');
select pg_temp.claim();
select is(pg_temp.wake(), 0::bigint, 'which claim_jobs ends');

-- Jobs that cannot be claimed must not wake anybody every minute.
update public.notification_jobs set status = 'processing', attempts = 1, locked_until = now(), is_withdrawn = true;
select is(pg_temp.wake() || pg_temp.claim(), '0', 'a withdrawn job wakes nobody');
update public.notification_jobs set status = 'pending', is_withdrawn = false;
insert into public.occurrence_states (item_id, user_id, occurrence_key, completed_at)
  values (pg_temp.id('wake'), '00000000-0000-4000-8000-00000000000a', 'single', now());
update public.items set jobs_rev = rev;
select is(pg_temp.wake() || pg_temp.claim(), '0', 'nor does one of a completed task');
update public.notification_jobs set fire_at = now() - interval '13 hours';
select is(pg_temp.wake(), 1::bigint, 'after 12 hours it does once');
select is(pg_temp.claim() || pg_temp.wake(), '0', 'to become missed');

-- clean_up_notifications ---------------------------------------------------------------------------
select pg_temp.create_item('deleted long ago');
update public.items set deleted_at = now() where id = pg_temp.id('deleted long ago');
update public.items set deleted_at = now() - interval '1 year', jobs_rev = rev where id = pg_temp.id('deleted long ago');
delete from cron.job_run_details;
insert into cron.job_run_details (runid, jobid, command, start_time, end_time) values
  (-1, 1, '', now() - interval '31 days', now() - interval '31 days'),
  (-2, 1, '', now() - interval '31 days', null),
  (-3, 1, '', now() - interval '29 days', now() - interval '29 days');
insert into public.notification_jobs (user_id, item_id, occurrence_key, fire_at, next_attempt_at, status)
select '00000000-0000-4000-8000-00000000000a', pg_temp.id('wake'), 'single', now() - age, now() - age, 'sent'
from unnest(array[interval '31 days', interval '29 days']) age;
select private.clean_up_notifications();
select is((select array_agg(runid) from cron.job_run_details), array[-3::bigint], 'old runs of cron are deleted');
select is((select count(*) from public.notification_jobs), 2::bigint, 'and old jobs');
select is((select count(*) from public.items), 2::bigint, 'but never an item');

select * from finish();
rollback;
