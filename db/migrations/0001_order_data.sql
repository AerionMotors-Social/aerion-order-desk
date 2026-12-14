CREATE TYPE "public"."cmf_finish" AS ENUM('matte', 'gloss', 'satin', 'leather', 'thread', 'other');--> statement-breakpoint
CREATE TYPE "public"."color_status" AS ENUM('not_chosen', 'chosen', 'confirmed');--> statement-breakpoint
CREATE TYPE "public"."communication_kind" AS ENUM('receipt', 'welcome_email', 'whatsapp');--> statement-breakpoint
CREATE TYPE "public"."custom_type" AS ENUM('custom', 'production', 'production_edit');--> statement-breakpoint
CREATE TYPE "public"."order_edition" AS ENUM('founders_edition', 'luna_signature', 'just_luna');--> statement-breakpoint
CREATE TYPE "public"."handover_type" AS ENUM('pickup', 'shipment');--> statement-breakpoint
CREATE TYPE "public"."kit_status" AS ENUM('not_started', 'packed', 'shipped', 'delivered');--> statement-breakpoint
CREATE TYPE "public"."order_stage" AS ENUM('pre_ordered', 'deposit_paid', 'paid_off', 'spec_filled', 'spec_approved', 'sent_to_factory', 'unit_ready', 'kit_shipped', 'handed_over');--> statement-breakpoint
CREATE TYPE "public"."payment_status" AS ENUM('unknown', 'deposit_paid', 'balance_due', 'paid_off', 'refunded');--> statement-breakpoint
CREATE TYPE "public"."payment_type" AS ENUM('deposit', 'balance', 'refund');--> statement-breakpoint
CREATE TYPE "public"."source_group" AS ENUM('social_ads', 'website', 'referral', 'partner', 'walk_in', 'sales_db', 'other');--> statement-breakpoint
CREATE TYPE "public"."spec_accent_type" AS ENUM('custom', 'production');--> statement-breakpoint
CREATE TYPE "public"."spec_status" AS ENUM('draft', 'sent', 'approved', 'changes_requested');--> statement-breakpoint
CREATE TYPE "public"."test_ride" AS ENUM('yes', 'no', 'outside_jakarta');--> statement-breakpoint
CREATE TABLE "cmf_catalog" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"color" text NOT NULL,
	"finish" "cmf_finish" NOT NULL,
	"material" text,
	"hex_preview" text,
	"aliases" text[] DEFAULT '{}'::text[] NOT NULL,
	CONSTRAINT "cmf_catalog_variant_key" UNIQUE("code","color","finish"),
	CONSTRAINT "cmf_catalog_id_code_key" UNIQUE("id","code")
);
--> statement-breakpoint
ALTER TABLE "cmf_catalog" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "communications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"kind" "communication_kind" NOT NULL,
	"sent_at" timestamp with time zone NOT NULL,
	"sent_by" uuid,
	"result" text
);
--> statement-breakpoint
ALTER TABLE "communications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "custom_spec_parts" (
	"spec_id" uuid NOT NULL,
	"part_group" text NOT NULL,
	"color_raw" text,
	"cmf_code" text,
	"cmf_catalog_id" uuid,
	CONSTRAINT "custom_spec_parts_spec_id_part_group_pk" PRIMARY KEY("spec_id","part_group"),
	CONSTRAINT "custom_spec_parts_catalog_check" CHECK (("custom_spec_parts"."cmf_catalog_id" is null) = ("custom_spec_parts"."cmf_code" is null))
);
--> statement-breakpoint
ALTER TABLE "custom_spec_parts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "custom_specs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"production_batch" integer DEFAULT 1 NOT NULL,
	"base_model" text,
	"accent_type" "spec_accent_type",
	"render_url" text,
	"status" "spec_status" DEFAULT 'draft' NOT NULL,
	"sent_at" timestamp with time zone,
	"approved_at" timestamp with time zone,
	"approved_by_customer" boolean DEFAULT false NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "custom_specs_order_version_key" UNIQUE("order_id","version"),
	CONSTRAINT "custom_specs_version_check" CHECK ("custom_specs"."version" > 0),
	CONSTRAINT "custom_specs_approval_check" CHECK (("custom_specs"."status" = 'approved') = ("custom_specs"."approved_at" is not null and "custom_specs"."approved_by_customer"))
);
--> statement-breakpoint
ALTER TABLE "custom_specs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "customers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"full_name" text NOT NULL,
	"phone_e164" text,
	"email" text,
	"address" text,
	"city" text,
	"province" text,
	"postal_code" text,
	"household_motorcycles" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customers_phone_e164_unique" UNIQUE("phone_e164"),
	CONSTRAINT "customers_phone_e164_check" CHECK ("customers"."phone_e164" ~ '^\+[1-9][0-9]{1,14}$')
);
--> statement-breakpoint
ALTER TABLE "customers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "factory_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"batch" integer NOT NULL,
	"submitted_at" timestamp with time zone,
	"status" text NOT NULL,
	"spec_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL
);
--> statement-breakpoint
ALTER TABLE "factory_orders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "fulfilment" (
	"order_id" uuid PRIMARY KEY NOT NULL,
	"handover_type" "handover_type" NOT NULL,
	"handover_confirmed_at" timestamp with time zone,
	"unit_eta" date,
	"unit_ready_at" timestamp with time zone,
	"kit_status" "kit_status" DEFAULT 'not_started' NOT NULL,
	"kit_shipped_at" timestamp with time zone,
	"kit_tracking_no" text,
	"handed_over_at" timestamp with time zone,
	"first_ride_rating" smallint,
	CONSTRAINT "fulfilment_first_ride_rating_check" CHECK ("fulfilment"."first_ride_rating" between 1 and 5)
);
--> statement-breakpoint
ALTER TABLE "fulfilment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "import_errors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"order_id" uuid,
	"sheet" text NOT NULL,
	"tab" text NOT NULL,
	"row" integer,
	"message" text NOT NULL,
	"raw" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "import_errors" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "import_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sheet" text NOT NULL,
	"tab" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"rows_read" integer DEFAULT 0 NOT NULL,
	"rows_created" integer DEFAULT 0 NOT NULL,
	"rows_updated" integer DEFAULT 0 NOT NULL,
	"error_count" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "import_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notes_body_check" CHECK (length(btrim("notes"."body")) between 1 and 5000)
);
--> statement-breakpoint
ALTER TABLE "notes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"serial" text NOT NULL,
	"referral_code" text,
	"customer_id" uuid NOT NULL,
	"order_date" date NOT NULL,
	"edition" "order_edition" NOT NULL,
	"tier" text,
	"pic_name" text,
	"test_ride" "test_ride",
	"source" text,
	"source_group" "source_group",
	"reason" text,
	"customer_notes" text,
	"color_raw" text,
	"color_status" "color_status" DEFAULT 'not_chosen' NOT NULL,
	"custom_type" "custom_type",
	"model_unconfirmed" boolean DEFAULT false NOT NULL,
	"price_idr" bigint,
	"payment_status" "payment_status" DEFAULT 'unknown' NOT NULL,
	"stage" "order_stage" DEFAULT 'pre_ordered' NOT NULL,
	"sheet_row" integer,
	"sheet_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_price_idr_check" CHECK ("orders"."price_idr" >= 0)
);
--> statement-breakpoint
ALTER TABLE "orders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "parts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"part_group" text NOT NULL,
	"side" text,
	"bom_part_numbers" text[] DEFAULT '{}'::text[] NOT NULL,
	"digital_id" text,
	CONSTRAINT "parts_group_side_key" UNIQUE NULLS NOT DISTINCT("part_group","side")
);
--> statement-breakpoint
ALTER TABLE "parts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"type" "payment_type" NOT NULL,
	"amount_idr" bigint NOT NULL,
	"paid_at" timestamp with time zone NOT NULL,
	"proof_url" text,
	"recorded_by" uuid,
	CONSTRAINT "payments_amount_idr_check" CHECK ("payments"."amount_idr" > 0)
);
--> statement-breakpoint
ALTER TABLE "payments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "production_part_colors" (
	"batch" integer NOT NULL,
	"model_color" text NOT NULL,
	"part_group" text NOT NULL,
	"cmf_catalog_id" uuid NOT NULL,
	CONSTRAINT "production_part_colors_batch_model_color_part_group_pk" PRIMARY KEY("batch","model_color","part_group")
);
--> statement-breakpoint
ALTER TABLE "production_part_colors" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "production_plan" (
	"batch" integer NOT NULL,
	"model_color" text NOT NULL,
	"units" integer NOT NULL,
	CONSTRAINT "production_plan_batch_model_color_pk" PRIMARY KEY("batch","model_color"),
	CONSTRAINT "production_plan_units_check" CHECK ("production_plan"."units" >= 0)
);
--> statement-breakpoint
ALTER TABLE "production_plan" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "communications" ADD CONSTRAINT "communications_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "communications" ADD CONSTRAINT "communications_sent_by_profiles_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "custom_spec_parts" ADD CONSTRAINT "custom_spec_parts_spec_id_custom_specs_id_fk" FOREIGN KEY ("spec_id") REFERENCES "public"."custom_specs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "custom_spec_parts" ADD CONSTRAINT "custom_spec_parts_catalog_fk" FOREIGN KEY ("cmf_catalog_id","cmf_code") REFERENCES "public"."cmf_catalog"("id","code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "custom_specs" ADD CONSTRAINT "custom_specs_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "custom_specs" ADD CONSTRAINT "custom_specs_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fulfilment" ADD CONSTRAINT "fulfilment_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_errors" ADD CONSTRAINT "import_errors_run_id_import_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."import_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_errors" ADD CONSTRAINT "import_errors_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_author_id_profiles_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_recorded_by_profiles_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_part_colors" ADD CONSTRAINT "production_part_colors_cmf_catalog_id_cmf_catalog_id_fk" FOREIGN KEY ("cmf_catalog_id") REFERENCES "public"."cmf_catalog"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_part_colors" ADD CONSTRAINT "production_part_colors_plan_fk" FOREIGN KEY ("batch","model_color") REFERENCES "public"."production_plan"("batch","model_color") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "communications_order_idx" ON "communications" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "communications_send_once_idx" ON "communications" USING btree ("order_id","kind") WHERE "communications"."kind" in ('receipt', 'welcome_email');--> statement-breakpoint
CREATE INDEX "factory_orders_spec_ids_idx" ON "factory_orders" USING gin ("spec_ids");--> statement-breakpoint
CREATE INDEX "import_errors_run_idx" ON "import_errors" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "import_errors_order_idx" ON "import_errors" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "notes_order_idx" ON "notes" USING btree ("order_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "orders_pic_idx" ON "orders" USING btree ("pic_name");--> statement-breakpoint
CREATE INDEX "orders_customer_date_idx" ON "orders" USING btree ("customer_id","order_date");--> statement-breakpoint
CREATE INDEX "orders_date_idx" ON "orders" USING btree ("order_date" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "orders_serial_idx" ON "orders" USING btree ("serial");--> statement-breakpoint
CREATE INDEX "payments_order_idx" ON "payments" USING btree ("order_id");