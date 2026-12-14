# Aerion Order Desk

Internal purchase and onboarding dashboard for Aerion Motors.

## Run locally

Use Node.js 24 and the pnpm version declared in `package.json`. Run `pnpm install`, copy `.env.example` to `.env.local`, then run `pnpm dev`.

## Configure Google sign-in

1. Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `ALLOWED_EMAIL_DOMAIN` in the app environment.
2. Apply [the initial SQL migration](db/migrations/0000_auth_profiles.sql) as a database administrator. Insert the same domain into `private.auth_config (allowed_email_domain)` using the Supabase SQL Editor.
3. In Supabase Authentication, enable Google with your OAuth credentials and configure the Before User Created hook to use `public.allow_internal_google_signup`. Keep other sign-in providers disabled.
4. In Google OAuth, authorize your Supabase project's callback URL. In Supabase URL Configuration, allow each app callback URL, including `http://localhost:3000/auth/callback` for development and the exact production URL on Vercel.
5. After the user signs in, find their UUID in Authentication → Users. As an administrator insert their UUID, role, and display name into `public.profiles`. For sales accounts, use the same display name as the sales PIC in the sheet. Staff users cannot edit or assign roles.

On Vercel, import the repository as a Next.js project and add the Supabase and email-domain settings to the relevant environments.

## Checks

Run `pnpm lint && pnpm typecheck && pnpm test && pnpm build`. For route smoke tests, run `pnpm exec playwright install chromium` once, then `pnpm test:e2e`. The smoke tests use a local mock auth server and invented accounts.
