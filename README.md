# AML Europe RegTech

A compliance management platform focused on EU AMLR 2027 readiness and ongoing AML/CFT compliance.

## Repository

This repository (`harivenu62/AML-Regtech`) is the sole development repository. The application is independent of the previous AML Europe informational website.

## Current implementation

- React + TypeScript + Vite frontend
- Responsive enterprise compliance dashboard
- Four-step organisation onboarding wizard
- Entity, country, legal type, sector, regulator, licence, activity, products, customers, channels and operating-country fields
- Profile review and basic required-field validation
- Supabase email authentication, persistent organisation profiles and organisation-scoped team management (requires project configuration)
- Profile persistence is implemented through Supabase PostgREST with the signed-in user's session and RLS
- EU regulatory instrument register and source-linked AMLR obligations starter library
- Organisation-scoped applicability reviews with transactional submission, rationale capture, submission lock, independent approval queue and audit events
- AML gap assessment workspace created only from an independently approved applicability review, covering control design, implementation, operating effectiveness, evidence, observations and remediation
- EU-27 reference list, explicitly marked pending regulatory validation
- Initial PostgreSQL schema and organisation-level row-level security (RLS) migrations for Supabase
- Team Management with seven-day invitation links, verified-email acceptance, role assignment, invitation revocation, member removal and organisation switching
- Supabase setup guide at `docs/SUPABASE_SETUP.md`
- GitHub Actions frontend build workflow

## Run locally

```bash
npm install
npm run dev
```

Production build:

```bash
npm run build
```

## Vercel deployment

The project is configured for Vercel with `vercel.json`. The connected `main` branch is intended to produce the Production deployment; pushes to other branches produce Preview deployments according to the Vercel Git integration.

In the Vercel project settings, configure these variables for Production and Preview:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY` (use the Supabase publishable key or legacy public anon key)

After changing environment variables, trigger a new deployment. Do not add a Supabase service-role key or database password to frontend environment variables.

See [Vercel deployment instructions](docs/VERCEL_DEPLOYMENT.md).

## Database foundation

Apply the migrations in order: `001_initial_schema.sql`, `002_add_business_sector.sql`, `003_harden_profile_permissions.sql`, `004_regulatory_library_applicability.sql`, `005_align_organisation_editor_permissions.sql`, `006_atomic_organisation_onboarding.sql`, , `007_gap_assessment_and_fast_submission.sql`, and `008_team_management_invitations.sql`.

Apply it only to a configured Supabase project with Auth enabled. The migration creates organisations, memberships, organisation profiles and audit events, with RLS policies. Review and test the migration in a non-production environment before use.

**Do not put a Supabase service-role key in frontend code.** The onboarding wizard uses the authenticated onboarding RPC from Migration 006. The Applicability Review submission and Gap Assessment creation use the database functions from Migration 007. Complete live role-based and tenant-isolation tests in the owner's Supabase project. Do not enter customer personal data or confidential AML evidence until the production security review is complete.

Gap Assessment is available only after the organisation's applicability review has been approved by a different authorised organisation administrator, CCO or platform administrator. The independent reviewer uses the **Approval Queue** navigation item, opens the submitted review to inspect its decisions and rationales, and approves from the detailed review screen. The original submitter cannot approve their own review.

### Organisation team management (Migration 008)

- The first user who creates an organisation becomes its organisation administrator through the atomic onboarding function.
- The **Team Management** page allows an organisation administrator to list members, invite employees, assign roles, review invitation states, revoke pending invitations and remove a user's organisation access.
- Invitations are currently created as seven-day, copy-and-share links. The platform does not yet send invitation emails automatically; an administrator copies the link and sends it through an approved business channel.
- An invitee signs in or registers using the exact invited email address, confirms that email, opens the link and explicitly accepts the invitation. The database checks the verified email and invitation status before adding the membership.
- Membership role changes, invitations, removals and revocations are recorded in `audit_events`. The browser uses only the Supabase public/anon key; no service-role key is exposed.
- Apply Migration 008 only after migrations 001–007, and test in a non-production Supabase project first. SMTP is still needed for Supabase account-confirmation emails, but not for the manual invitation-link workflow.

## Next implementation phases

1. Complete Supabase Auth configuration and integration testing; implement server-side organisation workflows where required.
2. Expand and independently validate the EU regulatory obligations register, country-specific rules and applicability logic.
3. Build gap assessment, transparent scoring, evidence and remediation.
4. Build risk assessment, regulatory change, audit and policy modules.
5. Add source-grounded AI assistance, exports, security testing and production deployment.

## Regulatory integrity

Do not invent legal obligations, article references or monitoring activity. Regulatory content must include authoritative sources and validation status. Unverified items must be labelled **Pending Regulatory Validation**. Compliance scores are management tools, not legal certification.

Regulation (EU) 2024/1624 is generally applicable from 10 July 2027, subject to applicable exceptions and transitional provisions. Verify requirements against official sources including EUR-Lex and AMLA before production use.
