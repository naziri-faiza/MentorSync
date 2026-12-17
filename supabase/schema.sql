-- MentorSync 1-to-1 Mentorship Platform
-- Run this script in your Supabase project's SQL Editor.

create extension if not exists pgcrypto;

-- 1. Profiles table (linked 1-to-1 with auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (char_length(trim(full_name)) >= 1),
  email text not null unique,
  role text not null check (role in ('mentor', 'student')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Automatically create a profile when a new auth user signs up.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_role text;
  requested_name text;
begin
  requested_role := coalesce(new.raw_user_meta_data ->> 'role', 'student');
  if requested_role not in ('mentor', 'student') then
    requested_role := 'student';
  end if;

  requested_name := nullif(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), '');
  if requested_name is null then
    requested_name := split_part(coalesce(new.email, 'user'), '@', 1);
  end if;

  insert into public.profiles (id, full_name, email, role)
  values (new.id, requested_name, lower(new.email), requested_role)
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Prevent users from changing their role or id after registration.
create or replace function public.protect_profile_role()
returns trigger
language plpgsql
as $$
begin
  if new.role is distinct from old.role then
    raise exception 'Role cannot be changed after registration';
  end if;
  if new.id is distinct from old.id then
    raise exception 'Profile ID cannot be changed';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_protect_profile_role on public.profiles;
create trigger trg_protect_profile_role
  before update on public.profiles
  for each row execute function public.protect_profile_role();

-- Row Level Security for profiles
alter table public.profiles enable row level security;

grant usage on schema public to anon, authenticated, service_role;
grant select, update on public.profiles to authenticated;
grant all on public.profiles to service_role;

drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile"
  on public.profiles
  for select
  to authenticated
  using (auth.uid() = id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
  on public.profiles
  for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- 2. Mentor <-> Student assignments (one mentor can have many assigned students)
create table if not exists public.mentor_students (
  id uuid primary key default gen_random_uuid(),
  mentor_id uuid not null references public.profiles(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint mentor_students_unique unique (mentor_id, student_id),
  constraint mentor_students_distinct check (mentor_id <> student_id)
);

create index if not exists idx_mentor_students_mentor on public.mentor_students(mentor_id);
create index if not exists idx_mentor_students_student on public.mentor_students(student_id);

alter table public.mentor_students enable row level security;
grant select, insert, delete on public.mentor_students to authenticated;
grant all on public.mentor_students to service_role;

drop policy if exists "Mentors and assigned students can view assignments" on public.mentor_students;
create policy "Mentors and assigned students can view assignments"
  on public.mentor_students
  for select
  to authenticated
  using (auth.uid() = mentor_id or auth.uid() = student_id);

drop policy if exists "Mentors can assign students" on public.mentor_students;
create policy "Mentors can assign students"
  on public.mentor_students
  for insert
  to authenticated
  with check (
    auth.uid() = mentor_id
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'mentor'
    )
  );

drop policy if exists "Mentors can remove student assignments" on public.mentor_students;
create policy "Mentors can remove student assignments"
  on public.mentor_students
  for delete
  to authenticated
  using (auth.uid() = mentor_id);

-- 3. Private 1-to-1 mentorship sessions table
create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 1 and 140),
  topic text check (topic is null or char_length(topic) <= 500),
  mentor_id uuid not null references public.profiles(id) on delete cascade,
  assigned_student_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'active', 'ended')),
  invite_token text not null unique,
  scheduled_start_at timestamptz not null default now(),
  duration_minutes integer not null default 60 check (duration_minutes between 15 and 240),
  scheduled_end_at timestamptz not null default (now() + interval '60 minutes'),
  language text not null default 'javascript' check (language in ('javascript', 'python')),
  code_snapshot text not null default '',
  snapshot_updated_at timestamptz,
  student_joined_at timestamptz,
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sessions_distinct_participants check (mentor_id <> assigned_student_id),
  constraint sessions_valid_window check (scheduled_end_at > scheduled_start_at)
);

-- Safe migrations if sessions table already existed
alter table public.sessions add column if not exists scheduled_start_at timestamptz not null default now();
alter table public.sessions add column if not exists duration_minutes integer not null default 60;
alter table public.sessions add column if not exists scheduled_end_at timestamptz not null default (now() + interval '60 minutes');
alter table public.sessions add column if not exists language text not null default 'javascript';
alter table public.sessions add column if not exists code_snapshot text not null default '';
alter table public.sessions add column if not exists snapshot_updated_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'sessions_valid_window'
  ) then
    alter table public.sessions
      add constraint sessions_valid_window check (scheduled_end_at > scheduled_start_at);
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'sessions_language_check'
  ) then
    alter table public.sessions
      add constraint sessions_language_check check (language in ('javascript', 'python'));
  end if;
