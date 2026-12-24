-- Rules for everything in the public schema, so that later migrations are covered as well.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(12);

select is_empty(
  $$select relname from pg_class
    where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity$$,
  'every table has row level security');

-- A view would skip row level security of the tables below it, unless it is a security invoker.
select is_empty(
  $$select relname from pg_class
    where relnamespace = 'public'::regnamespace
      and (relkind = 'm' or (relkind = 'v' and not coalesce(reloptions::text ~ 'security_invoker=(true|on|1)', false)))$$,
  'no view reads around row level security');

select is_empty(
  $$select relname, privilege from pg_class,
      unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) as privilege
    where relnamespace = 'public'::regnamespace and relkind in ('r', 'p', 'v', 'm', 'f')
      and has_table_privilege('anon', oid, privilege)$$,
  'anon has no privilege on a table');
select is_empty(
  $$select relname, privilege from pg_class, unnest(array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) as privilege
    where relnamespace = 'public'::regnamespace and relkind in ('r', 'p', 'v', 'm', 'f')
      and has_any_column_privilege('anon', oid, privilege)$$,
  'anon has no privilege on a column');
select is_empty(
  $$select relname from pg_class
    where relnamespace = 'public'::regnamespace
      -- The function fails for anything else, and the order of an "and" is not fixed.
      and case when relkind = 'S' then has_sequence_privilege('anon', oid, 'USAGE, SELECT, UPDATE') end$$,
  'anon has no privilege on a sequence');

-- anon is a member of PUBLIC, so this finds grants to PUBLIC too.
select is_empty(
  $$select oid::regprocedure from pg_proc
    where pronamespace in ('public'::regnamespace, 'private'::regnamespace)
      and has_function_privilege('anon', oid, 'EXECUTE')$$,
  'anon and PUBLIC cannot execute a function');
select ok(not has_schema_privilege('anon', 'private', 'USAGE'), 'anon cannot use the private schema');

select is_empty(
  $$select oid::regprocedure from pg_proc where prosecdef and pronamespace = 'public'::regnamespace$$,
  'no function in public is a security definer');
select is_empty(
  $$select oid::regprocedure from pg_proc
    where prosecdef and pronamespace = 'private'::regnamespace
      and (has_function_privilege('authenticated', oid, 'EXECUTE')
        or not coalesce('search_path=""' = any (proconfig), false))$$,
  'users cannot execute security definers, and those have an empty search_path');

-- Bookkeeping columns and the owner
select is_empty(
  $$select attrelid::regclass, attname from pg_attribute
    where attrelid in ('public.user_settings'::regclass, 'public.categories'::regclass,
        'public.items'::regclass, 'public.occurrence_states'::regclass, 'public.reminders'::regclass)
      and attname in ('user_id', 'rev', 'rev_changed_at', 'jobs_rev', 'jobs_built_until',
        'created_at', 'updated_at')
      and (has_column_privilege('authenticated', attrelid, attnum, 'INSERT')
        or has_column_privilege('authenticated', attrelid, attnum, 'UPDATE'))$$,
  'users cannot write bookkeeping columns');

select is_empty(
  $$select relname, privilege from pg_class,
      unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) as privilege
    where oid in ('public.notification_jobs'::regclass, 'public.notification_deliveries'::regclass)
      and has_table_privilege('authenticated', oid, privilege)$$,
  'users have no privilege on the tables of the dispatcher');
select is_empty(
  $$select policyname from pg_policies
    where schemaname = 'public' and tablename in ('notification_jobs', 'notification_deliveries')$$,
  'the tables of the dispatcher have no policy');

select * from finish();
rollback;
