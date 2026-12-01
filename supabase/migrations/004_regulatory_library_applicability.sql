-- AML Europe RegTech: regulatory library + applicability review foundation.
-- Requires migrations 001, 002 and 003 to have been applied in order.

create table if not exists public.regulatory_instruments (
  code text primary key,
  short_name text not null,
  official_title text not null,
  instrument_type text not null check (instrument_type in ('regulation','directive','decision','guidance','rts','its','other')),
  legal_status text not null check (legal_status in ('adopted_legislation','draft_legislation','draft_rts','draft_its','guidance','consultation','other')),
  publication_date date,
  entry_into_force_date date,
  general_application_date date,
  transposition_deadline date,
  source_url text not null,
  source_authority text not null,
  validation_status text not null default 'source_verified' check (validation_status in ('source_verified','pending_validation','superseded','withdrawn')),
  validation_note text,
  last_reviewed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.regulatory_obligation_domains (
  code text primary key,
  title text not null,
  description text,
  display_order integer not null default 0,
  validation_status text not null default 'pending_article_mapping'
    check (validation_status in ('pending_article_mapping','partially_mapped','validated')),
  created_at timestamptz not null default now()
);

create table if not exists public.regulatory_obligations (
  id uuid primary key default gen_random_uuid(),
  obligation_code text not null unique,
  instrument_code text not null references public.regulatory_instruments(code) on update cascade,
  domain_code text not null references public.regulatory_obligation_domains(code),
  article_reference text not null,
  title text not null,
  requirement_summary text not null,
  entity_scope_note text,
  country_scope text not null default 'EU-wide framework; national rules may supplement or implement related matters',
  requirement_type text not null default 'legal_obligation'
    check (requirement_type in ('legal_obligation','technical_standard','guidance','best_practice')),
  legal_status text not null default 'adopted_legislation'
    check (legal_status in ('adopted_legislation','draft_legislation','draft_rts','draft_its','guidance','consultation','best_practice')),
  application_date date,
  source_url text not null,
  validation_status text not null default 'source_verified'
    check (validation_status in ('source_verified','pending_regulatory_validation','superseded','withdrawn')),
  applicability_note text,
  last_reviewed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists regulatory_obligations_domain_idx on public.regulatory_obligations(domain_code);
create index if not exists regulatory_obligations_instrument_idx on public.regulatory_obligations(instrument_code);

create table if not exists public.organisation_applicability_reviews (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  review_status text not null default 'in_progress'
    check (review_status in ('in_progress','pending_approval','approved','closed')),
  profile_snapshot jsonb not null default '{}',
  reviewer_id uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id)
);

create table if not exists public.applicability_decisions (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null,
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  constraint applicability_decision_review_org_fk
    foreign key (review_id, organisation_id)
    references public.organisation_applicability_reviews(id, organisation_id)
    on delete cascade,
  obligation_id uuid not null references public.regulatory_obligations(id) on delete restrict,
  applicability_status text not null default 'pending_validation'
    check (applicability_status in ('applicable','potentially_applicable','not_applicable','pending_validation')),
  rationale text,
  decision_basis text not null default 'human_review_required'
    check (decision_basis in ('validated_rule','manual_assessment','human_review_required')),
  reviewer_id uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(review_id, obligation_id)
);

create index if not exists applicability_reviews_org_idx on public.organisation_applicability_reviews(organisation_id,created_at desc);
create index if not exists applicability_decisions_org_idx on public.applicability_decisions(organisation_id,review_id);

alter table public.regulatory_instruments enable row level security;
alter table public.regulatory_obligation_domains enable row level security;
alter table public.regulatory_obligations enable row level security;
alter table public.organisation_applicability_reviews enable row level security;
alter table public.applicability_decisions enable row level security;

grant select on public.regulatory_instruments to authenticated;
grant select on public.regulatory_obligation_domains to authenticated;
grant select on public.regulatory_obligations to authenticated;
grant select, insert, update on public.organisation_applicability_reviews to authenticated;
grant select, insert, update on public.applicability_decisions to authenticated;

drop policy if exists "authenticated read regulatory instruments" on public.regulatory_instruments;
create policy "authenticated read regulatory instruments" on public.regulatory_instruments for select to authenticated using (true);
drop policy if exists "authenticated read obligation domains" on public.regulatory_obligation_domains;
create policy "authenticated read obligation domains" on public.regulatory_obligation_domains for select to authenticated using (true);
drop policy if exists "authenticated read regulatory obligations" on public.regulatory_obligations;
create policy "authenticated read regulatory obligations" on public.regulatory_obligations for select to authenticated using (true);

drop policy if exists "members read applicability reviews" on public.organisation_applicability_reviews;
create policy "members read applicability reviews" on public.organisation_applicability_reviews
for select to authenticated using (public.is_organisation_member(organisation_id));
drop policy if exists "editors create applicability reviews" on public.organisation_applicability_reviews;
create policy "editors create applicability reviews" on public.organisation_applicability_reviews
for insert to authenticated with check (public.is_organisation_profile_editor(organisation_id) and (reviewer_id is null or reviewer_id=auth.uid()));
drop policy if exists "editors update applicability reviews" on public.organisation_applicability_reviews;
create policy "editors update applicability reviews" on public.organisation_applicability_reviews
for update to authenticated
using (
  public.is_organisation_profile_editor(organisation_id)
  and review_status = 'in_progress'
)
with check (
  public.is_organisation_profile_editor(organisation_id)
  and (reviewer_id is null or reviewer_id = auth.uid())
  and approved_by is null
  and approved_at is null
  and review_status in ('in_progress','pending_approval')
);

drop policy if exists "members read applicability decisions" on public.applicability_decisions;
create policy "members read applicability decisions" on public.applicability_decisions
for select to authenticated using (public.is_organisation_member(organisation_id));
drop policy if exists "editors create applicability decisions" on public.applicability_decisions;
create policy "editors create applicability decisions" on public.applicability_decisions
for insert to authenticated with check (
  public.is_organisation_profile_editor(organisation_id)
  and (reviewer_id is null or reviewer_id=auth.uid())
  and approved_by is null
  and approved_at is null
  and exists (
    select 1 from public.organisation_applicability_reviews r
    where r.id = review_id
      and r.organisation_id = applicability_decisions.organisation_id
      and r.review_status = 'in_progress'
  )
);
drop policy if exists "editors update applicability decisions" on public.applicability_decisions;
create policy "editors update applicability decisions" on public.applicability_decisions
for update to authenticated
using (
  public.is_organisation_profile_editor(organisation_id)
  and exists (
    select 1 from public.organisation_applicability_reviews r
    where r.id = review_id
      and r.organisation_id = applicability_decisions.organisation_id
      and r.review_status = 'in_progress'
  )
)
with check (
  public.is_organisation_profile_editor(organisation_id)
  and (reviewer_id is null or reviewer_id=auth.uid())
  and approved_by is null
  and approved_at is null
  and exists (
    select 1 from public.organisation_applicability_reviews r
    where r.id = review_id
      and r.organisation_id = applicability_decisions.organisation_id
      and r.review_status = 'in_progress'
  )
);

-- Approval is a separate, elevated action. A reviewer cannot approve their own review.
create or replace function public.approve_applicability_review(p_review_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $approve_review$
declare
  v_organisation_id uuid;
  v_reviewer_id uuid;
  v_review_status text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select organisation_id, reviewer_id, review_status
    into v_organisation_id, v_reviewer_id, v_review_status
  from public.organisation_applicability_reviews
  where id = p_review_id
  for update;

  if not found then
    raise exception 'Applicability review not found';
  end if;

  if v_review_status <> 'pending_approval' then
    raise exception 'Only reviews pending approval can be approved';
  end if;

  if v_reviewer_id = auth.uid() then
    raise exception 'The reviewer cannot approve their own review';
  end if;

  if not exists (
    select 1
    from public.organisation_members m
    where m.organisation_id = v_organisation_id
      and m.user_id = auth.uid()
      and m.role in ('platform_admin','organisation_admin','cco')
  ) then
    raise exception 'You do not have permission to approve this review';
  end if;

  update public.organisation_applicability_reviews
  set review_status = 'approved',
      approved_by = auth.uid(),
      approved_at = now(),
      updated_at = now()
  where id = p_review_id;
end;
$approve_review$;

revoke all on function public.approve_applicability_review(uuid) from public;
grant execute on function public.approve_applicability_review(uuid) to authenticated;

-- Enforce completeness when an in-progress review is submitted.
create or replace function public.validate_applicability_review_submission()
returns trigger
language plpgsql
security definer
set search_path = public
as $validate_submission$
declare
  v_incomplete_count integer;
begin
  if old.review_status = 'in_progress' and new.review_status = 'pending_approval' then
    if new.reviewer_id is null or new.reviewed_at is null then
      raise exception 'A reviewer and review timestamp are required before submission';
    end if;

    select count(*) into v_incomplete_count
    from public.regulatory_obligations o
    left join public.applicability_decisions d
      on d.review_id = old.id
     and d.organisation_id = old.organisation_id
     and d.obligation_id = o.id
    where d.id is null
       or d.applicability_status = 'pending_validation'
       or nullif(trim(d.rationale), '') is null;

    if v_incomplete_count > 0 then
      raise exception 'Review cannot be submitted: % obligation decisions are missing, pending validation or missing rationale', v_incomplete_count;
    end if;
  end if;

  return new;
end;
$validate_submission$;

drop trigger if exists validate_applicability_review_submission
on public.organisation_applicability_reviews;
create trigger validate_applicability_review_submission
before update on public.organisation_applicability_reviews
for each row execute function public.validate_applicability_review_submission();

-- Append-only activity records for review and decision changes.
create or replace function public.log_applicability_audit_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $audit_event$
declare
  v_org_id uuid;
  v_entity_id uuid;
  v_event_type text;
  v_metadata jsonb;
begin
  v_org_id := new.organisation_id;
  v_entity_id := new.id;
  if tg_table_name = 'organisation_applicability_reviews' then
    v_event_type := case when tg_op = 'INSERT' then 'applicability_review_created' else 'applicability_review_updated' end;
    v_metadata := jsonb_build_object(
      'review_status', new.review_status,
      'reviewer_id', new.reviewer_id,
      'approved_by', new.approved_by,
      'approved_at', new.approved_at
    );
  else
    v_event_type := case when tg_op = 'INSERT' then 'applicability_decision_created' else 'applicability_decision_updated' end;
    v_metadata := jsonb_build_object(
      'review_id', new.review_id,
      'obligation_id', new.obligation_id,
      'applicability_status', new.applicability_status,
      'decision_basis', new.decision_basis
    );
  end if;

  insert into public.audit_events(organisation_id,actor_id,event_type,entity_type,entity_id,metadata)
  values(v_org_id,auth.uid(),v_event_type,tg_table_name,v_entity_id,v_metadata);
  return new;
end;
$audit_event$;

drop trigger if exists audit_applicability_review_changes on public.organisation_applicability_reviews;
create trigger audit_applicability_review_changes
after insert or update on public.organisation_applicability_reviews
for each row execute function public.log_applicability_audit_event();

drop trigger if exists audit_applicability_decision_changes on public.applicability_decisions;
create trigger audit_applicability_decision_changes
after insert or update on public.applicability_decisions
for each row execute function public.log_applicability_audit_event();

-- Instrument metadata is source-checked. Article-level summaries below are limited
-- to the provisions linked in source_url. Organisation-specific applicability remains a human decision.
insert into public.regulatory_instruments
(code,short_name,official_title,instrument_type,legal_status,publication_date,general_application_date,transposition_deadline,source_url,source_authority,validation_status,validation_note,last_reviewed_at)
values
('EU-2024-1624','AMLR','Regulation (EU) 2024/1624 on the prevention of the use of the financial system for the purposes of money laundering or terrorist financing','regulation','adopted_legislation','2024-06-19','2027-07-10',null,'https://eur-lex.europa.eu/eli/reg/2024/1624/oj/eng','EUR-Lex','source_verified','Article 90 provides a specific 10 July 2029 application exception for obliged entities referred to in Article 3(3)(n) and (o). Confirm entity classification and transitional provisions before assigning an application date.','2026-12-02'),
('EU-2024-1640','AMLD6','Directive (EU) 2024/1640 on the mechanisms to be put in place by Member States for the prevention of the use of the financial system for the purposes of money laundering or terrorist financing','directive','adopted_legislation','2024-06-19',null,'2027-07-10','https://eur-lex.europa.eu/eli/dir/2024/1640/oj/eng','EUR-Lex','source_verified','Article 78 contains phased transposition deadlines, including 10 July 2025 for Article 74, 10 July 2026 for Articles 11, 12, 13 and 15, and 10 July 2029 for Article 18. National implementation must be checked country by country.','2026-12-02'),
('EU-2024-1620','AMLAR','Regulation (EU) 2024/1620 establishing the Authority for Anti-Money Laundering and Countering the Financing of Terrorism','regulation','adopted_legislation','2024-06-19','2025-07-01',null,'https://eur-lex.europa.eu/eli/reg/2024/1620/oj/eng','EUR-Lex','source_verified','Article 108: general application from 1 July 2025, with specified provisions applying from 26 June 2024 and Article 103 from 31 December 2025. Check the relevant provision-specific date.','2026-12-02'),
('EU-2023-1113','TFR','Regulation (EU) 2023/1113 on information accompanying transfers of funds and certain crypto-assets','regulation','adopted_legislation','2023-06-09','2024-12-30',null,'https://eur-lex.europa.eu/eli/reg/2023/1113/oj/eng','EUR-Lex','source_verified','Article 40: generally applies from 30 December 2024. Review provisions amended by the subsequent AML package and activity-specific scope.','2026-12-02')
on conflict (code) do update set
 short_name=excluded.short_name,official_title=excluded.official_title,instrument_type=excluded.instrument_type,
 legal_status=excluded.legal_status,publication_date=excluded.publication_date,
 general_application_date=excluded.general_application_date,transposition_deadline=excluded.transposition_deadline,
 source_url=excluded.source_url,source_authority=excluded.source_authority,
 validation_status=excluded.validation_status,validation_note=excluded.validation_note,last_reviewed_at=excluded.last_reviewed_at,updated_at=now();

insert into public.regulatory_obligation_domains(code,title,description,display_order,validation_status) values
('governance','AML/CFT Governance','Governance responsibilities, internal policies, procedures and controls.',1,'partially_mapped'),
('bwra','Business-Wide Risk Assessment','Identification, assessment, documentation and review of entity-level ML/TF and targeted financial sanctions evasion risks.',2,'partially_mapped'),
('cra','Customer Risk Assessment','Assessment of ML/TF risks associated with a customer or business relationship.',3,'pending_article_mapping'),
('cdd','Customer Due Diligence','Customer identification, verification, beneficial ownership and purpose/nature measures.',4,'partially_mapped'),
('sdd','Simplified Due Diligence','Simplified due diligence where the legal conditions permit.',5,'pending_article_mapping'),
('edd','Enhanced Due Diligence','Enhanced measures in higher-risk circumstances.',6,'pending_article_mapping'),
('beneficial_ownership','Beneficial Ownership','Identification and verification of beneficial owners and ownership/control.',7,'pending_article_mapping'),
('peps','Politically Exposed Persons','PEP identification and related due diligence measures.',8,'pending_article_mapping'),
('sof_sow','Source of Funds and Source of Wealth','Source of funds and source of wealth requirements where applicable.',9,'pending_article_mapping'),
('sanctions_tfs','Sanctions and Targeted Financial Sanctions','Targeted financial sanctions implementation and evasion-risk controls.',10,'pending_article_mapping'),
('screening','Customer Screening','Screening and identification controls, subject to provision-specific mapping.',11,'pending_article_mapping'),
('transaction_monitoring','Transaction Monitoring','Ongoing monitoring and review of transactions and business relationships.',12,'pending_article_mapping'),
('str','Suspicious Transaction Reporting','Reporting of suspicions to the competent FIU.',13,'partially_mapped'),
('record_keeping','Record Keeping','Retention and availability of relevant records.',14,'pending_article_mapping'),
('internal_controls','Internal Controls','Internal control framework, compliance monitoring and independent review.',15,'pending_article_mapping'),
('independent_testing','Independent Testing','Independent testing and assurance requirements, subject to entity-specific provisions.',16,'pending_article_mapping'),
('training','AML/CFT Training','Employee awareness and training requirements.',17,'pending_article_mapping'),
('group_wide','Group-Wide AML Arrangements','Group-wide risk assessment, policies and controls.',18,'pending_article_mapping'),
('outsourcing','Outsourcing and Third-Party Reliance','Outsourcing governance and reliance on CDD performed by other obliged entities.',19,'pending_article_mapping'),
('new_products','New Products and Emerging Technologies','Risk assessment before new products, practices, channels, technologies or customer segments.',20,'partially_mapped'),
('crypto_assets','Crypto-Asset AML Controls','AML requirements relevant to crypto-asset activities and providers.',21,'pending_article_mapping'),
('regulatory_reporting','Regulatory Reporting','Regulatory and supervisory reporting obligations.',22,'pending_article_mapping'),
('data_protection','Data Protection and Information Sharing','Data processing and intra-group information sharing requirements.',23,'pending_article_mapping'),
('compliance_officer','AML Compliance Officer Responsibilities','Compliance manager and compliance officer duties.',24,'pending_article_mapping'),
('remediation','Regulatory Remediation and Governance','Deficiency identification, remedial actions and compliance monitoring.',25,'pending_article_mapping')
on conflict (code) do update set title=excluded.title,description=excluded.description,display_order=excluded.display_order,validation_status=excluded.validation_status;

insert into public.regulatory_obligations
(obligation_code,instrument_code,domain_code,article_reference,title,requirement_summary,entity_scope_note,country_scope,requirement_type,legal_status,application_date,source_url,validation_status,applicability_note,last_reviewed_at)
values
('AMLR-ART9','EU-2024-1624','governance','Article 9','Scope of internal policies, procedures and controls','Obliged entities must have proportionate internal policies, procedures and controls to ensure compliance with the AMLR and Regulation (EU) 2023/1113, including measures to mitigate ML/TF risks and risks of non-implementation or evasion of targeted financial sanctions. Article 9(2) specifies matters the internal framework must include.','Confirm that the organisation is an obliged entity within AMLR Article 3 and identify any applicable sector-specific or proportionality provisions.','EU-wide framework; national rules may supplement or implement related matters.','legal_obligation','adopted_legislation','2027-07-10','https://eur-lex.europa.eu/eli/reg/2024/1624/oj/eng','source_verified','Article text verified against the official EUR-Lex text; entity-specific applicability requires assessment. General AMLR application is 10 July 2027, subject to the Article 90 exception for the entity types specified there.','2026-12-02'),
('AMLR-ART10','EU-2024-1624','bwra','Article 10','Business-wide risk assessment','Obliged entities must take proportionate measures to identify and assess ML/TF risks and risks of non-implementation or evasion of targeted financial sanctions, taking into account the risk variables and factors and relevant Union, national, sectoral and other information specified in Article 10. The assessment must be documented, kept up to date and regularly reviewed.','Check Article 10(3) and relevant sector provisions concerning possible supervisory decisions on whether an individual documented assessment is required.','EU-wide framework; national risk assessments and sector information are relevant inputs.','legal_obligation','adopted_legislation','2027-07-10','https://eur-lex.europa.eu/eli/reg/2024/1624/oj/eng','source_verified','Article text verified against official EUR-Lex text; proportionality and Article 10(3) require entity/supervisor-specific review. General AMLR application is 10 July 2027, subject to the Article 90 exception for the entity types specified there.','2026-12-02'),
('AMLR-ART19','EU-2024-1624','cdd','Article 19','Application of customer due diligence measures','Article 19 sets out the circumstances in which obliged entities must apply customer due diligence, including establishing a business relationship, specified occasional transactions, suspicion of ML/TF and doubts about previously obtained customer identification data.','Confirm the obliged-entity category and any lower national threshold or sector-specific provision referred to in Article 19.','EU-wide framework; Article 19 allows for relevant lower thresholds under its terms.','legal_obligation','adopted_legislation','2027-07-10','https://eur-lex.europa.eu/eli/reg/2024/1624/oj/eng','source_verified','Article text verified against official EUR-Lex text. Assess sector-specific triggers in Article 19(2)–(8), and monitor the draft RTS and Commission adoption process under Article 19(9)–(10). General AMLR application is 10 July 2027, subject to the Article 90 exception for the entity types specified there.','2026-12-02'),
('AMLR-ART20','EU-2024-1624','cdd','Article 20','Customer due diligence measures','For customer due diligence, Article 20 requires measures including identifying the customer and verifying identity, identifying beneficial owners and taking reasonable measures to verify them, understanding the purpose and intended nature of the relationship or occasional transaction, and verifying targeted financial sanctions exposure as specified in the Article.','Read Article 20 in full together with the relevant CDD provisions, risk-based measures and any applicable sector-specific rules.','EU-wide framework; national rules may supplement related matters.','legal_obligation','adopted_legislation','2027-07-10','https://eur-lex.europa.eu/eli/reg/2024/1624/oj/eng','source_verified','Article text verified against official EUR-Lex text; full paragraph-level mapping is required before control testing. General AMLR application is 10 July 2027, subject to the Article 90 exception for the entity types specified there.','2026-12-02'),
('AMLR-ART69','EU-2024-1624','str','Article 69','Reporting of suspicions','Obliged entities and, where applicable, their directors and employees must cooperate with the FIU, including promptly reporting suspicions where the conditions in Article 69 are met. The provision also covers attempted transactions and suspicions arising from inability to conduct customer due diligence.','Identify the competent national FIU, national reporting channel and applicable procedural requirements for the entity.','EU-wide framework with reporting made to the competent FIU and national procedural context.','legal_obligation','adopted_legislation','2027-07-10','https://eur-lex.europa.eu/eli/reg/2024/1624/oj/eng','source_verified','Article text verified against official EUR-Lex text; national FIU process and entity scope require assessment. General AMLR application is 10 July 2027, subject to the Article 90 exception for the entity types specified there.','2026-12-02')
on conflict (obligation_code) do update set
 instrument_code=excluded.instrument_code,domain_code=excluded.domain_code,article_reference=excluded.article_reference,
 title=excluded.title,requirement_summary=excluded.requirement_summary,entity_scope_note=excluded.entity_scope_note,
 country_scope=excluded.country_scope,requirement_type=excluded.requirement_type,legal_status=excluded.legal_status,
 application_date=excluded.application_date,source_url=excluded.source_url,validation_status=excluded.validation_status,
 applicability_note=excluded.applicability_note,last_reviewed_at=excluded.last_reviewed_at,updated_at=now();

-- The registry contains a limited, source-checked starter set only. Domain entries marked
-- pending_article_mapping are categories from the product specification, not confirmed obligations.
