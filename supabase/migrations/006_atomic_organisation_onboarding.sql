-- AML Europe RegTech: atomic, authenticated organisation onboarding.
-- Apply after migrations 001-005.
--
-- The caller must be authenticated. The database derives the actor from auth.uid()
-- instead of trusting a browser-supplied created_by value. Organisation creation,
-- creator membership (via the existing AFTER INSERT trigger), profile creation and
-- audit logging happen in one transaction.

create or replace function public.create_organisation_with_profile(
  p_legal_name text,
  p_registered_country text,
  p_registered_address text,
  p_entity_type text,
  p_business_sector text,
  p_regulator text,
  p_licence_type text,
  p_group_structure text,
  p_branch_count integer,
  p_business_activities text,
  p_customer_types text,
  p_products_services text,
  p_delivery_channels text,
  p_countries_of_operation text[],
  p_transaction_types text,
  p_estimated_transaction_volume text,
  p_existing_aml_framework text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $create_organisation$
declare
  v_user_id uuid;
  v_organisation_id uuid;
begin
  v_user_id := auth.uid();

  if v_user_id is null then
    raise exception 'Authentication required to create an organisation'
      using errcode = '28000';
  end if;

  if nullif(btrim(p_legal_name), '') is null then
    raise exception 'Legal entity name is required' using errcode = '22023';
  end if;

  if p_registered_country is null or length(btrim(p_registered_country)) <> 2 then
    raise exception 'A two-letter registered country code is required'
      using errcode = '22023';
  end if;

  if nullif(btrim(p_entity_type), '') is null
     or nullif(btrim(p_business_sector), '') is null then
    raise exception 'Entity type and business sector are required'
      using errcode = '22023';
  end if;

  if coalesce(p_branch_count, 0) < 0 then
    raise exception 'Branch count cannot be negative' using errcode = '22023';
  end if;

  insert into public.organisations (
    legal_name,
    registered_country,
    registered_address,
    entity_type,
    business_sector,
    created_by
  )
  values (
    btrim(p_legal_name),
    upper(btrim(p_registered_country))::char(2),
    nullif(btrim(p_registered_address), ''),
    btrim(p_entity_type),
    btrim(p_business_sector),
    v_user_id
  )
  returning id into v_organisation_id;

  -- Migration 001's AFTER INSERT trigger adds v_user_id as organisation_admin.
  -- This profile insert is in the same database transaction as organisation creation.
  insert into public.organisation_profiles (
    organisation_id,
    regulator,
    licence_type,
    group_structure,
    branch_count,
    business_activities,
    customer_types,
    products_services,
    delivery_channels,
    countries_of_operation,
    transaction_types,
    estimated_transaction_volume,
    existing_aml_framework,
    updated_by,
    updated_at
  )
  values (
    v_organisation_id,
    nullif(btrim(p_regulator), ''),
    nullif(btrim(p_licence_type), ''),
    nullif(btrim(p_group_structure), ''),
    coalesce(p_branch_count, 0),
    nullif(btrim(p_business_activities), ''),
    nullif(btrim(p_customer_types), ''),
    nullif(btrim(p_products_services), ''),
    nullif(btrim(p_delivery_channels), ''),
    coalesce(p_countries_of_operation, '{}'::text[])::char(2)[],
    nullif(btrim(p_transaction_types), ''),
    nullif(btrim(p_estimated_transaction_volume), ''),
    nullif(btrim(p_existing_aml_framework), ''),
    v_user_id,
    now()
  );

  insert into public.audit_events (
    organisation_id,
    actor_id,
    event_type,
    entity_type,
    entity_id,
    metadata
  )
  values (
    v_organisation_id,
    v_user_id,
    'organisation_created',
    'organisation_profile',
    v_organisation_id,
    jsonb_build_object('profile_version', 1, 'creation_method', 'authenticated_rpc')
  );

  return v_organisation_id;
end;
$create_organisation$;

revoke all on function public.create_organisation_with_profile(
  text,text,text,text,text,text,text,text,integer,text,text,text,text,text[],text,text,text
) from public;

revoke all on function public.create_organisation_with_profile(
  text,text,text,text,text,text,text,text,integer,text,text,text,text,text[],text,text,text
) from anon;

grant execute on function public.create_organisation_with_profile(
  text,text,text,text,text,text,text,text,integer,text,text,text,text,text[],text,text,text
) to authenticated;
