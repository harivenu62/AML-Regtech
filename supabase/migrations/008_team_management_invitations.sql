-- AML Europe RegTech: organisation team management and secure invitation links.
-- Apply after migrations 001-007.
--
-- Invitations are created by authenticated organisation administrators. The platform
-- generates a time-limited link which the administrator shares with the invitee.
-- Invite acceptance is bound to the signed-in user's verified email. No service-role
-- credential is used in the browser.

create table if not exists public.organisation_invitations (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  invited_email text not null,
  role text not null check (role in (
    'organisation_admin','cco','mlro','compliance_analyst',
    'aml_auditor','aml_consultant','read_only_reviewer'
  )),
  status text not null default 'pending'
    check (status in ('pending','accepted','revoked','expired')),
  invited_by uuid not null references auth.users(id) on delete restrict,
  accepted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  revoked_at timestamptz,
  constraint organisation_invitations_email_not_blank check (length(trim(invited_email)) > 3)
);

create unique index if not exists organisation_invitations_one_pending_idx
  on public.organisation_invitations(organisation_id, lower(invited_email))
  where status = 'pending';

create index if not exists organisation_invitations_org_created_idx
  on public.organisation_invitations(organisation_id, created_at desc);

alter table public.organisation_invitations enable row level security;
revoke all on public.organisation_invitations from anon, authenticated;

-- Membership reads are allowed through the existing member-scoped SELECT policy.
-- All writes must use the audited, role-checked functions below.
drop policy if exists "admins manage membership" on public.organisation_members;
revoke insert, update, delete on public.organisation_members from anon, authenticated;
grant select on public.organisation_members to authenticated;

-- Return the organisation's member directory to authorised team administrators only.
create or replace function public.list_organisation_members(p_organisation_id uuid)
returns table (
  member_user_id uuid,
  email text,
  display_name text,
  role text,
  joined_at timestamptz,
  invited_by uuid
)
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $list_members$
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if not exists (
    select 1 from public.organisation_members m
    where m.organisation_id = p_organisation_id
      and m.user_id = auth.uid()
      and m.role in ('organisation_admin','platform_admin')
  ) then
    raise exception 'Only an organisation administrator can manage team members'
      using errcode = '42501';
  end if;

  return query
  select m.user_id,
         u.email::text,
         coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', '')::text,
         m.role,
         m.joined_at,
         m.invited_by
  from public.organisation_members m
  left join auth.users u on u.id = m.user_id
  where m.organisation_id = p_organisation_id
  order by case when m.role in ('organisation_admin','platform_admin') then 0 else 1 end,
           m.joined_at asc;
end;
$list_members$;

