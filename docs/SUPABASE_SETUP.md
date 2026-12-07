# Supabase setup (development)

This app now supports Supabase email/password authentication and persistent organisation profiles. The browser uses only the Supabase project URL and publishable/anon key; row-level security is the access boundary.

## 1. Create a Supabase project

Create a project at https://supabase.com/dashboard. Keep the database password private.

## 2. Apply migrations

In Supabase Dashboard → SQL Editor, run the migrations in order:

1. `supabase/migrations/001_initial_schema.sql`
2. `supabase/migrations/002_add_business_sector.sql`
3. `supabase/migrations/003_harden_profile_permissions.sql`
4. `supabase/migrations/004_regulatory_library_applicability.sql`
5. `supabase/migrations/005_align_organisation_editor_permissions.sql`
6. `supabase/migrations/006_atomic_organisation_onboarding.sql`
7. `supabase/migrations/007_gap_assessment_and_fast_submission.sql`
8. `supabase/migrations/008_team_management_invitations.sql`

Run and test these in a development project first. Do not apply to production without a review of the SQL, RLS policies and backup plan.

## 3. Configure authentication

In Authentication → Providers, enable Email. Configure email confirmation and SMTP according to your deployment.

**Production URL configuration is essential.** Open Authentication → URL Configuration and set:

- Site URL: `https://aml-regtech-six.vercel.app`
- Allowed Redirect URLs: `https://aml-regtech-six.vercel.app/**`
- Optional local development redirect: `http://localhost:5173/**`

Do not leave the Site URL as `http://localhost:3000`. The frontend sends the current site origin as `emailRedirectTo` on sign-up and resend; it must be included in the allowed redirect list. If you customised the Confirm Signup email template, use Supabase's `{{ .ConfirmationURL }}` variable for the confirmation link. If the template constructs a redirect manually, follow the Supabase guide for `{{ .RedirectTo }}` rather than hardcoding localhost.

For a confirmation link that already expired or points at localhost, request a **new** confirmation email from the deployed app after the new deployment is live. Use the newest email link once; old links may have expired or been invalidated.

## 4. Configure frontend environment

Copy `.env.example` to `.env.local` and set:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY
```

Restart the Vite development server after changing environment values.

For a hosted build, add the same variables to the hosting provider's environment settings. These are public client configuration values. **Never use a Supabase service-role key in Vite or any browser bundle.**

## 5. Organisation team management (Migration 008)

Apply Migration 008 only after migrations 001–007. It creates the organisation invitation table and authenticated database functions for member listing, invitation creation and validation, invitation acceptance, role changes, member removal and invitation revocation. Membership changes are audit logged. Direct authenticated writes to the membership table are revoked so role changes must use the audited functions.

The current invitation delivery method is **manual link sharing**:

1. Sign in as the organisation administrator and open **Team Management**.
2. Enter the employee's business email and select the role.
3. Create the invitation link. It is valid for seven days.
4. Copy the link and send it to the employee using an approved business communication channel.
5. The employee opens the link and signs in or creates an account using the exact invited email address.
6. The employee confirms that email, returns through the same link, checks the organisation and assigned role, and explicitly accepts.
7. The new employee is added to the organisation. The administrator can then see the member and invitation status in Team Management.

The invitation is bound to the invited email address; knowing the link alone is not enough. The email must be confirmed before the invitation can be viewed or accepted. A revoked, expired or already accepted link cannot be reused. A user who belongs to more than one organisation can switch between those workspaces from the organisation selector.

**Email delivery limitation:** The platform currently does not send a separate invitation email. The administrator shares the generated link manually. Supabase email confirmation still requires Email Auth and the confirmation email configuration described below.

Test the flow with two separate test accounts in a non-production project. Verify wrong-email rejection, unconfirmed-email rejection, expiry, revocation, role change, user removal, last-administrator protection, and that one organisation cannot see another organisation's members or invitations.

## 6. Test the first tenant workflow

1. Create a test user through the app.
2. Confirm the email if enabled.
3. Sign in.
4. Complete the organisation profile and save.
5. Confirm a row exists in `organisations`, `organisation_members`, `organisation_profiles` and `audit_events`.
6. Sign in as a different user and verify that they cannot read or modify the first organisation.

## Regulatory library module

Migration 004 adds the EU instrument register, regulatory obligation domains, five article-level AMLR starter entries, and organisation-scoped applicability review/decision tables. It also adds audit-event triggers and a separate approval function. An applicability reviewer can submit a completed review for approval; a different user with the organisation_admin, cco or platform_admin role must approve it. The database prevents a reviewer from approving their own review and prevents decision edits after submission. The Approval Queue is available to a different user with the organisation_admin, cco or platform_admin role. The submitting user cannot approve their own review. Gap Assessment is available only after the applicability review is independently approved; it creates assessment items for Applicable and Potentially Applicable obligations. The current starter set is limited and is not a complete EU AMLR obligations register. The instrument-level metadata and cited article summaries must be checked periodically. National implementation and entity-specific applicability require separate review.

## Current limitations

- Organisation profile persistence is wired to Supabase. Migration 005 aligns organisation-record update permission with the profile-editor roles used by Migration 003. Migration 006 adds authenticated atomic organisation onboarding. Migration 007 adds a transactional applicability submission function, a separate approved-review-only gap assessment workflow, organisation-scoped gap assessment tables, and audit-event triggers.
- The app supports multiple organisation memberships and a workspace switcher. Complete live role-based and tenant-isolation testing with separate accounts in the owner's Supabase project.
- Auth and database must be configured by the repository owner before live testing.
- This is a development integration, not a security certification. Review RLS policies, email settings, rate limits, backups and audit retention before production.
- Do not enter customer personal data or confidential AML case evidence until security review and production controls are complete.
