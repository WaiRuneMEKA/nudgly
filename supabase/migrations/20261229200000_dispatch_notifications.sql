-- Sends the alerts. Every minute, cron wakes the Edge Function "dispatch" when there is something to do.
-- It first writes the jobs of all items that changed (get_items_to_build, save_item_jobs), then claims the
-- jobs that are due (claim_jobs), sends them, and stores what came of each (finish_job).
--
-- Several dispatchers can run at the same time, and any of them can stop at any point:
--   * A job is claimed for 5 minutes. After that another dispatcher takes it, up to 4 attempts in total.
--   * jobs_rev = rev means that the jobs of an item are those of its current version. Only then are they sent.
--   * So an alert is sent at least once, and twice only when a dispatcher stopped between sending and
--     finish_job. The second notification has the same tag and replaces the first.
--
-- Deploy the function before this migration, because cron calls it from the first minute on.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- For get_items_to_build. items_dirty_idx has the items that changed.
create index items_built_until_idx on public.items (jobs_built_until) where deleted_at is null;

-- An alert that no longer exists while a dispatcher is sending it. The row cannot be deleted then, but
-- it must not be tried again.
alter table public.notification_jobs add column is_withdrawn boolean not null default false;

-- What claim_jobs does with a job now, or null for nothing. invoke_dispatch_if_needed uses it as well, so
-- that cron never wakes the dispatcher for a job that cannot be claimed.
--   miss     it is too late to send it
--   give_up  the last attempt never came to an end
--   send     the alert is still right
create function private.get_job_step(job public.notification_jobs) returns text
language sql stable set search_path = '' as $$
  select case
    when (case job.status
      when 'pending' then job.next_attempt_at <= now()
      when 'processing' then job.locked_until <= now()
    end) is not true then null
    when job.fire_at < now() - interval '12 hours' then 'miss'
    when job.attempts >= 4 then 'give_up'
    when not job.is_withdrawn and exists (
      select from public.items i
      -- Otherwise the item waits for its jobs to be built, which may delete this one.
      where i.id = job.item_id and i.deleted_at is null and i.jobs_rev = i.rev
        and not exists (
          select from public.occurrence_states s
          where s.item_id = i.id and s.occurrence_key = job.occurrence_key
            and (s.is_cancelled or (s.completed_at is not null and i.kind = 'task'))
        )
    ) then 'send'
  end;
$$;

-- Whether an alert at that time already came before the item changed, although it was one of another occurrence
-- or item: "sent", "processing" while it is on its way, or null. That is so when the alert just came and then
--   * the item starts or stops repeating, so that "single" becomes a date or the other way round. Between two
--     dates it is the alert of another day, such as a new one for tomorrow, 1 day before.
--   * edit_occurrence makes a new item of the occurrence. All of that has the time of one transaction. The
--     series no longer has the occurrence: it is cancelled, or was the last one, or the series ends before it.
--     Only the end has no time of its own. The series can have changed again since then, but not before.
-- Known gaps, all within the minute of the alert and before the next build:
--   * An item that was created on its own just before the series was ended looks as if it came from that series.
--     Its alert is lost when it has the same time.
--   * A job that waits for another attempt because some devices failed does not count. The alert of the new
--     item then goes to all devices, also to those that have it.
create function private.get_earlier_alert(item public.items, p_key text, p_fire_at timestamptz) returns text
language sql stable set search_path = '' as $$
  select j.status
  from public.notification_jobs j join public.items s on s.id = j.item_id
  where j.user_id = item.user_id and j.fire_at = p_fire_at
    and (j.status = 'sent' or (j.status = 'processing' and j.locked_until > now()))
    and case when s.id = item.id then (j.occurrence_key = 'single') <> (p_key = 'single')
      else item.created_at > p_fire_at and (
      s.deleted_at = item.created_at
      or exists (
        select from public.occurrence_states o
        where o.item_id = s.id and o.occurrence_key = j.occurrence_key
          and o.is_cancelled and o.updated_at = item.created_at
      )
      or (s.rev_changed_at >= item.created_at
        and private.rule_until(s.rrule) < private.parse_date(j.occurrence_key))
      ) end
  order by j.status desc
  limit 1;
$$;

-- API of the dispatcher ----------------------------------------------------------------------------

