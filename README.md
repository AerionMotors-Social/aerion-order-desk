# Aerion Order Desk

Internal purchase and onboarding dashboard for Aerion Motors.

## Run locally

Use Node.js 24 and the pnpm version declared in `package.json`. Run `pnpm install`, copy `.env.example` to `.env.local`, then run `pnpm dev`.

## Configure Google sign-in

1. Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `ALLOWED_EMAIL_DOMAIN` in the app environment.
2. Run `pnpm db:migrate` as a database administrator. Insert the same domain into `private.auth_config (allowed_email_domain)` using the Supabase SQL Editor.
3. In Supabase Authentication, enable Google with your OAuth credentials and configure the Before User Created hook to use `public.allow_internal_google_signup`. Keep other sign-in providers disabled.
4. In Google OAuth, authorize your Supabase project's callback URL. In Supabase URL Configuration, allow each app callback URL, including `http://localhost:3000/auth/callback` for development and the exact production URL on Vercel.
5. Verified company Google accounts can view dashboard data after signing in. For staff who need to make changes, find their UUID in Authentication → Users and add their role and display name to `public.profiles`. For sales accounts, use the same display name as the sales PIC in the sheet.

On Vercel, import the repository as a Next.js project and add the Supabase and email-domain settings to the relevant environments.

## Checks

Run `pnpm lint && pnpm typecheck && pnpm test && pnpm build`. For route smoke tests, run `pnpm exec playwright install chromium` once, then `pnpm test:e2e`. The smoke tests use a local mock auth server and invented accounts.

## Database migrations

Set `DATABASE_URL` to a PostgreSQL connection string for an administrator of your Supabase project. With the Supabase-managed Auth schema in place, run `pnpm db:migrate` to apply the SQL files in order. This command also applies the initial profiles migration on a fresh project. It does not configure the Google provider or enable the Auth hook in the dashboard.

Run `pnpm db:generate` after editing the Drizzle table definitions. RLS policies, stage triggers and page views live in the SQL migration because PostgreSQL owns those rules. The database tests apply the migration history twice against an isolated PostgreSQL instance, exercise authenticated roles, and use synthetic fixtures.

## Import the Google Sheets

1. Enable the Google Sheets API for a Google Cloud service account. Give the account **Viewer** access to the two source spreadsheets.
2. In the ignored `.env.local` file or Vercel's server-side environment settings, configure `DATABASE_URL`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `SHEET_PREORDER_ID`, and `SHEET_CMF_ID`. Use the spreadsheet IDs from their URLs. Use a direct or session-pooler PostgreSQL connection with permission to apply the migrations and write order data. Keep the service-account key and database credentials out of the repository.
3. Apply `pnpm db:migrate`, then run `pnpm import:sheets`. The CLI prints the run ID and counts. Google API access is read-only.
4. For a deployed app, set `CRON_SECRET` in Vercel. The configured schedule runs daily at 07:00 Asia/Jakarta. Vercel invokes the route with GET. A manual request may use POST with `Authorization: Bearer <CRON_SECRET>`. App admins can also use **Sync now** on Overview.

The importer matches orders by phone, then by order date and name. Duplicate serials remain separate and are flagged. Sheet deposits have no separate timestamp, so their imported date uses midnight in Asia/Jakarta on the order date. Rows waiting on a spec can contain only the template’s Silver–Matte Fins Panel Decoration placeholder. Those rows remain waiting. Existing confirmed handovers, approved specs, and manually created specs are preserved. Per-run counts are in `import_runs`. Row-level issues are in `import_errors`, whose raw payload is restricted to the backend.

### Local import without a service-account key

When the Google Cloud organization blocks JSON keys, use service-account impersonation for the local CLI. Keep the key-creation policy in place.

1. Enable the Google Sheets API and IAM Service Account Credentials API in the service account's project.
2. Grant your Google Cloud login the **Service Account Token Creator** role on the importer service account itself. Share the source sheets with the service account as **Viewer**.
3. Sign in locally with `gcloud auth login`. In the ignored `.env.local`, set `GOOGLE_SHEETS_AUTH_MODE=impersonation`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, and `DATABASE_URL`. Leave `GOOGLE_PRIVATE_KEY` empty.
4. Run `pnpm import:sheets`. The CLI exchanges the local Google Cloud login token for a 15-minute service-account token scoped to read-only Sheets access. This mode is for local imports. A hosted cron needs its own Google workload identity or other authorized runtime credentials.

### Scheduled sync with Google OAuth

1. In the Google Cloud project, enable the [Google Sheets API](https://console.cloud.google.com/apis/library/sheets.googleapis.com). In **Google Auth Platform → Audience**, use **Internal** when available for your Workspace organization. External **Testing** can be used for a first import after adding your Google account as a test user. Google expires those Sheets refresh tokens after seven days. Use a suitable production consent configuration for scheduled sync. See [Google's audience settings](https://support.google.com/cloud/answer/15549945).
2. Under **Clients**, create a **Desktop app** client named **Aerion Sheets Sync** and download the client JSON. Keep the file outside the checkout. Use a Workspace account that has access to both private spreadsheets.
3. Set the two sheet IDs in the ignored `.env.local`. In Terminal, from the project folder, run `pnpm import:sheets:authorize "/path/to/downloaded-client.json"`. Open the Google URL printed by Terminal and approve read-only access. The OAuth scope covers the spreadsheets the authorizing account can read. The importer requests only the two configured IDs. The script verifies access to both and saves the OAuth credentials in `.env.local`.
4. Set `DATABASE_URL` in `.env.local` and run `pnpm import:sheets` to verify the import. For the deployed app, set `GOOGLE_SHEETS_AUTH_MODE=oauth`, the three `GOOGLE_SHEETS_OAUTH_*` values, both sheet IDs, `DATABASE_URL` and `CRON_SECRET` as server-side Vercel environment variables. Redeploy to activate them, then verify an admin **Sync now** run and the next scheduled run.
