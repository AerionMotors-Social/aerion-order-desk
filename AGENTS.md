## What we are building

**Aerion Order Desk**, an internal dashboard for Aerion Motors (EV scooter brand, Indonesia). Phase 1 covers two stages of the customer journey:

- **Purchase**: pre-order, deposit, receipt and welcome email, balance paid off.
- **Onboarding**: custom color spec for the 50 Founders Edition units, approval, factory order (Dimentro), welcome kit, handover, first ride.

It replaces two Google Sheets that the team edits by hand today. While we switch over, the sheets stay the input, and the app imports from them on a schedule.



Users are internal only: Sales, Product, Supply chain, CX/Logistics, Management. There is no public access.

## Stack

- **Next.js 15** (App Router, TypeScript, Server Components, Server Actions), deployed on **Vercel**.
- **Tailwind CSS** plus **shadcn/ui**, re-themed to the Aerion tokens below. Icons: `lucide-react`, stroke style, no emoji.
- **Supabase**: Postgres, Auth (Google sign-in restricted to `@aerionmotors.com`), Storage (payment proofs, spec renders) and Row Level Security.
- **Drizzle ORM** for schema and migrations (SQL migrations committed in `/db/migrations`).
- **Google Sheets API** (service account, read-only) for the import.
- **Vercel Cron** hits `/api/cron/sync-sheets`. If the Vercel plan does not allow a 15-minute schedule, run it daily and add a "Sync now" button for admins.
- **Resend** for receipt and welcome emails (task 7).
- **Zod** for validation, **Vitest** for unit tests, **Playwright** for one smoke test per page.

## Commands

- `pnpm dev`, `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm db:generate`, `pnpm db:migrate`, `pnpm import:sheets` (one-off import from the CLI).
- Every PR must pass `pnpm lint && pnpm typecheck && pnpm test && pnpm build`.

## Environment variables (never commit values)

`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `SHEET_PREORDER_ID`, `SHEET_CMF_ID`, `CRON_SECRET`, `RESEND_API_KEY`, `ALLOWED_EMAIL_DOMAIN`. Keep `.env.example` up to date.

## Rules

- **Customer data is private.** Never commit real customer rows, phone numbers, emails or addresses. Test fixtures use made-up people. Real data enters only through the importer at runtime.
- `order_id` (uuid) is the only key used to join anything. The sheet `Serial` is a display code because it is not unique today.
- Money is stored as whole rupiah in `bigint`. Display it as `Rp 3.500.000`, or `3,500,000` in tables.
- Phones are stored in E.164 format (`+62…`).
- Timestamps are stored in UTC and shown in Asia/Jakarta. Dates are displayed as `26 Jul 2026`.
- The importer is idempotent: running it twice changes nothing. It never deletes rows. It writes every row it cannot parse to `import_errors`.
- Approved specs are immutable. Any change creates a new `custom_specs` version.
- Small, reviewable PRs. One task = one PR, with a short description of what to check.

## Design system (match the mockup)

The brand feel is "intelligent restraint": calm, dark, warm and uncluttered. Copper is the only accent, used on at most about 15–20% of any screen. Never use neon colors, gradients, drop shadows or pure white for large areas.

| Token                   | Value                 | Use                                                                 |
| ----------------------- | --------------------- | ------------------------------------------------------------------- |
| `bg`                    | `#1C1A18`             | Page background (deep warm charcoal)                                |
| `surface`               | `#24211F`             | Cards, tables                                                       |
| `surface-2`             | `#2A2623`             | Active nav item, inner cards, selected pill                         |
| `column`                | `#211E1C`             | Board columns                                                       |
| `border`                | `#2E2B28`             | Card borders, row dividers                                          |
| `border-strong`         | `#36322E`             | Table header line, pill outline                                     |
| `border-dashed`         | `#4A4540`             | Empty states, "not tracked yet"                                     |
| `text`                  | `#D1D7D7`             | Primary text (Moonstone White)                                      |
| `text-2`                | `#A9ABA8`             | Secondary text                                                      |
| `text-3`                | `#9A9C99`             | Labels, captions                                                    |
| `accent`                | `#C9946A`             | Muted copper: primary button, active marker, attention cards, links |
| `accent-ink`            | `#1C1A18`             | Text on copper buttons                                              |
| `warn-bg` / `warn-text` | `#3A2E24` / `#E0B48C` | "Balance due", "Not in catalog" chips                               |
| `ok-bg` / `ok-text`     | `#2B3027` / `#B9C6A9` | "Paid" chips                                                        |
| `ok-bar`                | `#A9B59A`             | Done progress, done timeline dots                                   |
| `chart-navy`            | `#7E8A9E`             | Secondary chart series                                              |

- **Type:** IBM Plex Sans (400/500/600) through `next/font/google`. The brand heading font is Cabinet Grotesk (Fontshare). Wire it as `--font-heading`, self-hosted via `next/font/local`, if the files are provided in `/public/fonts`; otherwise fall back to Plex 500.
- **Type scale:** H1 32px/500, tracking +0.02em. H2 18px/500. Body 14px. Labels 12px, uppercase, tracking +0.14em, `text-3`. KPI numbers 32–36px/500.
- **Shape:** cards radius 12px, inner cards 8px, pills and buttons fully rounded. Buttons are at least 40px tall; primary buttons are 44px.
- **Layout:** left sidebar (232–260px) with the "ΛERION" wordmark (letter-spacing 0.32em) and "ORDER DESK" under it. Main content max width 1180px, padding 40px 48px, 32px between sections. On phones the sidebar stacks above the content, and tables scroll horizontally inside their card.
- **Accessibility:** real buttons and links, labels on inputs, text contrast at least 4.5:1, visible focus ring in copper.