-- The items whose jobs are out of date or end within 7 days, in the order of their id, with everything that
-- getAlerts() needs. One statement, so rev, reminders and states belong together. One value instead of rows,
-- because the API cuts off lists. Pass the last id to continue behind it.
create function public.get_items_to_build(p_limit integer, p_after uuid default null) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', i.id, 'rev', i.rev, 'kind', i.kind, 'all_day', i.all_day, 'start_at', i.start_at,
    'end_at', i.end_at, 'start_date', i.start_date, 'end_date', i.end_date, 'timezone', i.timezone,
    'rrule', i.rrule, 'deleted_at', i.deleted_at,
    'reminders', (
      select coalesce(jsonb_agg(jsonb_build_object('type', r.type, 'minutes_before', r.minutes_before,
        'days_before', r.days_before, 'at_time', r.at_time, 'remind_at', r.remind_at)), '[]')
      from public.reminders r where r.item_id = i.id),
    'states', (
      select coalesce(jsonb_agg(jsonb_build_object('occurrence_key', s.occurrence_key,
        'completed_at', s.completed_at, 'is_cancelled', s.is_cancelled)), '[]')
      from public.occurrence_states s where s.item_id = i.id)
  ) order by i.id), '[]')
  from (
    select * from public.items
    where (jobs_rev <> rev or (deleted_at is null and jobs_built_until < now() + interval '7 days'))
      and (p_after is null or id > p_after)
    order by id
    limit p_limit
  ) i;
$$;

-- Makes the jobs of an item equal to its alerts, a list of {occurrence_key, occurs_at, fire_at}. Returns
-- false without a change when the item has to be built again later: it is not at that rev any more, or it
-- depends on a message that is on its way.
create function public.save_item_jobs(
  p_item_id uuid, p_rev integer, p_built_until timestamptz, p_alerts jsonb
) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare
  v_item public.items;
  v_from timestamptz;
begin
  -- Every change of an item, its reminders or its states updates this row, so it waits for the lock.
  select * into v_item from public.items where id = p_item_id for no key update;
  if not found or v_item.rev is distinct from p_rev then
    return false;
  end if;

  -- New jobs must not be from before the change, or a new item would send alerts of the past. Alerts are set
  -- to the minute: one for 20:42 that was saved at 20:42:20 still counts. Items from before
  -- the dispatcher existed have the time of its start in jobs_built_until until their first build. Another
  -- build of the same rev, also by a dispatcher that ran at the same time, has decided about everything until
  -- now, or until jobs_built_until when that has passed. Not about what is to come: the same alert can get
  -- another time when the data of a timezone changes. The null of a new item means no such limit.
  -- Known gap: when an item changes again before its first build, its alerts from before that minute are lost.
  -- That takes a dispatcher that did not run for a while.
  v_from := greatest(date_trunc('minute', v_item.rev_changed_at),
    case when v_item.jobs_rev in (0, p_rev) and v_item.jobs_built_until is not null
      then least(v_item.jobs_built_until, now()) end);

  -- Whether such an alert still has to be sent is known as soon as the other message has arrived or failed.
  if exists (
    select from jsonb_to_recordset(p_alerts) as a (occurrence_key text, fire_at timestamptz)
    where a.fire_at >= v_from and a.fire_at < v_item.rev_changed_at
      and private.get_earlier_alert(v_item, a.occurrence_key, a.fire_at) = 'processing'
      and not exists (
        select from public.notification_jobs j
        where j.item_id = p_item_id and j.occurrence_key = a.occurrence_key and j.fire_at = a.fire_at
      )
  ) then
    return false;
  end if;

  -- First mark, then delete. The update waits for a claim_jobs or finish_job that has the row, checks its new
  -- status, and keeps the row locked from then on. So whatever they made of it, the job is either deleted
  -- or, while somebody is sending it, marked. Whoever holds an unexpired lock needs the row.
  update public.notification_jobs j set is_withdrawn = true
  where j.item_id = p_item_id and j.status in ('pending', 'processing') and not exists (
    select from jsonb_to_recordset(p_alerts) as a (occurrence_key text, fire_at timestamptz)
    where a.occurrence_key = j.occurrence_key and a.fire_at = j.fire_at
  );
  delete from public.notification_jobs j
  where j.item_id = p_item_id and j.is_withdrawn
    and (j.status = 'pending' or (j.status = 'processing' and j.locked_until <= now()))
    and not exists (
      select from jsonb_to_recordset(p_alerts) as a (occurrence_key text, fire_at timestamptz)
      where a.occurrence_key = j.occurrence_key and a.fire_at = j.fire_at
    );

  -- Jobs that are there already stay, also when they are older than the change: somebody can edit the title in
  -- the second in which the alert is due.
  update public.notification_jobs j set is_withdrawn = false, occurs_at = a.occurs_at
  from jsonb_to_recordset(p_alerts) as a (occurrence_key text, occurs_at timestamptz, fire_at timestamptz)
  where j.item_id = p_item_id and j.status in ('pending', 'processing')
    and a.occurrence_key = j.occurrence_key and a.fire_at = j.fire_at
    and (j.is_withdrawn or j.occurs_at is distinct from a.occurs_at);

  insert into public.notification_jobs
    (user_id, item_id, occurrence_key, occurs_at, fire_at, next_attempt_at)
  select v_item.user_id, p_item_id, a.occurrence_key, a.occurs_at, a.fire_at, a.fire_at
  from jsonb_to_recordset(p_alerts) as a (occurrence_key text, occurs_at timestamptz, fire_at timestamptz)
  where a.fire_at >= v_from
    and (a.fire_at >= v_item.rev_changed_at or private.get_earlier_alert(v_item, a.occurrence_key, a.fire_at) is null)
  -- The same alert was sent, failed or was missed before. It never comes twice.
  on conflict (item_id, occurrence_key, fire_at) do nothing;

  update public.items set jobs_rev = p_rev, jobs_built_until = p_built_until where id = p_item_id;
  return true;
