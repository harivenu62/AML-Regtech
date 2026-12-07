-- AML Europe RegTech: gap assessment workflow and atomic applicability submission.
-- Apply after migrations 001-006. The constraint check is safe to repeat; tables are created IF NOT EXISTS and functions are CREATE OR REPLACE.

-- Ensure composite organisation-safe references for gap assessment items.
do $do$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'applicability_decisions_id_org_unique'
      and conrelid = 'public.applicability_decisions'::regclass
  ) then
    alter table public.applicability_decisions
      add constraint applicability_decisions_id_org_unique unique (id, organisation_id);
  end if;
end;
$do$;



create table if not exists public.organisation_gap_assessments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  applicability_review_id uuid not null,
  title text not null default 'AML Regulatory Gap Assessment',
  assessment_status text not null default 'in_progress'
    check (assessment_status in ('in_progress','closed')),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint gap_assessment_review_org_fk
    foreign key (applicability_review_id, organisation_id)
    references public.organisation_applicability_reviews(id, organisation_id)
    on delete restrict,
  unique (id, organisation_id),
  unique (organisation_id, applicability_review_id)
);

create table if not exists public.organisation_gap_assessment_items (
  id uuid primary key default gen_random_uuid(),
  gap_assessment_id uuid not null,
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  applicability_decision_id uuid not null,
  obligation_id uuid not null references public.regulatory_obligations(id) on delete restrict,
  control_design_status text not null default 'not_assessed'
    check (control_design_status in ('not_assessed','effective','partially_effective','ineffective','not_applicable')),
  implementation_status text not null default 'not_assessed'
    check (implementation_status in ('not_assessed','effective','partially_effective','ineffective','not_applicable')),
  operating_effectiveness_status text not null default 'not_assessed'
    check (operating_effectiveness_status in ('not_assessed','effective','partially_effective','ineffective','not_applicable')),
  control_description text,
  evidence_summary text,
  observation text,
  recommendation text,
  action_owner text,
  target_date date,
  remediation_status text not null default 'not_started'
    check (remediation_status in ('not_started','in_progress','completed','risk_accepted')),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint gap_item_assessment_org_fk
    foreign key (gap_assessment_id, organisation_id)
    references public.organisation_gap_assessments(id, organisation_id)
    on delete cascade,
  constraint gap_item_decision_org_fk
    foreign key (applicability_decision_id, organisation_id)
    references public.applicability_decisions(id, organisation_id)
    on delete restrict,
  unique (gap_assessment_id, obligation_id)
);

create index if not exists gap_assessments_org_date_idx
  on public.organisation_gap_assessments(organisation_id, created_at desc);
create index if not exists gap_assessment_items_assessment_idx
  on public.organisation_gap_assessment_items(gap_assessment_id);

alter table public.organisation_gap_assessments enable row level security;
alter table public.organisation_gap_assessment_items enable row level security;

grant select, insert, update on public.organisation_gap_assessments to authenticated;
grant select, insert, update on public.organisation_gap_assessment_items to authenticated;

drop policy if exists "members read gap assessments" on public.organisation_gap_assessments;
create policy "members read gap assessments" on public.organisation_gap_assessments
for select to authenticated
using (public.is_organisation_member(organisation_id));

drop policy if exists "editors create gap assessments" on public.organisation_gap_assessments;
create policy "editors create gap assessments" on public.organisation_gap_assessments
for insert to authenticated
with check (public.is_organisation_profile_editor(organisation_id) and created_by = auth.uid());

drop policy if exists "editors update gap assessments" on public.organisation_gap_assessments;
create policy "editors update gap assessments" on public.organisation_gap_assessments
for update to authenticated
using (public.is_organisation_profile_editor(organisation_id))
with check (public.is_organisation_profile_editor(organisation_id));

drop policy if exists "members read gap assessment items" on public.organisation_gap_assessment_items;
create policy "members read gap assessment items" on public.organisation_gap_assessment_items
for select to authenticated
using (public.is_organisation_member(organisation_id));

drop policy if exists "editors create gap assessment items" on public.organisation_gap_assessment_items;
create policy "editors create gap assessment items" on public.organisation_gap_assessment_items
for insert to authenticated
with check (public.is_organisation_profile_editor(organisation_id) and (updated_by is null or updated_by = auth.uid()));

