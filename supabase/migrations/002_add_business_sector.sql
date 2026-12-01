-- Add sector classification used by the onboarding profile.
alter table public.organisations add column if not exists business_sector text not null default 'Other';
