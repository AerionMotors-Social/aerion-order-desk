import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { expect, it } from "vitest";
import { importSheets } from "../../lib/import/run";
import { customParts } from "../../lib/import/rows";
import type { SheetSource, Values } from "../../lib/import/sheets";

function fixture(): SheetSource {
  const orders: Values = [
    [
      "No.",
      "Serial",
      "Referral Code",
      "Order Date",
      "Customer Name",
      "Tier",
      "PIC",
      "Test Ride",
      "Color / Variant",
      "Price (IDR)",
      "Qty",
      "Phone",
      "Email",
      "Address",
      "City",
      "Province",
      "Postal Code",
      "Household Motorcycles",
      "Reason for Choosing Luna",
      "Customer Notes",
      "Source",
      "Paid",
      "Payment Proof",
      "Month",
      "Status",
      "Note",
      "Column 1",
    ],
  ];
  const founders: Values = [
    ["No.", "Serial", "Customer Name", "Order Date", "Phone"],
  ];
  const custom: Values = [
    [
      "PO No",
      "Customer Name",
      "Image Visualization",
      "Custom or\nProduction",
      "Accent Custom or\nProduction",
      ...customParts,
      "Production model",
      "Match status",
    ],
  ];

  for (let index = 1; index <= 50; index++) {
    const serial =
      index === 2 ? "FE001" : `FE${String(index).padStart(3, "0")}`;
    const name = `Synthetic Order ${index}`;
    const phone = `0812555${String(index).padStart(4, "0")}`;
    orders.push([
      index,
      serial,
      null,
      46229,
      name,
      "Synthetic Tier",
      "Sample PIC",
      index === 1 ? "No, Outside Jakarta" : "Yes, Test Ride",
      "TBC",
      "30,000,000",
      1,
      phone,
      null,
      null,
      "Sample City",
      null,
      null,
      null,
      null,
      null,
      "Website",
      index <= 3 ? 3.5 : null,
      null,
      null,
      index <= 3 ? "PAID" : null,
      index === 3 ? "REFUND" : "PRICE 32 MIO",
      null,
    ]);
    founders.push([index, serial, name, 46229, phone]);
    const selections = customParts.map((part) => {
      if (index <= 38 && part === "Main Body Panels") return "Silver - Matte";
      if (index === 1 && part === "Rims") return "Synthetic unmatched paint";
      if (part === "Fins Panel Decoration") return "Silver -\nMatte";
      return null;
    });
    custom.push([
      index,
      name,
      null,
      "Custom color",
      "Prod color",
      ...selections,
      "Silver",
      index > 38 ? "Model unconfirmed" : null,
    ]);
  }

  const receipts: Values = [
    ["Serial", "Customer Name", "Email", "Sent at", "Sent by"],
    ["FE001", "Synthetic Order 1", null, "26 Jul 2026 12:00", "Sample PIC"],
    ["FE001", "Synthetic Order 1", null, "26 Jul 2026 12:00", "Sample PIC"],
    [
      "FE001",
      "Different Synthetic Test Name",
      null,
      "26 Jul 2026 12:00",
      "Sample PIC",
    ],
    ["FE001", "Synthetic Order 2", null, "26 Jul 2026 12:01", "Sample PIC"],
  ];

  const welcomes: Values = [
    ["Serial", "Email", "Customer Name", "Sent At", "Result"],
    ["FE001", null, "Synthetic Order 2", "26/07/2026 12:02:00", "Success"],
    ["FE001", null, "Synthetic Order 2", "26/07/2026 12:02:00", "Success"],
  ];

  return {
    orders,
    founders,
    receipts,
    welcomes,
    custom,
    management: [
      [
        "Order type",
        "Part / CMF group",
        "Side",
        "Color / Finish",
        "CMF code",
        "Models",
        "Color sample",
      ],
      [
        "COMMON",
        "Main Body Panels",
        "All",
        "Silver - 哑光磨砂",
        "COL-001 / FIN-001",
        "All",
        "#AABBCC",
      ],
      [
        "COMMON",
        "Fins Panel Decoration",
        "All",
        "Silver-Matte",
        "COL-001/FIN-001",
        "All",
        null,
      ],
    ],
    production: [
      ["Batch Size", 500],
      ["Custom", 50],
      [
        null,
        null,
        null,
        "Blue",
        "Silver",
        "Sienna",
        "Green",
        "Vermillion",
        "Purple",
      ],
      [null, "Batch 1", 450, 60, 60, 125, 125, 40, 40],
    ],
    proofFormula: [['=HYPERLINK("https://example.test/proof", "Proof")']],
    renderFormula: [['=IMAGE("https://example.test/spec")']],
  };
}

