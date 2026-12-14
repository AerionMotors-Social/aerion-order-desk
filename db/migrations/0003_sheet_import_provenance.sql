ALTER TABLE "communications" ADD COLUMN "sent_by_label" text;--> statement-breakpoint
ALTER TABLE "custom_specs" ADD COLUMN "sheet_managed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "import_runs" ADD COLUMN "failed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "sheet_import_key" text;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_sheet_import_key_unique" UNIQUE("sheet_import_key");
--> statement-breakpoint
create function public.last_sheet_sync()
returns timestamptz
language sql stable security definer set search_path = ''
as $$
  select max(finished_at) from public.import_runs
  where sheet = 'Google Sheets' and failed_at is null and private.current_profile_role() is not null;
$$;
--> statement-breakpoint
revoke all on function public.last_sheet_sync() from public, anon;
--> statement-breakpoint
grant execute on function public.last_sheet_sync() to authenticated;
