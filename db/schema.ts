import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { profiles } from "./auth-schema";

export const edition = pgEnum("order_edition", [
  "founders_edition",
  "luna_signature",
  "just_luna",
]);
export const testRide = pgEnum("test_ride", ["yes", "no", "outside_jakarta"]);
export const sourceGroup = pgEnum("source_group", [
  "social_ads",
  "website",
  "referral",
  "partner",
  "walk_in",
  "sales_db",
  "other",
]);
export const colorStatus = pgEnum("color_status", [
  "not_chosen",
  "chosen",
  "confirmed",
]);
export const customType = pgEnum("custom_type", [
  "custom",
  "production",
  "production_edit",
]);
export const paymentStatus = pgEnum("payment_status", [
  "unknown",
  "deposit_paid",
  "balance_due",
  "paid_off",
  "refunded",
]);
export const orderStage = pgEnum("order_stage", [
  "pre_ordered",
  "deposit_paid",
  "paid_off",
  "spec_filled",
  "spec_approved",
  "sent_to_factory",
  "unit_ready",
  "kit_shipped",
  "handed_over",
]);
export const paymentType = pgEnum("payment_type", [
  "deposit",
  "balance",
  "refund",
]);
export const communicationKind = pgEnum("communication_kind", [
  "receipt",
  "welcome_email",
  "whatsapp",
]);
export const cmfFinish = pgEnum("cmf_finish", [
  "matte",
  "gloss",
  "satin",
  "leather",
  "thread",
  "other",
]);
export const specAccentType = pgEnum("spec_accent_type", [
  "custom",
  "production",
]);
export const specStatus = pgEnum("spec_status", [
  "draft",
  "sent",
  "approved",
  "changes_requested",
]);
export const handoverType = pgEnum("handover_type", ["pickup", "shipment"]);
export const kitStatus = pgEnum("kit_status", [
  "not_started",
  "packed",
  "shipped",
  "delivered",
]);

export const customers = pgTable(
  "customers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    fullName: text("full_name").notNull(),
    phoneE164: text("phone_e164").unique(),
    email: text("email"),
    address: text("address"),
    city: text("city"),
    province: text("province"),
    postalCode: text("postal_code"),
    householdMotorcycles: text("household_motorcycles"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    check(
      "customers_phone_e164_check",
      sql`${table.phoneE164} ~ '^\\+[1-9][0-9]{1,14}$'`,
    ),
  ],
).enableRLS();

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    serial: text("serial").notNull(),
    referralCode: text("referral_code"),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id),
    orderDate: date("order_date").notNull(),
    edition: edition("edition").notNull(),
    tier: text("tier"),
    picName: text("pic_name"),
    testRide: testRide("test_ride"),
    source: text("source"),
    sourceGroup: sourceGroup("source_group"),
    reason: text("reason"),
    customerNotes: text("customer_notes"),
    colorRaw: text("color_raw"),
    colorStatus: colorStatus("color_status").default("not_chosen").notNull(),
    customType: customType("custom_type"),
    modelUnconfirmed: boolean("model_unconfirmed").default(false).notNull(),
    priceIdr: bigint("price_idr", { mode: "bigint" }),
    paymentStatus: paymentStatus("payment_status").default("unknown").notNull(),
    stage: orderStage("stage").default("pre_ordered").notNull(),
    sheetRow: integer("sheet_row"),
    sheetNote: text("sheet_note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("orders_pic_idx").on(table.picName),
    index("orders_customer_date_idx").on(table.customerId, table.orderDate),
    index("orders_date_idx").on(table.orderDate.desc()),
    index("orders_serial_idx").on(table.serial),
    check("orders_price_idr_check", sql`${table.priceIdr} >= 0`),
  ],
).enableRLS();

export const payments = pgTable(
  "payments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id),
    type: paymentType("type").notNull(),
    amountIdr: bigint("amount_idr", { mode: "bigint" }).notNull(),
    paidAt: timestamp("paid_at", { withTimezone: true }).notNull(),
    proofUrl: text("proof_url"),
    sheetImportKey: text("sheet_import_key").unique(),
    recordedBy: uuid("recorded_by").references(() => profiles.id),
  },
  (table) => [
    index("payments_order_idx").on(table.orderId),
    check("payments_amount_idr_check", sql`${table.amountIdr} > 0`),
  ],
).enableRLS();

export const communications = pgTable(
  "communications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id),
    kind: communicationKind("kind").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull(),
    sentBy: uuid("sent_by").references(() => profiles.id),
    sentByLabel: text("sent_by_label"),
    result: text("result"),
  },
  (table) => [
    index("communications_order_idx").on(table.orderId),
    uniqueIndex("communications_send_once_idx")
      .on(table.orderId, table.kind)
      .where(sql`${table.kind} in ('receipt', 'welcome_email')`),
  ],
).enableRLS();

export const cmfCatalog = pgTable(
  "cmf_catalog",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    code: text("code").notNull(),
    color: text("color").notNull(),
    finish: cmfFinish("finish").notNull(),
    material: text("material"),
    hexPreview: text("hex_preview"),
    aliases: text("aliases")
      .array()
      .default(sql`'{}'::text[]`)
      .notNull(),
  },
  (table) => [
    unique("cmf_catalog_variant_key").on(table.code, table.color, table.finish),
    unique("cmf_catalog_id_code_key").on(table.id, table.code),
  ],
).enableRLS();

export const parts = pgTable(
  "parts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    partGroup: text("part_group").notNull(),
    side: text("side"),
    bomPartNumbers: text("bom_part_numbers")
      .array()
      .default(sql`'{}'::text[]`)
      .notNull(),
    digitalId: text("digital_id"),
  },
  (table) => [
    unique("parts_group_side_key")
      .on(table.partGroup, table.side)
      .nullsNotDistinct(),
  ],
).enableRLS();

