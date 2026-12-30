-- ============================================================================
-- NarsiTalk — Complete Idempotent Database Schema, RLS, Realtime & Storage
-- Paste into the Supabase SQL Editor and run. Safe to re-run multiple times.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Core Tables
-- ----------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text unique,
  phone text unique,
  display_name text,
  avatar_url text,
  about text,
  chat_lock_pin_hash text,
  is_online boolean not null default false,
  last_seen timestamptz,
  is_admin boolean not null default false,
  is_banned boolean not null default false,
  banned_reason text,
  created_at timestamptz not null default now()
);

-- Enforce unique email on databases created before this constraint existed
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_email_key'
  ) then
    alter table public.profiles add constraint profiles_email_key unique (email);
  end if;
end $$;

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  pinned_message_id uuid,
  disappear_after_seconds integer check (disappear_after_seconds in (null, 86400, 604800, 7776000))
);

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  is_locked boolean not null default false,
  last_read_at timestamptz,
  joined_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  reply_to_id uuid references public.messages (id) on delete set null,
  body text not null default '',
  media_url text,
  media_type text check (media_type in (null, 'image', 'video', 'audio', 'document', 'location')),
  file_size_bytes bigint not null default 0,
  is_hd boolean not null default false,
  is_view_once boolean not null default false,
  viewed_at timestamptz,
  is_deleted boolean not null default false,
  edited_at timestamptz,
  expires_at timestamptz,
  system_type text check (system_type in ('missed_voice_call', 'missed_video_call')),
  call_id uuid,
  created_at timestamptz not null default now()
);

alter table public.messages add column if not exists system_type text;
alter table public.messages add column if not exists call_id uuid;

do $$
begin
  if exists (select 1 from pg_constraint where conname = 'messages_system_type_check') then
    alter table public.messages drop constraint messages_system_type_check;
  end if;
  alter table public.messages add constraint messages_system_type_check
    check (system_type in (null, 'missed_voice_call', 'missed_video_call'));
end $$;

create unique index if not exists messages_call_id_unique
  on public.messages (call_id) where call_id is not null;

-- conversations.pinned_message_id -> messages.id (added after both tables exist)
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'conversations_pinned_message_id_fkey'
  ) then
    alter table public.conversations
      add constraint conversations_pinned_message_id_fkey
      foreign key (pinned_message_id) references public.messages (id) on delete set null;
  end if;
end $$;

create table if not exists public.message_reactions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  emoji text not null,
  created_at timestamptz not null default now(),
  unique (message_id, user_id)
);

create table if not exists public.starred_messages (
  user_id uuid not null references public.profiles (id) on delete cascade,
  message_id uuid not null references public.messages (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, message_id)
);

create table if not exists public.blocked_users (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reported_user_id uuid not null references public.profiles (id) on delete cascade,
  message_id uuid references public.messages (id) on delete set null,
  reason text not null,
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  created_at timestamptz not null default now()
);

create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  message text not null,
  is_active boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.call_logs (
  id uuid primary key default gen_random_uuid(),
  caller_id uuid not null references public.profiles (id) on delete cascade,
  callee_id uuid not null references public.profiles (id) on delete cascade,
  call_type text not null check (call_type in ('audio', 'video')),
  status text not null check (status in ('completed', 'missed', 'declined', 'busy', 'no_answer')),
  duration_seconds integer not null default 0,
  created_at timestamptz not null default now()
);

-- Live call records: one row per call, updated through its entire lifecycle
create table if not exists public.calls (
  id uuid primary key,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  caller_id uuid not null references public.profiles (id) on delete cascade,
  receiver_id uuid not null references public.profiles (id) on delete cascade,
  call_type text not null check (call_type in ('voice', 'video')),
  status text not null check (status in ('calling', 'ringing', 'ongoing', 'missed', 'rejected', 'ended')),
  started_at timestamptz not null default now(),
  answered_at timestamptz,
  ended_at timestamptz
);

alter table public.calls add column if not exists answered_at timestamptz;

-- Global admin-controlled default ringtone & notification tone (single row, id = 1)
create table if not exists public.app_settings (
  id integer primary key check (id = 1),
  default_ringtone_url text not null default 'builtin:classic',
  default_notification_tone_url text not null default 'builtin:soft-chime',
  updated_at timestamptz not null default now()
);

