-- Torray Student reference schema for a NEW Supabase project.
-- This file is not applied automatically by the app. Existing deployments must
-- compare their schema/policies and back up data before adapting this migration.
-- Compatible frontend columns are preserved: student_records, student_profiles,
-- academic_tasks. No sample personal data is inserted.

begin;

create table if not exists public.student_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nim text not null check (char_length(nim) between 3 and 24),
  full_name text not null check (char_length(trim(full_name)) between 2 and 100),
  department text not null check (department in ('Teknik Informatika', 'Sistem Informasi', 'Manajemen', 'Akuntansi', 'Ilmu Komunikasi')),
  email text check (email is null or char_length(email) <= 120),
  status text not null default 'Aktif' check (status in ('Aktif', 'Cuti', 'Lulus')),
  created_at timestamptz not null default now()
);
create unique index if not exists student_records_user_nim_lower on public.student_records (user_id, lower(nim));
create index if not exists student_records_user_created on public.student_records (user_id, created_at desc);

create table if not exists public.student_profiles (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  full_name text not null default '' check (char_length(full_name) <= 100),
  nim text not null default '' check (char_length(nim) <= 24),
  study_program text not null default '',
  email text not null default '' check (char_length(email) <= 120),
  created_at timestamptz not null default now()
);

create table if not exists public.academic_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 3 and 120),
  course_name text not null default '' check (char_length(course_name) <= 100),
  description text not null default '' check (char_length(description) <= 2000),
  status text not null default 'Belum dikerjakan' check (status in ('Belum dikerjakan', 'Sedang dikerjakan', 'Selesai')),
  is_demo boolean not null default false,
  due_date date,
  created_at timestamptz not null default now()
);
create index if not exists academic_tasks_user_due on public.academic_tasks (user_id, due_date);

alter table public.student_records enable row level security;
alter table public.student_profiles enable row level security;
alter table public.academic_tasks enable row level security;

-- Policies are intentionally scoped to authenticated users and ownership on
-- both the old and proposed row. Anon has no table grants or policies.
revoke all on public.student_records, public.student_profiles, public.academic_tasks from anon;
grant select, insert, update, delete on public.student_records, public.student_profiles, public.academic_tasks to authenticated;

drop policy if exists torray_student_records_owner on public.student_records;
create policy torray_student_records_owner on public.student_records for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists torray_student_profiles_owner on public.student_profiles;
create policy torray_student_profiles_owner on public.student_profiles for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists torray_academic_tasks_owner on public.academic_tasks;
create policy torray_academic_tasks_owner on public.academic_tasks for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Optional server-generated audit history. No browser INSERT/UPDATE/DELETE
-- privileges are granted. Existing deployments may already have an audit table
-- with a different shape; do not apply this block without comparing it first.
create table if not exists public.student_audit_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  record_id uuid,
  action text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  old_record jsonb,
  new_record jsonb,
  created_at timestamptz not null default now()
);
alter table public.student_audit_log enable row level security;
revoke all on public.student_audit_log from anon, authenticated;
grant select on public.student_audit_log to authenticated;
drop policy if exists torray_student_audit_owner on public.student_audit_log;
create policy torray_student_audit_owner on public.student_audit_log for select to authenticated using ((select auth.uid()) = user_id);

create or replace function public.torray_log_student_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Account deletion cascades remove audit history too; do not create a new
  -- audit row referencing a user that has just been deleted.
  if not exists (
    select 1 from auth.users
    where id = case when TG_OP = 'DELETE' then OLD.user_id else NEW.user_id end
  ) then
    return case when TG_OP = 'DELETE' then OLD else NEW end;
  end if;
  insert into public.student_audit_log (user_id, record_id, action, old_record, new_record)
  values (
    case when TG_OP = 'DELETE' then OLD.user_id else NEW.user_id end,
    case when TG_OP = 'DELETE' then OLD.id else NEW.id end,
    TG_OP,
    case when TG_OP in ('UPDATE', 'DELETE') then to_jsonb(OLD) else null end,
    case when TG_OP in ('INSERT', 'UPDATE') then to_jsonb(NEW) else null end
  );
  return case when TG_OP = 'DELETE' then OLD else NEW end;
end;
$$;
revoke all on function public.torray_log_student_change() from public, anon, authenticated;
drop trigger if exists torray_student_change_log on public.student_records;
create trigger torray_student_change_log after insert or update or delete on public.student_records for each row execute function public.torray_log_student_change();

commit;
