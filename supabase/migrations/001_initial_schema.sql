-- AML Europe RegTech: initial tenant-safe PostgreSQL schema
-- Apply with Supabase CLI or the SQL editor after enabling Supabase Auth.
create extension if not exists pgcrypto;

create table if not exists public.organisations (
  id uuid primary key default gen_random_uuid(),
  legal_name text not null,
  registered_country char(2) not null,
  registered_address text,
  entity_type text not null,
  business_sector text not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.organisation_members (
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'compliance_analyst'
    check (role in ('platform_admin','organisation_admin','cco','mlro','compliance_analyst','aml_auditor','aml_consultant','read_only_reviewer')),
  invited_by uuid references auth.users(id) on delete set null,
  joined_at timestamptz not null default now(),
  primary key (organisation_id,user_id)
);

create table if not exists public.organisation_profiles (
  organisation_id uuid primary key references public.organisations(id) on delete cascade,
  regulator text,
  licence_type text,
  group_structure text,
  branch_count integer not null default 0 check (branch_count >= 0),
  business_activities text,
  customer_types text,
  products_services text,
  delivery_channels text,
  countries_of_operation char(2)[] not null default '{}',
  transaction_types text,
  estimated_transaction_volume text,
  existing_aml_framework text,
  profile_version integer not null default 1,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.audit_events (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create index if not exists organisation_members_user_idx on public.organisation_members(user_id);
create index if not exists audit_events_org_time_idx on public.audit_events(organisation_id,created_at desc);

create or replace function public.is_organisation_member(org_id uuid)
returns boolean language sql stable security definer
set search_path = public
as $$ select exists(select 1 from public.organisation_members m where m.organisation_id=org_id and m.user_id=auth.uid()) $$;

alter table public.organisations enable row level security;
alter table public.organisation_members enable row level security;
alter table public.organisation_profiles enable row level security;
alter table public.audit_events enable row level security;

drop policy if exists "members read own organisations" on public.organisations;
create policy "members read own organisations" on public.organisations for select using (public.is_organisation_member(id));
drop policy if exists "authenticated users create organisation" on public.organisations;
create policy "authenticated users create organisation" on public.organisations for insert to authenticated with check (created_by=auth.uid());
drop policy if exists "organisation admins update organisation" on public.organisations;
create policy "organisation admins update organisation" on public.organisations for update using (exists(select 1 from public.organisation_members m where m.organisation_id=id and m.user_id=auth.uid() and m.role in ('organisation_admin','platform_admin'))) with check (public.is_organisation_member(id));

drop policy if exists "members read membership" on public.organisation_members;
create policy "members read membership" on public.organisation_members for select using (public.is_organisation_member(organisation_id));
create or replace function public.is_organisation_admin(org_id uuid)
returns boolean language sql stable security definer
set search_path = public
as $function$
  select exists(
    select 1 from public.organisation_members m
    where m.organisation_id = org_id
      and m.user_id = auth.uid()
      and m.role in ('organisation_admin', 'platform_admin')
  );
$function$;
drop policy if exists "admins manage membership" on public.organisation_members;
create policy "admins manage membership" on public.organisation_members for all using (public.is_organisation_admin(organisation_id)) with check (public.is_organisation_admin(organisation_id));

drop policy if exists "members access organisation profile" on public.organisation_profiles;
create policy "members access organisation profile" on public.organisation_profiles for all using (public.is_organisation_member(organisation_id)) with check (public.is_organisation_member(organisation_id));

drop policy if exists "members read audit events" on public.audit_events;
create policy "members read audit events" on public.audit_events for select using (public.is_organisation_member(organisation_id));
drop policy if exists "members insert audit events" on public.audit_events;
create policy "members insert audit events" on public.audit_events for insert with check (public.is_organisation_member(organisation_id) and actor_id=auth.uid());

-- Organisation creation must be performed in a trusted server-side transaction:
-- insert organisation, then its creator as organisation_admin, then profile.
-- Never expose the Supabase service-role key in browser code.

-- Automatically grant the creator organisation_admin membership on organisation creation.
create or replace function public.add_organisation_creator()
returns trigger language plpgsql security definer
set search_path = public
as $$ begin
  insert into public.organisation_members(organisation_id,user_id,role)
  values(new.id,new.created_by,'organisation_admin');
  return new;
end $$;
drop trigger if exists organisation_creator_membership on public.organisations;
create trigger organisation_creator_membership after insert on public.organisations
for each row execute function public.add_organisation_creator();