insert into public.app_settings (id) values (1) on conflict (id) do nothing;

-- Client-side Web Push subscriptions for background notifications
create table if not exists public.push_subscriptions (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  subscription jsonb not null,
  updated_at timestamptz not null default now()
);

-- Allow video/document media types on databases created with the older check
do $$
begin
  if exists (select 1 from pg_constraint where conname = 'messages_media_type_check') then
    alter table public.messages drop constraint messages_media_type_check;
  end if;
  alter table public.messages add constraint messages_media_type_check
    check (media_type in (null, 'image', 'video', 'audio', 'document', 'location'));
end $$;

-- ----------------------------------------------------------------------------
-- 2. Indexes & Realtime Replica Identity
-- ----------------------------------------------------------------------------

create index if not exists idx_conversation_members_user on public.conversation_members (user_id);
create index if not exists idx_messages_conversation_created on public.messages (conversation_id, created_at desc);
create index if not exists idx_messages_expires on public.messages (expires_at);
create index if not exists idx_messages_sender on public.messages (sender_id);
create index if not exists idx_reactions_message on public.message_reactions (message_id);
create index if not exists idx_starred_user on public.starred_messages (user_id, created_at desc);
create index if not exists idx_reports_status on public.reports (status, created_at desc);
create index if not exists idx_announcements_active on public.announcements (is_active, created_at desc);
create index if not exists idx_call_logs_created on public.call_logs (created_at desc);
create index if not exists idx_calls_started on public.calls (started_at desc);
create index if not exists idx_calls_receiver_status on public.calls (receiver_id, status);
create index if not exists idx_calls_conversation on public.calls (conversation_id, started_at desc);

alter table public.messages replica identity full;
alter table public.message_reactions replica identity full;
alter table public.conversation_members replica identity full;
alter table public.profiles replica identity full;
alter table public.announcements replica identity full;
alter table public.calls replica identity full;
alter table public.app_settings replica identity full;

-- ----------------------------------------------------------------------------
-- 3. Security-Definer Helper Functions (avoid RLS recursion)
-- ----------------------------------------------------------------------------

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and is_admin = true
  );
$$;

create or replace function public.is_conversation_member(p_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.conversation_members
    where conversation_id = p_conversation_id and user_id = auth.uid()
  );
$$;

create or replace function public.is_blocked_between(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.blocked_users
    where (blocker_id = p_a and blocked_id = p_b)
       or (blocker_id = p_b and blocked_id = p_a)
  );
$$;

create or replace function public.is_user_banned(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = p_user_id and is_banned = true
  );
$$;

