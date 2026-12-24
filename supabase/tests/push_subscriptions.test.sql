-- Row level security, grants and checks of public.push_subscriptions. Run with: npm run test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(28);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000000a', 'a@example.com'),
  ('00000000-0000-4000-8000-00000000000b', 'b@example.com');

create function pg_temp.sign_in(user_id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', user_id)::text, true);
$$;

-- Fixture of user B, written by the owner of the table.
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values
  ('00000000-0000-4000-8000-00000000000b', 'https://web.push.apple.com/b', repeat('b', 87), repeat('b', 22));

select ok(
  (select relrowsecurity from pg_class where oid = 'public.push_subscriptions'::regclass),
  'row level security is on'
);

-- Grants
select table_privs_are('public', 'push_subscriptions', 'anon', array[]::text[]);
select table_privs_are('public', 'push_subscriptions', 'authenticated',
  array['SELECT', 'INSERT', 'UPDATE', 'DELETE']);
select table_privs_are('public', 'push_subscriptions', 'service_role',
  array['SELECT', 'UPDATE', 'DELETE']);

-- Without a login
set local role anon;
select throws_ok('select * from public.push_subscriptions', '42501', null, 'anon cannot read');
select throws_ok(
  $$insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values
    ('00000000-0000-4000-8000-00000000000b', 'https://web.push.apple.com/x', repeat('x', 87), repeat('x', 22))$$,
  '42501', null, 'anon cannot insert');
select throws_ok('update public.push_subscriptions set device_name = ''x''', '42501', null,
  'anon cannot update');
select throws_ok('delete from public.push_subscriptions', '42501', null, 'anon cannot delete');

-- Signed in as user A
set local role authenticated;
select pg_temp.sign_in('00000000-0000-4000-8000-00000000000a');

select lives_ok(
  $$insert into public.push_subscriptions (endpoint, p256dh, auth, device_name) values
    ('https://web.push.apple.com/a', repeat('a', 87), repeat('a', 22), 'iPhone')
    on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth$$,
  'A can add a device');
select is(
  (select user_id from public.push_subscriptions where endpoint = 'https://web.push.apple.com/a'),
  '00000000-0000-4000-8000-00000000000a'::uuid, 'the owner defaults to the signed-in user');
select lives_ok(
  $$insert into public.push_subscriptions (endpoint, p256dh, auth, device_name) values
    ('https://web.push.apple.com/a', repeat('c', 87), repeat('c', 22), 'iPhone')
    on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth$$,
  'A can upsert the same device again');
select results_eq(
  'select endpoint, p256dh from public.push_subscriptions',
  $$values ('https://web.push.apple.com/a', repeat('c', 87))$$,
  'A sees one own row with the new key, and not the row of B');

select throws_ok(
  $$insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values
    ('00000000-0000-4000-8000-00000000000b', 'https://web.push.apple.com/x', repeat('x', 87), repeat('x', 22))$$,
  '42501', null, 'A cannot insert for B');
select throws_ok(
  $$insert into public.push_subscriptions (endpoint, p256dh, auth) values
    ('https://web.push.apple.com/b', repeat('a', 87), repeat('a', 22))
    on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth$$,
  '42501', null, 'A cannot take over the device of B with an upsert');
select throws_ok(
  $$update public.push_subscriptions set user_id = '00000000-0000-4000-8000-00000000000b'$$,
  '42501', null, 'A cannot give a row to B');
select is_empty(
  $$update public.push_subscriptions set device_name = 'x'
    where endpoint = 'https://web.push.apple.com/b' returning id$$,
  'A cannot update the row of B');
select is_empty(
  $$delete from public.push_subscriptions
    where endpoint = 'https://web.push.apple.com/b' returning id$$,
  'A cannot delete the row of B');

-- Checks
select throws_ok(
  $$insert into public.push_subscriptions (endpoint, p256dh, auth) values
    ('http://web.push.apple.com/x', repeat('x', 87), repeat('x', 22))$$,
  '23514', null, 'the endpoint must be https');
select throws_ok(
  $$insert into public.push_subscriptions (endpoint, p256dh, auth) values
    ('https://web.push.apple.com/' || repeat('x', 2048), repeat('x', 87), repeat('x', 22))$$,
  '23514', null, 'the endpoint has a maximum length');
select throws_ok(
  $$insert into public.push_subscriptions (endpoint, p256dh, auth) values
    ('https://web.push.apple.com/x', 'short', repeat('x', 22))$$,
  '23514', null, 'p256dh must have the size of a public key');
select throws_ok(
  $$insert into public.push_subscriptions (endpoint, p256dh, auth) values
    ('https://web.push.apple.com/x', repeat('x', 87), 'short')$$,
  '23514', null, 'auth must have the size of an auth secret');
select throws_ok(
  $$insert into public.push_subscriptions (endpoint, p256dh, auth, device_name) values
    ('https://web.push.apple.com/x', repeat('x', 87), repeat('x', 22), repeat('x', 101))$$,
  '23514', null, 'the device name has a maximum length');

select isnt_empty('delete from public.push_subscriptions returning id', 'A can delete own rows');

-- A token without a user
select set_config('request.jwt.claims', '{}', true);
select is_empty('select * from public.push_subscriptions', 'without a user id nothing is visible');

-- The Edge Functions
set local role service_role;
select isnt_empty('select endpoint from public.push_subscriptions', 'the server can read every row');
select isnt_empty(
  'update public.push_subscriptions set last_success_at = now() returning id',
  'the server can record a success');
select isnt_empty('delete from public.push_subscriptions returning id',
  'the server can delete expired rows');

reset role;
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values
  ('00000000-0000-4000-8000-00000000000b', 'https://web.push.apple.com/b', repeat('b', 87), repeat('b', 22));
delete from auth.users where id = '00000000-0000-4000-8000-00000000000b';
select is_empty('select id from public.push_subscriptions', 'deleting a user deletes the devices');

select * from finish();
rollback;