it("imports data, resolves PO and CMF, and changes no business rows on an identical rerun", async () => {
  const sql = new PGlite();
  try {
    await sql.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create role supabase_auth_admin;
      create schema auth;
      create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz, raw_app_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    `);
    const db = drizzle(sql);
    await migrate(db, { migrationsFolder: "./db/migrations" });
    const input = fixture();
    const first = await importSheets(db, input);
    expect(first.rowsCreated).toBeGreaterThan(50);
    expect(first.errorCount).toBe(3);

    const { rows: counts } = await sql.query(`
      select (select count(*)::int from public.orders) as orders,
        (select count(*)::int from public.orders where serial = 'FE001') as repeated_serial,
        (select count(*)::int from public.custom_specs) as specs,
        (select count(*)::int from public.custom_spec_parts) as parts,
        (select count(*)::int from public.communications) as communications,
        (select count(*)::int from public.payments) as payments,
        (select count(*)::int from public.fulfilment where handover_type = 'shipment') as shipments,
        (select count(*)::int from public.import_errors where order_id is not null) as linked_errors,
        (select sum(production_units)::int from public.v_cmf_demand where part_group = 'Main Body Panels') as production,
        (select sum(custom_units)::int from public.v_cmf_demand where part_group = 'Main Body Panels') as custom
    `);
    expect(counts).toEqual([
      {
        orders: 50,
        repeated_serial: 2,
        specs: 38,
        parts: 418,
        communications: 3,
        payments: 4,
        shipments: 1,
        linked_errors: 3,
        production: 450,
        custom: 38,
      },
    ]);
    expect(
      (
        await sql.query(
          "select proof_url from public.payments where proof_url is not null",
        )
      ).rows,
    ).toEqual([{ proof_url: "https://example.test/proof" }]);
    expect(
      (
        await sql.query(
          "select render_url from public.custom_specs where render_url is not null",
        )
      ).rows,
    ).toEqual([{ render_url: "https://example.test/spec" }]);
    expect(
      (
        await sql.query(
          "select sheet_note from public.orders where sheet_row = 2",
        )
      ).rows,
    ).toEqual([{ sheet_note: "PRICE 32 MIO" }]);

    const second = await importSheets(db, input);
    expect(second).toMatchObject({
      rowsCreated: 0,
      rowsUpdated: 0,
      errorCount: 3,
    });
    expect(second.runId).not.toBe(first.runId);

    await sql.exec(
      "update public.custom_specs set status = 'approved', approved_at = now(), approved_by_customer = true where render_url is not null;",
    );
    await sql.exec(
      "update public.fulfilment set handover_type = 'pickup', handover_confirmed_at = now() where handover_type = 'shipment';",
    );
    input.custom[1][5] = "Changed after approval";
    input.orders[1][21] = 4;
    await importSheets(db, input);
    expect(
      (
        await sql.query(
          "select p.color_raw from public.custom_specs s join public.custom_spec_parts p on p.spec_id=s.id where s.status='approved' and p.part_group='Main Body Panels'",
        )
      ).rows,
    ).toEqual([{ color_raw: "Silver - Matte" }]);
    expect(
      (
        await sql.query(
          "select count(*)::int as count from public.fulfilment where handover_type = 'shipment'",
        )
      ).rows,
    ).toEqual([{ count: 0 }]);
    expect(
      (
        await sql.query(
          "select amount_idr::int from public.payments where proof_url is not null",
        )
      ).rows,
    ).toEqual([{ amount_idr: 4000000 }]);
  } finally {
    await sql.close();
  }
}, 30000);