create or replace function public.message_conversation(p_message_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select conversation_id from public.messages where id = p_message_id limit 1;
$$;

create or replace function public.can_delete_view_once_media(p_path text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin() or exists (
    select 1
    from public.messages m
    join public.conversation_members cm on cm.conversation_id = m.conversation_id
    where (m.media_url = p_path or m.media_url like '%/' || p_path)
      and m.is_view_once = true
      and m.viewed_at is not null
      and m.sender_id <> auth.uid()
      and cm.user_id = auth.uid()
  );
$$;

-- Permanently delete a non-admin user (profile + all cascaded data).
create or replace function public.admin_delete_user(target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if not public.is_admin() then
    raise exception 'Only administrators can delete users';
  end if;
  if target_user_id is null then
    raise exception 'User id is required';
  end if;
  if target_user_id = auth.uid() then
    raise exception 'Administrators cannot delete their own account from here';
  end if;
  if exists (
    select 1 from public.profiles where id = target_user_id and is_admin = true
  ) then
    raise exception 'Administrator accounts cannot be deleted';
  end if;
  delete from auth.users where id = target_user_id;
end;
$$;

-- Allow a signed-in user to permanently delete their own account.
create or replace function public.delete_own_account()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not authenticated';
  end if;
  delete from auth.users where id = uid;
end;
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated, service_role;
revoke all on function public.is_conversation_member(uuid) from public;
grant execute on function public.is_conversation_member(uuid) to authenticated, service_role;
revoke all on function public.is_blocked_between(uuid, uuid) from public;
grant execute on function public.is_blocked_between(uuid, uuid) to authenticated, service_role;
revoke all on function public.is_user_banned(uuid) from public;
grant execute on function public.is_user_banned(uuid) to authenticated, service_role;
revoke all on function public.message_conversation(uuid) from public;
grant execute on function public.message_conversation(uuid) to authenticated, service_role;
revoke all on function public.can_delete_view_once_media(text) from public;
grant execute on function public.can_delete_view_once_media(text) to authenticated, service_role;
revoke all on function public.admin_delete_user(uuid) from public;
grant execute on function public.admin_delete_user(uuid) to authenticated, service_role;
revoke all on function public.delete_own_account() from public;
grant execute on function public.delete_own_account() to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. Triggers
-- ----------------------------------------------------------------------------

-- Auto-create a profile when an auth user signs up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name, avatar_url)
  values (
    new.id,
    new.email,
    new.raw_user_meta_data ->> 'display_name',
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Protect admin / ban columns from non-admin self-promotion
create or replace function public.enforce_profile_protected_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    if new.is_admin is distinct from old.is_admin
       or new.is_banned is distinct from old.is_banned
       or new.banned_reason is distinct from old.banned_reason then
      raise exception 'Only administrators can modify admin or ban fields';
    end if;
  else
    if old.id = auth.uid() and (new.is_admin = false or new.is_banned = true) then
      raise exception 'Administrators cannot demote or ban themselves';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_profile_admin_fields on public.profiles;
create trigger protect_profile_admin_fields
  before update on public.profiles
  for each row execute function public.enforce_profile_protected_fields();

-- Keep conversations.updated_at fresh and enforce disappearing / block / ban rules
create or replace function public.handle_message_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ttl integer;
begin
  if public.is_user_banned(new.sender_id) then
    raise exception 'Account suspended: you cannot send messages';
  end if;

  if exists (
    select 1 from public.conversation_members cm
    where cm.conversation_id = new.conversation_id
      and cm.user_id <> new.sender_id
      and public.is_blocked_between(new.sender_id, cm.user_id)
  ) then
    raise exception 'Messaging is blocked between these users';
  end if;

  if not exists (
    select 1 from public.conversation_members cm
    where cm.conversation_id = new.conversation_id and cm.user_id = new.sender_id
  ) then
    raise exception 'Only conversation members can send messages';
  end if;

  select disappear_after_seconds into v_ttl
    from public.conversations where id = new.conversation_id;

  if new.expires_at is null and v_ttl is not null then
    new.expires_at := now() + make_interval(secs => v_ttl);
  end if;

  update public.conversations
    set updated_at = now()
    where id = new.conversation_id;

  return new;
end;
$$;

drop trigger if exists on_message_created on public.messages;
create trigger on_message_created
  before insert on public.messages
  for each row execute function public.handle_message_insert();

create or replace function public.touch_conversation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.updated_at is not distinct from old.updated_at then
    new.updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists conversations_touch_updated_at on public.conversations;
create trigger conversations_touch_updated_at
  before update on public.conversations
  for each row execute function public.touch_conversation();

-- ----------------------------------------------------------------------------
-- 5. Row Level Security Policies
-- ----------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.message_reactions enable row level security;
alter table public.starred_messages enable row level security;
alter table public.blocked_users enable row level security;
alter table public.reports enable row level security;
alter table public.announcements enable row level security;
alter table public.call_logs enable row level security;
alter table public.calls enable row level security;
alter table public.app_settings enable row level security;
alter table public.push_subscriptions enable row level security;

-- Helpers to drop policies if they exist (idempotent re-runs)
create or replace function public.drop_policy_if_exists(p_table text, p_name text)
returns void language plpgsql as $$
begin
  execute format('drop policy if exists %I on public.%I', p_name, p_table);
end;
$$;

create or replace function public.drop_storage_policy_if_exists(p_name text)
returns void language plpgsql as $$
begin
  execute format('drop policy if exists %I on storage.objects', p_name);
end;
$$;

-- PROFILES
select public.drop_policy_if_exists('profiles', 'Profiles are searchable by authenticated users');
create policy "Profiles are searchable by authenticated users"
  on public.profiles for select to authenticated using (true);

select public.drop_policy_if_exists('profiles', 'Users update own profile');
create policy "Users update own profile"
  on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

-- CONVERSATIONS
select public.drop_policy_if_exists('conversations', 'Members or admins read conversations');
create policy "Members or admins read conversations"
  on public.conversations for select to authenticated
  using (public.is_conversation_member(id) or public.is_admin());

select public.drop_policy_if_exists('conversations', 'Authenticated users create conversations');
create policy "Authenticated users create conversations"
  on public.conversations for insert to authenticated with check (auth.uid() is not null);

select public.drop_policy_if_exists('conversations', 'Members or admins update conversations');
create policy "Members or admins update conversations"
  on public.conversations for update to authenticated
  using (public.is_conversation_member(id) or public.is_admin())
  with check (public.is_conversation_member(id) or public.is_admin());

select public.drop_policy_if_exists('conversations', 'Admins delete conversations');
create policy "Admins delete conversations"
  on public.conversations for delete to authenticated
  using (public.is_admin());

-- CONVERSATION MEMBERS
select public.drop_policy_if_exists('conversation_members', 'Members or admins read membership');
create policy "Members or admins read membership"
  on public.conversation_members for select to authenticated
  using (public.is_conversation_member(conversation_id) or public.is_admin());

select public.drop_policy_if_exists('conversation_members', 'Users join conversations');
create policy "Users join conversations"
  on public.conversation_members for insert to authenticated
  with check (
    (user_id = auth.uid() or public.is_conversation_member(conversation_id) or public.is_admin())
    and not public.is_user_banned(user_id)
    and not exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = conversation_members.conversation_id
        and public.is_blocked_between(cm.user_id, conversation_members.user_id)
    )
  );

select public.drop_policy_if_exists('conversation_members', 'Users update own membership');
create policy "Users update own membership"
  on public.conversation_members for update to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

select public.drop_policy_if_exists('conversation_members', 'Users leave conversations');
create policy "Users leave conversations"
  on public.conversation_members for delete to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- MESSAGES (expired messages are never visible to regular users)
select public.drop_policy_if_exists('messages', 'Members read unexpired messages');
create policy "Members read unexpired messages"
  on public.messages for select to authenticated
  using (
    public.is_admin()
    or (public.is_conversation_member(conversation_id)
        and (expires_at is null or expires_at > now()))
  );

select public.drop_policy_if_exists('messages', 'Unblocked members send messages');
create policy "Unblocked members send messages"
  on public.messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and not public.is_user_banned(auth.uid())
    and public.is_conversation_member(conversation_id)
    and not exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = messages.conversation_id
        and cm.user_id <> auth.uid()
        and public.is_blocked_between(auth.uid(), cm.user_id)
    )
  );