end;
$$;

-- Takes up to p_limit jobs that are due, and returns each with what its message needs and with the devices
-- that did not get it yet. Calendars that are hidden or archived send their alerts too.
create function public.claim_jobs(p_limit integer) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_jobs jsonb;
begin
  -- When a locked row was changed in the meantime, Postgres checks the conditions again with its new values.
  -- That is why they are about the locked row itself, here and below. The first two also find the index.
  update public.notification_jobs j
  set status = case when done.delivered_at is not null then 'sent'
      when done.step = 'miss' then 'missed' else 'failed' end,
    sent_at = done.delivered_at,
    last_error = case when done.step = 'give_up' then 'interrupted' else j.last_error end,
    locked_until = null
  from (
    select d.id, private.get_job_step(d) as step, (
      select max(delivered_at) from public.notification_deliveries where job_id = d.id
    ) as delivered_at
    from public.notification_jobs d
    where d.status in ('pending', 'processing') and d.next_attempt_at <= now()
      and private.get_job_step(d) in ('miss', 'give_up')
    for update of d skip locked
  ) done
  where j.id = done.id;

  with due as materialized (
    select d.id from public.notification_jobs d
    where d.status in ('pending', 'processing') and d.next_attempt_at <= now()
      and private.get_job_step(d) = 'send'
    order by d.next_attempt_at, d.id
    limit p_limit
    for update of d skip locked
  ), claimed as (
    update public.notification_jobs j
    set status = 'processing', attempts = j.attempts + 1, locked_until = now() + interval '5 minutes'
    from due where j.id = due.id
    returning j.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', j.id, 'attempt', j.attempts, 'item_id', j.item_id, 'occurrence_key', j.occurrence_key,
    'fire_at', j.fire_at, 'title', i.title, 'category', c.name,
    'timezone', coalesce(u.timezone, i.timezone),
    'item', jsonb_build_object('kind', i.kind, 'all_day', i.all_day, 'start_at', i.start_at,
      'end_at', i.end_at, 'start_date', i.start_date, 'end_date', i.end_date, 'timezone', i.timezone,
      'rrule', i.rrule, 'deleted_at', i.deleted_at),
    'subscriptions', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth) order by s.id), '[]')
      from public.push_subscriptions s
      where s.user_id = j.user_id and not exists (
        select from public.notification_deliveries d where d.job_id = j.id and d.subscription_id = s.id))
  ) order by j.fire_at, j.id), '[]')
  into v_jobs
  from claimed j
    join public.items i on i.id = j.item_id
    join public.categories c on c.id = i.category_id
    left join public.user_settings u on u.user_id = j.user_id;
  return v_jobs;
end;
$$;

-- Stores the result of one attempt: the devices that got the message, those that no longer exist, the status
-- codes of the failures, and whether another attempt can help. Returns the new status of the job, or null
-- when the job does not belong to this attempt any more.
--
-- What happened to the devices is true however late it comes, so it is always stored. It also keeps the next
-- attempt from sending to them again. The status belongs to the attempt that has the job now: a dispatcher
-- that was slower than its lock must not end or postpone what another one is sending.
create function public.finish_job(
  p_job_id uuid, p_attempt integer, p_delivered uuid[], p_gone uuid[], p_error text, p_can_retry boolean
) returns text
language plpgsql security invoker set search_path = '' as $$
declare
  v_job public.notification_jobs;
  v_status text;