export const customSpecs = pgTable(
  "custom_specs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id),
    version: integer("version").notNull(),
    sheetManaged: boolean("sheet_managed").default(false).notNull(),
    productionBatch: integer("production_batch").default(1).notNull(),
    baseModel: text("base_model"),
    accentType: specAccentType("accent_type"),
    renderUrl: text("render_url"),
    status: specStatus("status").default("draft").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    approvedByCustomer: boolean("approved_by_customer")
      .default(false)
      .notNull(),
    createdBy: uuid("created_by").references(() => profiles.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("custom_specs_order_version_key").on(table.orderId, table.version),
    check("custom_specs_version_check", sql`${table.version} > 0`),
    check(
      "custom_specs_approval_check",
      sql`(${table.status} = 'approved') = (${table.approvedAt} is not null and ${table.approvedByCustomer})`,
    ),
  ],
).enableRLS();

export const customSpecParts = pgTable(
  "custom_spec_parts",
  {
    specId: uuid("spec_id")
      .notNull()
      .references(() => customSpecs.id),
    partGroup: text("part_group").notNull(),
    colorRaw: text("color_raw"),
    cmfCode: text("cmf_code"),
    cmfCatalogId: uuid("cmf_catalog_id"),
  },
  (table) => [
    primaryKey({ columns: [table.specId, table.partGroup] }),
    foreignKey({
      name: "custom_spec_parts_catalog_fk",
      columns: [table.cmfCatalogId, table.cmfCode],
      foreignColumns: [cmfCatalog.id, cmfCatalog.code],
    }),
    check(
      "custom_spec_parts_catalog_check",
      sql`(${table.cmfCatalogId} is null) = (${table.cmfCode} is null)`,
    ),
  ],
).enableRLS();

export const productionPlan = pgTable(
  "production_plan",
  {
    batch: integer("batch").notNull(),
    modelColor: text("model_color").notNull(),
    units: integer("units").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.batch, table.modelColor] }),
    check("production_plan_units_check", sql`${table.units} >= 0`),
  ],
).enableRLS();

export const productionPartColors = pgTable(
  "production_part_colors",
  {
    batch: integer("batch").notNull(),
    modelColor: text("model_color").notNull(),
    partGroup: text("part_group").notNull(),
    cmfCatalogId: uuid("cmf_catalog_id")
      .notNull()
      .references(() => cmfCatalog.id),
  },
  (table) => [
    primaryKey({ columns: [table.batch, table.modelColor, table.partGroup] }),
    foreignKey({
      name: "production_part_colors_plan_fk",
      columns: [table.batch, table.modelColor],
      foreignColumns: [productionPlan.batch, productionPlan.modelColor],
    }),
  ],
).enableRLS();

export const factoryOrders = pgTable(
  "factory_orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    batch: integer("batch").notNull(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    status: text("status").notNull(),
    specIds: uuid("spec_ids")
      .array()
      .default(sql`'{}'::uuid[]`)
      .notNull(),
  },
  (table) => [index("factory_orders_spec_ids_idx").using("gin", table.specIds)],
).enableRLS();

export const fulfilment = pgTable(
  "fulfilment",
  {
    orderId: uuid("order_id")
      .primaryKey()
      .references(() => orders.id),
    handoverType: handoverType("handover_type").notNull(),
    handoverConfirmedAt: timestamp("handover_confirmed_at", {
      withTimezone: true,
    }),
    unitEta: date("unit_eta"),
    unitReadyAt: timestamp("unit_ready_at", { withTimezone: true }),
    kitStatus: kitStatus("kit_status").default("not_started").notNull(),
    kitShippedAt: timestamp("kit_shipped_at", { withTimezone: true }),
    kitTrackingNo: text("kit_tracking_no"),
    handedOverAt: timestamp("handed_over_at", { withTimezone: true }),
    firstRideRating: smallint("first_ride_rating"),
  },
  (table) => [
    check(
      "fulfilment_first_ride_rating_check",
      sql`${table.firstRideRating} between 1 and 5`,
    ),
  ],
).enableRLS();

export const notes = pgTable(
  "notes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id),
    authorId: uuid("author_id")
      .notNull()
      .references(() => profiles.id),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("notes_order_idx").on(table.orderId, table.createdAt.desc()),
    check(
      "notes_body_check",
      sql`length(btrim(${table.body})) between 1 and 5000`,
    ),
  ],
).enableRLS();

export const importRuns = pgTable("import_runs", {
  id: uuid("id").defaultRandom().primaryKey(),
  sheet: text("sheet").notNull(),
  tab: text("tab"),
  startedAt: timestamp("started_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  failedAt: timestamp("failed_at", { withTimezone: true }),
  rowsRead: integer("rows_read").default(0).notNull(),
  rowsCreated: integer("rows_created").default(0).notNull(),
  rowsUpdated: integer("rows_updated").default(0).notNull(),
  errorCount: integer("error_count").default(0).notNull(),
}).enableRLS();

export const importErrors = pgTable(
  "import_errors",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    runId: uuid("run_id")
      .notNull()
      .references(() => importRuns.id),
    orderId: uuid("order_id").references(() => orders.id),
    sheet: text("sheet").notNull(),
    tab: text("tab").notNull(),
    row: integer("row"),
    message: text("message").notNull(),
    raw: jsonb("raw"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("import_errors_run_idx").on(table.runId),
    index("import_errors_order_idx").on(table.orderId),
  ],
).enableRLS();