select public.drop_policy_if_exists('messages', 'Sender edits or deletes own message');
create policy "Sender edits or deletes own message"
  on public.messages for update to authenticated
  using (sender_id = auth.uid() and not public.is_user_banned(auth.uid()))
  with check (sender_id = auth.uid() and not public.is_user_banned(auth.uid()));

select public.drop_policy_if_exists('messages', 'Recipient marks view-once photo opened');
create policy "Recipient marks view-once photo opened"
  on public.messages for update to authenticated
  using (
    is_view_once = true and viewed_at is null
    and sender_id <> auth.uid()
    and public.is_conversation_member(conversation_id)
  )
  with check (
    is_view_once = true and viewed_at is not null
    and sender_id <> auth.uid()
    and public.is_conversation_member(conversation_id)
  );

select public.drop_policy_if_exists('messages', 'Admins moderate messages');
create policy "Admins moderate messages"
  on public.messages for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

select public.drop_policy_if_exists('messages', 'Admins hard-delete messages');
create policy "Admins hard-delete messages"
  on public.messages for delete to authenticated
  using (public.is_admin());

-- MESSAGE REACTIONS
select public.drop_policy_if_exists('message_reactions', 'Members read reactions');
create policy "Members read reactions"
  on public.message_reactions for select to authenticated
  using (public.is_conversation_member(public.message_conversation(message_id)) or public.is_admin());