end $$;

create index if not exists idx_sessions_mentor_id on public.sessions(mentor_id);
create index if not exists idx_sessions_student_id on public.sessions(assigned_student_id);

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_sessions_updated_at on public.sessions;
create trigger trg_sessions_updated_at
  before update on public.sessions
  for each row execute function public.touch_updated_at();

-- Row Level Security for sessions
alter table public.sessions enable row level security;

grant select, insert, update, delete on public.sessions to authenticated;
grant all on public.sessions to service_role;

drop policy if exists "Participants can view their own sessions" on public.sessions;
create policy "Participants can view their own sessions"
  on public.sessions
  for select
  to authenticated
  using (auth.uid() = mentor_id or auth.uid() = assigned_student_id);

drop policy if exists "Mentors can create sessions" on public.sessions;
create policy "Mentors can create sessions"
  on public.sessions
  for insert
  to authenticated
  with check (
    auth.uid() = mentor_id
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'mentor'
    )
  );

drop policy if exists "Mentors can update own sessions" on public.sessions;
create policy "Mentors can update own sessions"
  on public.sessions
  for update
  to authenticated
  using (auth.uid() = mentor_id)
  with check (auth.uid() = mentor_id);

drop policy if exists "Mentors can delete own sessions" on public.sessions;
create policy "Mentors can delete own sessions"
  on public.sessions
  for delete
  to authenticated
  using (auth.uid() = mentor_id);

-- 4. Saved & shared code snippets
create table if not exists public.code_snippets (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  creator_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 120),
  language text not null check (language in ('javascript', 'python')),
  content text not null check (char_length(content) between 1 and 50000),
  created_at timestamptz not null default now()
);

create index if not exists idx_code_snippets_session on public.code_snippets(session_id, created_at desc);

alter table public.code_snippets enable row level security;
grant select, insert on public.code_snippets to authenticated;
grant all on public.code_snippets to service_role;

drop policy if exists "Participants can view session snippets" on public.code_snippets;
create policy "Participants can view session snippets"
  on public.code_snippets
  for select
  to authenticated
  using (
    exists (
      select 1 from public.sessions s
      where s.id = session_id
        and (s.mentor_id = auth.uid() or s.assigned_student_id = auth.uid())
    )
  );

drop policy if exists "Participants can create session snippets" on public.code_snippets;
create policy "Participants can create session snippets"
  on public.code_snippets
  for insert
  to authenticated
  with check (
    auth.uid() = creator_id
    and exists (
      select 1 from public.sessions s
      where s.id = session_id
        and (s.mentor_id = auth.uid() or s.assigned_student_id = auth.uid())
    )
  );

-- 5. Persistent session chat & authoritative system messages
create table if not exists public.session_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  sender_id uuid references public.profiles(id) on delete set null,
  message_type text not null check (message_type in ('text', 'snippet', 'system')),
  content text not null check (char_length(content) between 1 and 5000),
  snippet_id uuid references public.code_snippets(id) on delete set null,
  system_event text,
  created_at timestamptz not null default now()
);

create index if not exists idx_session_messages_session_created
  on public.session_messages(session_id, created_at asc);

alter table public.session_messages enable row level security;
grant select, insert on public.session_messages to authenticated;
grant all on public.session_messages to service_role;

drop policy if exists "Participants can view session messages" on public.session_messages;
create policy "Participants can view session messages"
  on public.session_messages
  for select
  to authenticated
  using (
    exists (
      select 1 from public.sessions s
      where s.id = session_id
        and (s.mentor_id = auth.uid() or s.assigned_student_id = auth.uid())
    )
  );

-- Clients can never insert 'system' messages directly
drop policy if exists "Participants can send non-system messages" on public.session_messages;
create policy "Participants can send non-system messages"
  on public.session_messages
  for insert
  to authenticated
  with check (
    message_type in ('text', 'snippet')
    and auth.uid() = sender_id
    and exists (
      select 1 from public.sessions s
      where s.id = session_id
        and (s.mentor_id = auth.uid() or s.assigned_student_id = auth.uid())
    )
  );

-- Backfill profiles for any auth.users created before this script was run
insert into public.profiles (id, full_name, email, role)
select
  u.id,
  coalesce(nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''), split_part(coalesce(u.email, 'user'), '@', 1)),
  lower(u.email),
  case
    when (u.raw_user_meta_data ->> 'role') in ('mentor', 'student') then (u.raw_user_meta_data ->> 'role')
    else 'student'
  end
from auth.users u
on conflict (id) do nothing;

-- Refresh PostgREST schema cache
notify pgrst, 'reload schema';
