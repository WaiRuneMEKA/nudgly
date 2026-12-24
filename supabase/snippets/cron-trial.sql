-- Trial from Phase 2: calls the dispatch function every minute, so that every device gets a
-- "Scheduled test" notification. Run it in the SQL editor, and run cron-trial-cleanup.sql as soon
-- as the test is done.
--
-- Before running it:
-- 1. Deploy the dispatch function and set its secrets.
-- 2. Dashboard > Integrations > Vault: add two secrets with exactly these names.
--      project_url      https://<project-ref>.supabase.co
--      dispatch_secret  the same value as DISPATCH_SECRET of the Edge Functions
-- Never write a secret value into this file.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Stops here with a clear message, because otherwise the job would fail silently every minute.
do $$
begin
  if (
    select count(*) from vault.decrypted_secrets
    where name in ('project_url', 'dispatch_secret') and btrim(decrypted_secret) <> ''
  ) <> 2 then
    raise exception 'Add project_url and dispatch_secret to Vault first';
  end if;
end
$$;

-- Running this again replaces the job, because the name is the same.
select cron.schedule(
  'dispatch-trial',
  '* * * * *',
  $$
  select net.http_post(
    url := (
      select rtrim(btrim(decrypted_secret), '/') from vault.decrypted_secrets
      where name = 'project_url'
    ) || '/functions/v1/dispatch',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-dispatch-secret', (
        select btrim(decrypted_secret) from vault.decrypted_secrets where name = 'dispatch_secret'
      )
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
  $$
);

-- To see the answers after a minute or two (200 is good, 401 means the secrets differ), run:
--   select created, status_code, timed_out, error_msg, content
--   from net._http_response order by created desc limit 5;