drop policy if exists "editors update gap assessment items" on public.organisation_gap_assessment_items;
create policy "editors update gap assessment items" on public.organisation_gap_assessment_items
for update to authenticated
using (public.is_organisation_profile_editor(organisation_id))
with check (public.is_organisation_profile_editor(organisation_id) and (updated_by is null or updated_by = auth.uid()));

-- Submit all applicability decisions and transition the review in one transaction.
create or replace function public.submit_applicability_review(
  p_review_id uuid,
  p_decisions jsonb
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $submit_review$
declare
  v_user_id uuid := auth.uid();
  v_organisation_id uuid;
  v_reviewer_id uuid;
  v_review_status text;
  v_item jsonb;
  v_obligation_id uuid;
  v_applicability_status text;
  v_rationale text;
  v_count integer := 0;
  v_distinct_count integer;
  v_expected_count integer;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if jsonb_typeof(p_decisions) is distinct from 'array' then
    raise exception 'Decisions must be submitted as a JSON array' using errcode = '22023';
  end if;

  select organisation_id, reviewer_id, review_status
    into v_organisation_id, v_reviewer_id, v_review_status
  from public.organisation_applicability_reviews
  where id = p_review_id
  for update;

  if not found then
    raise exception 'Applicability review not found' using errcode = 'P0002';
  end if;
  if v_review_status <> 'in_progress' then
    raise exception 'Only an in-progress review can be submitted' using errcode = '55000';
  end if;
  if v_reviewer_id is distinct from v_user_id then
    raise exception 'Only the assigned reviewer can submit this review' using errcode = '42501';
  end if;
  if not public.is_organisation_profile_editor(v_organisation_id) then
    raise exception 'You do not have permission to submit this review' using errcode = '42501';
  end if;

  select count(*) into v_expected_count from public.regulatory_obligations;

  for v_item in select value from jsonb_array_elements(p_decisions)
  loop
    begin
      v_obligation_id := (v_item->>'obligation_id')::uuid;
    exception when others then
      raise exception 'A decision contains an invalid obligation ID' using errcode = '22023';
    end;

    v_applicability_status := v_item->>'applicability_status';
    v_rationale := nullif(btrim(v_item->>'rationale'), '');

    if v_applicability_status not in ('applicable','potentially_applicable','not_applicable') then
      raise exception 'Every decision must be resolved before submission' using errcode = '22023';
    end if;
    if v_rationale is null then
      raise exception 'Every applicability decision requires a rationale' using errcode = '22023';
    end if;
    if not exists (select 1 from public.regulatory_obligations o where o.id = v_obligation_id) then
      raise exception 'A decision refers to an unknown regulatory obligation' using errcode = '22023';
    end if;

    insert into public.applicability_decisions (
      review_id, organisation_id, obligation_id, applicability_status,
      rationale, decision_basis, reviewer_id, reviewed_at, updated_at
    )
    values (
      p_review_id, v_organisation_id, v_obligation_id, v_applicability_status,
      v_rationale, 'manual_assessment', v_user_id, now(), now()
    )
    on conflict (review_id, obligation_id) do update set
      applicability_status = excluded.applicability_status,
      rationale = excluded.rationale,
      decision_basis = excluded.decision_basis,
      reviewer_id = excluded.reviewer_id,
      reviewed_at = excluded.reviewed_at,
      updated_at = excluded.updated_at;

    v_count := v_count + 1;
  end loop;

  select count(distinct (value->>'obligation_id'))
    into v_distinct_count
  from jsonb_array_elements(p_decisions);

  if v_count <> v_expected_count or v_distinct_count <> v_expected_count then
    raise exception 'Submit one decision for each of the % obligations in the current library', v_expected_count
      using errcode = '22023';
  end if;

  update public.organisation_applicability_reviews
  set review_status = 'pending_approval',
      reviewed_at = now(),
      updated_at = now()
  where id = p_review_id;

  return p_review_id;
end;
$submit_review$;

revoke all on function public.submit_applicability_review(uuid,jsonb) from public;
revoke all on function public.submit_applicability_review(uuid,jsonb) from anon;
grant execute on function public.submit_applicability_review(uuid,jsonb) to authenticated;

-- Build a gap assessment only from an independently approved applicability review.
create or replace function public.create_gap_assessment_from_approved_review(
  p_review_id uuid,
  p_title text default 'AML Regulatory Gap Assessment'
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $create_gap$
declare
  v_user_id uuid := auth.uid();
  v_organisation_id uuid;
  v_review_status text;
  v_gap_assessment_id uuid;
  v_item_count integer;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select organisation_id, review_status
    into v_organisation_id, v_review_status
  from public.organisation_applicability_reviews
  where id = p_review_id;

  if not found then
    raise exception 'Applicability review not found' using errcode = 'P0002';
  end if;
  if v_review_status <> 'approved' then
    raise exception 'The applicability review must be independently approved before gap assessment can start'
      using errcode = '55000';
  end if;
  if not public.is_organisation_profile_editor(v_organisation_id) then
    raise exception 'You do not have permission to create a gap assessment' using errcode = '42501';
  end if;

  select id into v_gap_assessment_id
  from public.organisation_gap_assessments
  where organisation_id = v_organisation_id
    and applicability_review_id = p_review_id;

  if found then
    return v_gap_assessment_id;
  end if;

  insert into public.organisation_gap_assessments (
    organisation_id, applicability_review_id, title, created_by
  )
  values (
    v_organisation_id, p_review_id,
    coalesce(nullif(btrim(p_title), ''), 'AML Regulatory Gap Assessment'),
    v_user_id
  )
  returning id into v_gap_assessment_id;

  insert into public.organisation_gap_assessment_items (
    gap_assessment_id, organisation_id, applicability_decision_id, obligation_id, updated_by
  )
  select
    v_gap_assessment_id, d.organisation_id, d.id, d.obligation_id, v_user_id
  from public.applicability_decisions d
  where d.review_id = p_review_id
    and d.applicability_status in ('applicable','potentially_applicable');

  get diagnostics v_item_count = row_count;
  if v_item_count = 0 then
    raise exception 'No applicable or potentially applicable obligations were found in the approved review';
  end if;

  -- The assessment INSERT trigger records the creation event.

  return v_gap_assessment_id;
end;
$create_gap$;

revoke all on function public.create_gap_assessment_from_approved_review(uuid,text) from public;
revoke all on function public.create_gap_assessment_from_approved_review(uuid,text) from anon;
grant execute on function public.create_gap_assessment_from_approved_review(uuid,text) to authenticated;

-- Track assessment item changes in the existing organisation audit log.
create or replace function public.log_gap_assessment_audit_event()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $gap_audit$
declare
  v_org_id uuid;
  v_id uuid;
  v_type text;
  v_meta jsonb;
begin
  v_org_id := new.organisation_id;
  v_id := new.id;
  if tg_table_name = 'organisation_gap_assessments' then
    v_type := case when tg_op = 'INSERT' then 'gap_assessment_created' else 'gap_assessment_updated' end;
    v_meta := jsonb_build_object('assessment_status', new.assessment_status, 'title', new.title);
  else
    v_type := case when tg_op = 'INSERT' then 'gap_assessment_item_created' else 'gap_assessment_item_updated' end;
    v_meta := jsonb_build_object(
      'gap_assessment_id', new.gap_assessment_id,
      'obligation_id', new.obligation_id,
      'control_design_status', new.control_design_status,
      'implementation_status', new.implementation_status,
      'operating_effectiveness_status', new.operating_effectiveness_status
    );
  end if;

  insert into public.audit_events(organisation_id,actor_id,event_type,entity_type,entity_id,metadata)
  values (v_org_id, auth.uid(), v_type, tg_table_name, v_id, v_meta);
  return new;
end;
$gap_audit$;

drop trigger if exists audit_gap_assessment_changes on public.organisation_gap_assessments;
create trigger audit_gap_assessment_changes
after insert or update on public.organisation_gap_assessments
for each row execute function public.log_gap_assessment_audit_event();

drop trigger if exists audit_gap_assessment_item_changes on public.organisation_gap_assessment_items;
create trigger audit_gap_assessment_item_changes
after insert or update on public.organisation_gap_assessment_items
for each row execute function public.log_gap_assessment_audit_event();