select public.drop_policy_if_exists('message_reactions', 'Members add reactions');
create policy "Members add reactions"
  on public.message_reactions for insert to authenticated
  with check (
    user_id = auth.uid()
    and not public.is_user_banned(auth.uid())
    and public.is_conversation_member(public.message_conversation(message_id))
  );

select public.drop_policy_if_exists('message_reactions', 'Users remove own reactions');
create policy "Users remove own reactions"
  on public.message_reactions for delete to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- STARRED MESSAGES
select public.drop_policy_if_exists('starred_messages', 'Users read own stars');
create policy "Users read own stars" on public.starred_messages for select to authenticated
  using (user_id = auth.uid());
select public.drop_policy_if_exists('starred_messages', 'Users star messages');
create policy "Users star messages" on public.starred_messages for insert to authenticated
  with check (user_id = auth.uid() and public.is_conversation_member(public.message_conversation(message_id)));
select public.drop_policy_if_exists('starred_messages', 'Users unstar messages');
create policy "Users unstar messages" on public.starred_messages for delete to authenticated
  using (user_id = auth.uid());

-- BLOCKED USERS
select public.drop_policy_if_exists('blocked_users', 'Users read own block list');
create policy "Users read own block list" on public.blocked_users for select to authenticated
  using (blocker_id = auth.uid() or public.is_admin());
select public.drop_policy_if_exists('blocked_users', 'Users block others');
create policy "Users block others" on public.blocked_users for insert to authenticated
  with check (blocker_id = auth.uid() and blocked_id <> auth.uid());
select public.drop_policy_if_exists('blocked_users', 'Users unblock others');
create policy "Users unblock others" on public.blocked_users for delete to authenticated
  using (blocker_id = auth.uid() or public.is_admin());

-- REPORTS
select public.drop_policy_if_exists('reports', 'Reporters and admins read reports');
create policy "Reporters and admins read reports" on public.reports for select to authenticated
  using (reporter_id = auth.uid() or public.is_admin());
select public.drop_policy_if_exists('reports', 'Authenticated users submit reports');
create policy "Authenticated users submit reports" on public.reports for insert to authenticated
  with check (reporter_id = auth.uid() and not public.is_user_banned(auth.uid()));
select public.drop_policy_if_exists('reports', 'Admins update report status');
create policy "Admins update report status" on public.reports for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ANNOUNCEMENTS
select public.drop_policy_if_exists('announcements', 'Everyone reads active announcements');
create policy "Everyone reads active announcements" on public.announcements for select to authenticated
  using (is_active = true or public.is_admin());
select public.drop_policy_if_exists('announcements', 'Admins create announcements');
create policy "Admins create announcements" on public.announcements for insert to authenticated
  with check (public.is_admin());
select public.drop_policy_if_exists('announcements', 'Admins update announcements');
create policy "Admins update announcements" on public.announcements for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
select public.drop_policy_if_exists('announcements', 'Admins delete announcements');
create policy "Admins delete announcements" on public.announcements for delete to authenticated
  using (public.is_admin());

-- CALL LOGS
select public.drop_policy_if_exists('call_logs', 'Participants read own call logs');
create policy "Participants read own call logs"
  on public.call_logs for select to authenticated
  using (caller_id = auth.uid() or callee_id = auth.uid());
select public.drop_policy_if_exists('call_logs', 'Participants create call logs');
create policy "Participants create call logs"
  on public.call_logs for insert to authenticated
  with check ((caller_id = auth.uid() or callee_id = auth.uid()) and not public.is_user_banned(auth.uid()));

-- CALLS
select public.drop_policy_if_exists('calls', 'Participants read own calls');
create policy "Participants read own calls"
  on public.calls for select to authenticated
  using (caller_id = auth.uid() or receiver_id = auth.uid() or public.is_admin());
select public.drop_policy_if_exists('calls', 'Caller creates call records');
create policy "Caller creates call records"
  on public.calls for insert to authenticated
  with check (caller_id = auth.uid() and not public.is_user_banned(auth.uid()));