begin
  select * into v_job from public.notification_jobs where id = p_job_id for no key update;
  -- Many jobs of one user finish together. Always the same order, or they could wait for each other. A device
  -- that is locked cannot be removed before its delivery is stored.
  perform from public.push_subscriptions where id = any (p_delivered || p_gone) order by id for update;

  insert into public.notification_deliveries (job_id, subscription_id)
  select v_job.id, s.id from public.push_subscriptions s
  where v_job.id is not null and s.id = any (p_delivered)
  on conflict do nothing;
  update public.push_subscriptions set last_success_at = now() where id = any (p_delivered);
  delete from public.push_subscriptions where id = any (p_gone);

  if v_job.id is null or v_job.status <> 'processing' or v_job.attempts is distinct from p_attempt then
    return null;
  end if;

  if p_can_retry and v_job.attempts < 4 and not v_job.is_withdrawn then
    v_status := 'pending';
  elsif cardinality(p_delivered) > 0
    or exists (select from public.notification_deliveries where job_id = p_job_id)
  then
    v_status := 'sent';
  elsif p_can_retry and v_job.is_withdrawn then
    -- What save_item_jobs would have done. The alert can come back when the change is undone.
    delete from public.notification_jobs where id = p_job_id;
    return 'withdrawn';
  else
    v_status := 'failed';
  end if;

  update public.notification_jobs set
    status = v_status,
    locked_until = null,
    next_attempt_at = case when v_status = 'pending'
      then now() + (array[1, 5, 15])[attempts] * interval '1 minute' else next_attempt_at end,
    sent_at = case when v_status = 'sent' then now() end,
    last_error = case when v_status = 'failed' then coalesce(p_error, 'no_device') else p_error end
  where id = p_job_id;
  return v_status;
end;
$$;

-- Cron ---------------------------------------------------------------------------------------------

-- Calls the Edge Function when there are jobs to build or to claim. The address and the secret are in Vault,
-- which only the owner of the database can read.
create function private.invoke_dispatch_if_needed() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_secret text;
begin
  if public.get_items_to_build(1) = '[]' and not exists (
    select from public.notification_jobs j
    where j.status in ('pending', 'processing') and j.next_attempt_at <= now()
      and private.get_job_step(j) is not null
  ) then
    return;
  end if;

  select rtrim(btrim(decrypted_secret), '/') into v_url
  from vault.decrypted_secrets where name = 'project_url';
  select btrim(decrypted_secret) into v_secret
  from vault.decrypted_secrets where name = 'dispatch_secret';
  if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
    raise exception 'No alerts are sent: add project_url and dispatch_secret to Vault, see README.md';
  end if;

  perform net.http_post(
    url := v_url || '/functions/v1/dispatch',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-dispatch-secret', v_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
end;
$$;

-- Keeps the database small. Items in the trash stay.
create function private.clean_up_notifications() returns void
language sql security definer set search_path = '' as $$
  delete from cron.job_run_details where coalesce(end_time, start_time) < now() - interval '30 days';
  delete from public.notification_jobs where fire_at < now() - interval '30 days';
$$;

-- Grants -------------------------------------------------------------------------------------------

-- New functions can be executed by everyone until this is taken away.
revoke all on function public.get_items_to_build, public.save_item_jobs, public.claim_jobs, public.finish_job,
  private.get_job_step, private.get_earlier_alert, private.invoke_dispatch_if_needed, private.clean_up_notifications
  from public, anon, authenticated, service_role;
grant execute on function public.get_items_to_build, public.save_item_jobs, public.claim_jobs, public.finish_job,
  private.get_job_step, private.get_earlier_alert
  to service_role;

-- Start --------------------------------------------------------------------------------------------

-- Existing items send nothing from before this moment, see save_item_jobs. This is no edit for the triggers.
update public.items set jobs_built_until = now() where jobs_rev = 0;

select cron.schedule('dispatch-notifications', '* * * * *', 'select private.invoke_dispatch_if_needed()');
select cron.schedule('clean-up-notifications', '17 20 * * *', 'select private.clean_up_notifications()');
