-- One row per device that receives push notifications.
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  endpoint text not null unique
    check (endpoint ~ '^https://[^[:space:]]+$' and char_length(endpoint) <= 2048),
  -- Unpadded base64url: a 65-byte P-256 public key and a 16-byte secret.
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{22}$'),
  device_name text not null default '' check (char_length(device_name) <= 100),
  last_success_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.push_subscriptions enable row level security;

create policy "Users manage their own push subscriptions"
  on public.push_subscriptions
  for all
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Projects differ in what new tables grant by default, so start from nothing.
revoke all on table public.push_subscriptions from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.push_subscriptions to authenticated;
-- The Edge Functions read subscriptions, set last_success_at and delete expired rows.
grant select, update, delete on table public.push_subscriptions to service_role;