select public.drop_policy_if_exists('calls', 'Participants update call status');
create policy "Participants update call status"
  on public.calls for update to authenticated
  using (caller_id = auth.uid() or receiver_id = auth.uid())
  with check (caller_id = auth.uid() or receiver_id = auth.uid());

-- APP SETTINGS (readable by all signed-in users, editable only by admins)
select public.drop_policy_if_exists('app_settings', 'Authenticated users read app settings');
create policy "Authenticated users read app settings"
  on public.app_settings for select to authenticated using (true);
select public.drop_policy_if_exists('app_settings', 'Admins update app settings');
create policy "Admins update app settings"
  on public.app_settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
select public.drop_policy_if_exists('app_settings', 'Admins insert app settings');
create policy "Admins insert app settings"
  on public.app_settings for insert to authenticated with check (public.is_admin());

-- PUSH SUBSCRIPTIONS (each user manages only their own subscription)
select public.drop_policy_if_exists('push_subscriptions', 'Users read own push subscription');
create policy "Users read own push subscription"
  on public.push_subscriptions for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
select public.drop_policy_if_exists('push_subscriptions', 'Users insert own push subscription');
create policy "Users insert own push subscription"
  on public.push_subscriptions for insert to authenticated
  with check (user_id = auth.uid());
select public.drop_policy_if_exists('push_subscriptions', 'Users update own push subscription');
create policy "Users update own push subscription"
  on public.push_subscriptions for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
select public.drop_policy_if_exists('push_subscriptions', 'Users delete own push subscription');
create policy "Users delete own push subscription"
  on public.push_subscriptions for delete to authenticated
  using (user_id = auth.uid());

-- ----------------------------------------------------------------------------
-- 6. Supabase Realtime Publication
-- ----------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array['messages', 'message_reactions', 'conversation_members', 'profiles', 'announcements', 'call_logs', 'calls', 'app_settings']
  loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 7. Storage Bucket & Policies (narsitalk-media)
-- ----------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit)
values ('narsitalk-media', 'narsitalk-media', true, 52428800)
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit;

select public.drop_storage_policy_if_exists('Anyone reads narsitalk-media');
create policy "Anyone reads narsitalk-media"
  on storage.objects for select to authenticated
  using (bucket_id = 'narsitalk-media');

select public.drop_storage_policy_if_exists('Users upload own narsitalk-media files');
create policy "Users upload own narsitalk-media files"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'narsitalk-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and not public.is_user_banned(auth.uid())
  );

select public.drop_storage_policy_if_exists('Users update own narsitalk-media files');
create policy "Users update own narsitalk-media files"
  on storage.objects for update to authenticated
  using (bucket_id = 'narsitalk-media' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'narsitalk-media' and (storage.foldername(name))[1] = auth.uid()::text);

select public.drop_storage_policy_if_exists('Users delete own and view-once or moderated files');
create policy "Users delete own and view-once or moderated files"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'narsitalk-media'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.can_delete_view_once_media(name)
      or public.is_admin()
    )
  );

-- ----------------------------------------------------------------------------
-- 8. Storage Bucket & Policies (tones — admin default ringtones)
-- ----------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit)
values ('tones', 'tones', true, 5242880)
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit;

select public.drop_storage_policy_if_exists('Authenticated users read tones');
create policy "Authenticated users read tones"
  on storage.objects for select to authenticated
  using (bucket_id = 'tones');

select public.drop_storage_policy_if_exists('Admins upload tones');
create policy "Admins upload tones"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'tones' and public.is_admin());

select public.drop_storage_policy_if_exists('Admins update tones');
create policy "Admins update tones"
  on storage.objects for update to authenticated
  using (bucket_id = 'tones' and public.is_admin())
  with check (bucket_id = 'tones' and public.is_admin());

select public.drop_storage_policy_if_exists('Admins delete tones');
create policy "Admins delete tones"
  on storage.objects for delete to authenticated
  using (bucket_id = 'tones' and public.is_admin());

-- ============================================================================
-- Run this once after your first login to become an admin:
-- UPDATE profiles SET is_admin = true WHERE email = 'venkatanarasimhulu021@gmail.com';
-- ============================================================================
