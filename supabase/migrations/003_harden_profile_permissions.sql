-- Make the intended authenticated operations explicit; RLS below filters rows.
grant usage on schema public to authenticated;
grant select, insert, update on public.organisations to authenticated;
grant select on public.organisation_members to authenticated;
grant select, insert, update on public.organisation_profiles to authenticated;
grant select, insert on public.audit_events to authenticated;

-- AML Europe RegTech: refine organisation profile write permissions.
-- Members (including AML auditors and read-only reviewers) may read the profile.
-- Only organisation administrators and designated compliance editors may create or change it.
create or replace function public.is_organisation_profile_editor(org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $profile_editor$
  select exists (
    select 1
    from public.organisation_members m
    where m.organisation_id = org_id
      and m.user_id = auth.uid()
      and m.role in (
        'platform_admin',
        'organisation_admin',
        'cco',
        'mlro',
        'compliance_analyst',
        'aml_consultant'
      )
  );
$profile_editor$;

revoke all on function public.is_organisation_member(uuid) from public;
revoke all on function public.is_organisation_admin(uuid) from public;
revoke all on function public.is_organisation_profile_editor(uuid) from public;
grant execute on function public.is_organisation_member(uuid) to authenticated;
grant execute on function public.is_organisation_admin(uuid) to authenticated;
grant execute on function public.is_organisation_profile_editor(uuid) to authenticated;

drop policy if exists "members access organisation profile" on public.organisation_profiles;
drop policy if exists "members read organisation profile" on public.organisation_profiles;
drop policy if exists "compliance editors insert organisation profile" on public.organisation_profiles;
drop policy if exists "compliance editors update organisation profile" on public.organisation_profiles;

create policy "members read organisation profile"
on public.organisation_profiles
for select
to authenticated
using (public.is_organisation_member(organisation_id));

create policy "compliance editors insert organisation profile"
on public.organisation_profiles
for insert
to authenticated
with check (public.is_organisation_profile_editor(organisation_id));

create policy "compliance editors update organisation profile"
on public.organisation_profiles
for update
to authenticated
using (public.is_organisation_profile_editor(organisation_id))
with check (public.is_organisation_profile_editor(organisation_id));

-- Intentionally no DELETE policy: organisation profile removal must be handled
-- through a separately authorised administrative retention workflow.