create or replace function public.list_organisation_invitations(p_organisation_id uuid)
returns table (
  invitation_id uuid,
  invited_email text,
  invited_role text,
  invitation_status text,
  created_at timestamptz,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $list_invitations$
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if not exists (
    select 1 from public.organisation_members m
    where m.organisation_id = p_organisation_id
      and m.user_id = auth.uid()
      and m.role in ('organisation_admin','platform_admin')
  ) then
    raise exception 'Only an organisation administrator can view team invitations'
      using errcode = '42501';
  end if;

  return query
  select i.id,
         i.invited_email,
         i.role,
         case when i.status = 'pending' and i.expires_at <= now() then 'expired' else i.status end,
         i.created_at,
         i.expires_at
  from public.organisation_invitations i
  where i.organisation_id = p_organisation_id
  order by i.created_at desc;
end;
$list_invitations$;

create or replace function public.create_organisation_invitation(
  p_organisation_id uuid,
  p_email text,
  p_role text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $create_invitation$
declare
  v_actor_id uuid := auth.uid();
  v_actor_role text;
  v_email text := lower(btrim(coalesce(p_email,'')));
  v_existing_user_id uuid;
  v_invitation_id uuid;
begin
  if v_actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select m.role into v_actor_role
  from public.organisation_members m
  where m.organisation_id = p_organisation_id
    and m.user_id = v_actor_id;

  if coalesce(v_actor_role,'') not in ('organisation_admin','platform_admin') then
    raise exception 'Only an organisation administrator can invite team members'
      using errcode = '42501';
  end if;

  if length(v_email) < 5 or position('@' in v_email) < 2 or position('.' in split_part(v_email,'@',2)) < 2 then
    raise exception 'Enter a valid email address' using errcode = '22023';
  end if;

  if coalesce(p_role,'') not in ('organisation_admin','cco','mlro','compliance_analyst','aml_auditor','aml_consultant','read_only_reviewer') then
    raise exception 'The selected role is not available for organisation invitations'
      using errcode = '22023';
  end if;

  if p_role = 'organisation_admin' and v_actor_role <> 'platform_admin' then
    raise exception 'Only a platform administrator can invite another organisation administrator'
      using errcode = '42501';
  end if;

  select u.id into v_existing_user_id
  from auth.users u
  where lower(u.email) = v_email
  limit 1;

  if v_existing_user_id is not null and exists (
    select 1 from public.organisation_members m
    where m.organisation_id = p_organisation_id and m.user_id = v_existing_user_id
  ) then
    raise exception 'This user is already a member of the organisation'
      using errcode = '23505';
  end if;

  update public.organisation_invitations
  set status = 'expired'
  where organisation_id = p_organisation_id
    and lower(invited_email) = v_email
    and status = 'pending'
    and expires_at <= now();

  select i.id into v_invitation_id
  from public.organisation_invitations i
  where i.organisation_id = p_organisation_id
    and lower(i.invited_email) = v_email
    and i.status = 'pending'
    and i.expires_at > now()
  for update;

  if v_invitation_id is not null then
    update public.organisation_invitations
    set role = p_role,
        invited_by = v_actor_id,
        expires_at = now() + interval '7 days'
    where id = v_invitation_id;
  else
    insert into public.organisation_invitations (
      organisation_id, invited_email, role, invited_by, expires_at
    )
    values (
      p_organisation_id, v_email, p_role, v_actor_id, now() + interval '7 days'
    )
    returning id into v_invitation_id;
  end if;

  insert into public.audit_events (
    organisation_id, actor_id, event_type, entity_type, entity_id, metadata
  )
  values (
    p_organisation_id, v_actor_id, 'organisation_member_invited',
    'organisation_invitation', v_invitation_id,
    jsonb_build_object('invited_email', v_email, 'role', p_role)
  );

  return v_invitation_id;
end;
$create_invitation$;

create or replace function public.get_organisation_invitation(p_invitation_id uuid)
returns table (
  organisation_name text,
  invited_email text,
  invited_role text,
  invitation_status text,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $get_invitation$
declare
  v_user_email text;
begin
  if auth.uid() is null then
    raise exception 'Sign in using the invited email address to view this invitation'
      using errcode = '28000';
  end if;

  select lower(u.email) into v_user_email
  from auth.users u
  where u.id = auth.uid()
    and coalesce(u.email_confirmed_at, u.confirmed_at) is not null;

  if v_user_email is null then
    raise exception 'Confirm the invited email address before viewing this invitation'
      using errcode = '42501';
  end if;

  return query
  select o.legal_name,
         i.invited_email,
         i.role,
         case when i.status = 'pending' and i.expires_at <= now() then 'expired' else i.status end,
         i.expires_at
  from public.organisation_invitations i
  join public.organisations o on o.id = i.organisation_id
  where i.id = p_invitation_id
    and lower(i.invited_email) = v_user_email;
end;
$get_invitation$;

create or replace function public.accept_organisation_invitation(p_invitation_id uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $accept_invitation$
declare
  v_user_id uuid := auth.uid();
  v_user_email text;
  v_organisation_id uuid;
  v_invited_email text;
  v_role text;
  v_status text;
  v_expires_at timestamptz;
begin
  if v_user_id is null then
    raise exception 'Sign in using the invited email address before accepting the invitation'
      using errcode = '28000';
  end if;

  select lower(u.email) into v_user_email
  from auth.users u
  where u.id = v_user_id
    and coalesce(u.email_confirmed_at, u.confirmed_at) is not null;

  if v_user_email is null then
    raise exception 'Confirm the invited email address before accepting this invitation'
      using errcode = '42501';
  end if;

  select i.organisation_id, lower(i.invited_email), i.role, i.status, i.expires_at
    into v_organisation_id, v_invited_email, v_role, v_status, v_expires_at
  from public.organisation_invitations i
  where i.id = p_invitation_id
  for update;

  if not found then
    raise exception 'Invitation was not found or the link is invalid'
      using errcode = 'P0002';
  end if;

  if v_user_email is null or v_user_email <> v_invited_email then
    raise exception 'Sign in using the exact email address to which this invitation was issued'
      using errcode = '42501';
  end if;

  if v_status <> 'pending' then
    raise exception 'This invitation is no longer pending (current status: %)', v_status
      using errcode = '55000';
  end if;

  if v_expires_at <= now() then
    raise exception 'This invitation has expired. Ask your organisation administrator to create a new invitation'
      using errcode = '55000';
  end if;

  if exists (
    select 1 from public.organisation_members m
    where m.organisation_id = v_organisation_id and m.user_id = v_user_id
  ) then
    raise exception 'You are already a member of this organisation'
      using errcode = '23505';
  end if;

  insert into public.organisation_members (
    organisation_id, user_id, role, invited_by
  )
  select v_organisation_id, v_user_id, v_role, i.invited_by
  from public.organisation_invitations i
  where i.id = p_invitation_id;

  update public.organisation_invitations
  set status = 'accepted',
      accepted_by = v_user_id,
      accepted_at = now()
  where id = p_invitation_id;

  insert into public.audit_events (
    organisation_id, actor_id, event_type, entity_type, entity_id, metadata
  )
  values (
    v_organisation_id, v_user_id, 'organisation_invitation_accepted',
    'organisation_member', v_user_id,
    jsonb_build_object('role', v_role, 'invitation_id', p_invitation_id)
  );

  return v_organisation_id;
end;
$accept_invitation$;

create or replace function public.update_organisation_member_role(
  p_organisation_id uuid,
  p_user_id uuid,
  p_role text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $update_member_role$
declare
  v_actor_role text;
  v_target_role text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select role into v_actor_role
  from public.organisation_members
  where organisation_id = p_organisation_id and user_id = auth.uid();

  select role into v_target_role
  from public.organisation_members
  where organisation_id = p_organisation_id and user_id = p_user_id
  for update;

  if v_target_role is null then
    raise exception 'Organisation member was not found' using errcode = 'P0002';
  end if;

  if coalesce(v_actor_role,'') not in ('organisation_admin','platform_admin') then
    raise exception 'Only an organisation administrator can change team roles'
      using errcode = '42501';
  end if;

  if p_user_id = auth.uid() then
    raise exception 'You cannot change your own organisation role'
      using errcode = '42501';
  end if;

  if coalesce(p_role,'') not in ('organisation_admin','cco','mlro','compliance_analyst','aml_auditor','aml_consultant','read_only_reviewer') then
    raise exception 'The selected role is not available' using errcode = '22023';
  end if;

  if coalesce(v_target_role,'') = '' then
    raise exception 'Organisation member was not found' using errcode = 'P0002';
  end if;

  if coalesce(v_actor_role,'') not in ('organisation_admin','platform_admin') then
    raise exception 'Only an organisation administrator can change team roles' using errcode = '42501';
  end if;

  if coalesce(p_role,'') not in ('organisation_admin','cco','mlro','compliance_analyst','aml_auditor','aml_consultant','read_only_reviewer') then
    raise exception 'The selected role is not available' using errcode = '22023';
  end if;

  if (p_role = 'organisation_admin' or v_target_role = 'organisation_admin')
     and v_actor_role <> 'platform_admin' then
    raise exception 'Only a platform administrator can promote or demote an organisation administrator'
      using errcode = '42501';
  end if;

  if v_target_role = 'organisation_admin' and p_role <> 'organisation_admin'
     and (select count(*) from public.organisation_members
          where organisation_id = p_organisation_id and role = 'organisation_admin') <= 1 then
    raise exception 'The organisation must retain at least one organisation administrator'
      using errcode = '55000';
  end if;

  update public.organisation_members
  set role = p_role
  where organisation_id = p_organisation_id and user_id = p_user_id;

  insert into public.audit_events (
    organisation_id, actor_id, event_type, entity_type, entity_id, metadata
  )
  values (
    p_organisation_id, auth.uid(), 'organisation_member_role_updated',
    'organisation_member', p_user_id,
    jsonb_build_object('old_role', v_target_role, 'new_role', p_role)
  );
end;
$update_member_role$;

create or replace function public.remove_organisation_member(
  p_organisation_id uuid,
  p_user_id uuid
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $remove_member$
declare
  v_actor_role text;
  v_target_role text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select role into v_actor_role
  from public.organisation_members
  where organisation_id = p_organisation_id and user_id = auth.uid();

  select role into v_target_role
  from public.organisation_members
  where organisation_id = p_organisation_id and user_id = p_user_id
  for update;

  if v_target_role is null then
    raise exception 'Organisation member was not found' using errcode = 'P0002';
  end if;

  if coalesce(v_actor_role,'') not in ('organisation_admin','platform_admin') then
    raise exception 'Only an organisation administrator can remove team members'
      using errcode = '42501';
  end if;

  if p_user_id = auth.uid() then
    raise exception 'You cannot remove your own account from the organisation'
      using errcode = '42501';
  end if;

  if v_target_role in ('organisation_admin','platform_admin') and v_actor_role <> 'platform_admin' then
    raise exception 'Only a platform administrator can remove another organisation administrator'
      using errcode = '42501';
  end if;

  if v_target_role = 'organisation_admin'
     and (select count(*) from public.organisation_members
          where organisation_id = p_organisation_id and role = 'organisation_admin') <= 1 then
    raise exception 'The last organisation administrator cannot be removed'
      using errcode = '55000';
  end if;

  insert into public.audit_events (
    organisation_id, actor_id, event_type, entity_type, entity_id, metadata
  )
  values (
    p_organisation_id, auth.uid(), 'organisation_member_removed',
    'organisation_member', p_user_id,
    jsonb_build_object('previous_role', v_target_role)
  );

  delete from public.organisation_members
  where organisation_id = p_organisation_id and user_id = p_user_id;
end;
$remove_member$;

create or replace function public.revoke_organisation_invitation(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $revoke_invitation$
declare
  v_organisation_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select organisation_id into v_organisation_id
  from public.organisation_invitations
  where id = p_invitation_id
    and status = 'pending'
  for update;

  if v_organisation_id is null then
    raise exception 'Pending invitation was not found' using errcode = 'P0002';
  end if;

  if not exists (
    select 1 from public.organisation_members m
    where m.organisation_id = v_organisation_id
      and m.user_id = auth.uid()
      and m.role in ('organisation_admin','platform_admin')
  ) then
    raise exception 'Only an organisation administrator can revoke invitations'
      using errcode = '42501';
  end if;

  update public.organisation_invitations
  set status = 'revoked', revoked_at = now()
  where id = p_invitation_id;

  insert into public.audit_events (
    organisation_id, actor_id, event_type, entity_type, entity_id, metadata
  )
  values (
    v_organisation_id, auth.uid(), 'organisation_invitation_revoked',
    'organisation_invitation', p_invitation_id, '{}'::jsonb
  );
end;
$revoke_invitation$;

revoke all on function public.list_organisation_members(uuid) from public, anon;
revoke all on function public.list_organisation_invitations(uuid) from public, anon;
revoke all on function public.create_organisation_invitation(uuid,text,text) from public, anon;
revoke all on function public.get_organisation_invitation(uuid) from public, anon;
revoke all on function public.accept_organisation_invitation(uuid) from public, anon;
revoke all on function public.update_organisation_member_role(uuid,uuid,text) from public, anon;
revoke all on function public.remove_organisation_member(uuid,uuid) from public, anon;
revoke all on function public.revoke_organisation_invitation(uuid) from public, anon;

grant execute on function public.list_organisation_members(uuid) to authenticated;
grant execute on function public.list_organisation_invitations(uuid) to authenticated;
grant execute on function public.create_organisation_invitation(uuid,text,text) to authenticated;
grant execute on function public.get_organisation_invitation(uuid) to authenticated;
grant execute on function public.accept_organisation_invitation(uuid) to authenticated;
grant execute on function public.update_organisation_member_role(uuid,uuid,text) to authenticated;
grant execute on function public.remove_organisation_member(uuid,uuid) to authenticated;
grant execute on function public.revoke_organisation_invitation(uuid) to authenticated;
