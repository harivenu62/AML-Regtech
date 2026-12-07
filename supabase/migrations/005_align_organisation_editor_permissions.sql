-- AML Europe RegTech: align organisation-record updates with profile editor roles.
-- Apply after migrations 001-004.
-- Organisation identity and profile data are edited together by the onboarding form.
-- Keep updates restricted to the same trusted roles used by is_organisation_profile_editor().

drop policy if exists "organisation admins update organisation" on public.organisations;
drop policy if exists "organisation editors update organisation" on public.organisations;

create policy "organisation editors update organisation"
on public.organisations
for update
to authenticated
using (public.is_organisation_profile_editor(id))
with check (public.is_organisation_profile_editor(id));

grant select, insert, update on public.organisations to authenticated;

-- Keep ordinary membership-based read access separate from editor write access.
