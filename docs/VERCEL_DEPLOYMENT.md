# Deploy AML-Regtech to Vercel

The repository includes `vercel.json` for the Vite single-page app and `.nvmrc` / `package.json` to use Node.js 22.

## 1. Import the GitHub repository

1. Open https://vercel.com/new and sign in with the GitHub account that owns `harivenu62/AML-Regtech`.
2. Choose **Add New → Project** (or **Import Project**).
3. Under Import Git Repository, select `harivenu62/AML-Regtech`. If it is not listed, use the GitHub App configuration to grant Vercel access to this repository only.
4. Select **Import**.

## 2. Check the project build settings

The repository's `vercel.json` already specifies:

- Framework: Vite
- Install command: `npm install`
- Build command: `npm run build`
- Output directory: `dist`
- SPA route fallback to `index.html`

Set Node.js to **22.x** in the Vercel project settings if it is not selected automatically.

## 3. Add Supabase environment variables

Before deploying, add these under Environment Variables and select **Production**, **Preview**, and **Development** where available:

```env
VITE_SUPABASE_URL=https://qkbsgsxhrvlyppccxncd.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
```

Use the Supabase **Publishable key** (or legacy public anon key) in the second variable. The application currently reads the variable name `VITE_SUPABASE_ANON_KEY`, so keep that exact name.

Never add the Supabase service-role key, secret API key, or database password to a `VITE_` variable or browser environment. Do not commit `.env.local` to GitHub.

## 4. Deploy

Select **Deploy**. Vercel builds the `main` branch and provides a `*.vercel.app` URL. Keep the deployment private to your project workflow until authentication and access controls have been tested.

## 5. Configure Supabase Auth redirect URLs

After Vercel provides the exact app URL:

1. In Supabase, open **Authentication → URL Configuration**.
2. Set **Site URL** to the production Vercel URL (include `https://`).
3. Add the exact production URL and `http://localhost:5173/**` to the allowed Redirect URLs.
4. If you use Vercel Preview deployments, add a suitably restricted Vercel preview wildcard for your Vercel account/team slug. Prefer the exact production URL as the Site URL.

Supabase uses the Site URL as the default destination for email confirmations and password resets. Allowed redirect URLs must include destinations used by the app.

## 6. Smoke-test the deployment

Use a test account and non-sensitive test organisation only:

1. Open the Vercel URL.
2. Create a test account and complete email confirmation.
3. Sign in.
4. Save a test organisation profile.
5. Check the profile appears in Supabase.
6. Open **Regulatory Intelligence**, **EU AMLR Obligations**, and **Applicability Review**.
7. Confirm the four seed instruments and five starter obligations appear.
8. Test a second user and verify that they cannot see the first user's organisation.

## Hobby plan note

This repository is owned by a personal GitHub account and is private. Vercel's Hobby plan restricts collaboration on private repositories; for automatic deployments, the commit author must be the owner of the Hobby team and the GitHub account must be connected to Vercel. If a deployment is blocked, check the GitHub/Vercel account connection and commit author before changing repository visibility or upgrading plans.

## Readiness limitation

A successful frontend deployment does not make this application production-ready. The regulatory library is a starter set and not a complete jurisdiction-by-jurisdiction legal register. Complete security, tenant-isolation, authentication, legal-content and operational testing before using real customer or AML case data.
