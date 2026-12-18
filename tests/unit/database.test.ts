import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const salesA = "10000000-0000-4000-8000-000000000001";
const salesB = "10000000-0000-4000-8000-000000000002";
const product = "10000000-0000-4000-8000-000000000003";
const cx = "10000000-0000-4000-8000-000000000004";
const customerA = "20000000-0000-4000-8000-000000000001";
const customerB = "20000000-0000-4000-8000-000000000002";
const orderA = "30000000-0000-4000-8000-000000000001";
const orderB = "30000000-0000-4000-8000-000000000002";
const spec = "40000000-0000-4000-8000-000000000001";
let db: PGlite;

async function asUser<T>(
  userId: string,
  fn: (tx: Parameters<Parameters<PGlite["transaction"]>[0]>[0]) => Promise<T>,
) {
  return db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [
      userId,
    ]);
    return fn(tx);
  });
}

beforeAll(async () => {
  db = new PGlite();
  // These roles and auth.uid() are provided by hosted Supabase.
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create role supabase_auth_admin;
    create schema auth;
    create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz, raw_app_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated, service_role;
    create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit int, allowed_mime_types text[]);
    create table storage.objects (bucket_id text, name text, owner_id text);
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated;
    grant select, insert, delete on storage.objects to authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  `);
  await migrate(drizzle(db), { migrationsFolder: "./db/migrations" });
  await migrate(drizzle(db), { migrationsFolder: "./db/migrations" });

  await db.query("insert into auth.users (id) values ($1), ($2), ($3), ($4)", [
    salesA,
    salesB,
    product,
    cx,
  ]);
  await db.query(
    "insert into public.profiles (id, role, display_name) values ($1, 'sales', 'PIC A'), ($2, 'sales', 'PIC B'), ($3, 'product', 'Product test'), ($4, 'cx', 'CX test')",
    [salesA, salesB, product, cx],
  );
  await db.query(
    "insert into public.customers (id, full_name) values ($1, 'Synthetic Customer A'), ($2, 'Synthetic Customer B')",
    [customerA, customerB],
  );
  await db.query(
    `insert into public.orders (id, serial, customer_id, order_date, edition, pic_name, price_idr) values
      ($1, 'FE-TEST', $3, '2026-07-26', 'founders_edition', 'PIC A', 30000000),
      ($2, 'FE-TEST', $4, '2026-07-27', 'founders_edition', 'PIC B', 30000000)`,
    [orderA, orderB, customerA, customerB],
  );
}, 30000);

afterAll(async () => {
  await db?.close();
});

describe("order data permissions", () => {
  it("limits each sales PIC to their own orders, customers, and views despite duplicate serials", async () => {
    for (const [user, order, customer] of [
      [salesA, orderA, customerA],
      [salesB, orderB, customerB],
    ]) {
      await asUser(user, async (tx) => {
        expect((await tx.query("select id from public.orders")).rows).toEqual([
          { id: order },
        ]);
        expect(
          (await tx.query("select id from public.customers")).rows,
        ).toEqual([{ id: customer }]);
        expect(
          (await tx.query("select order_id from public.v_orders_list")).rows,
        ).toEqual([{ order_id: order }]);
        expect(
          (
            await tx.query(
              "select distinct order_id from public.v_order_timeline",
            )
          ).rows,
        ).toEqual([{ order_id: order }]);
        expect(
          (
            await tx.query(
              "select pre_orders::int from public.v_overview_kpis where all_editions",
            )
          ).rows,
        ).toEqual([{ pre_orders: 1 }]);
      });
    }
  });

  it("prevents anonymous reads and unassigned account reads", async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.exec("set local role anon");
        return tx.query("select * from public.v_orders_list");
      }),
    ).rejects.toMatchObject({ code: "42501" });
    await asUser("10000000-0000-4000-8000-000000000099", async (tx) => {
      expect((await tx.query("select id from public.orders")).rows).toEqual([]);
    });
  });

  it("does not let sales update, reassign, or record a payment for another PIC", async () => {
    await asUser(salesA, async (tx) => {
      expect(
        (
          await tx.query(
            "update public.orders set tier = 'changed' where id = $1 returning id",
            [orderB],
          )
        ).rows,
      ).toEqual([]);
    });
    await expect(
      asUser(salesA, (tx) =>
        tx.query("update public.orders set pic_name = 'PIC B' where id = $1", [
          orderA,
        ]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      asUser(salesA, (tx) =>
        tx.query(
          "insert into public.payments (order_id, type, amount_idr, paid_at, recorded_by) values ($1, 'deposit', 3500000, now(), $2)",
          [orderB, salesA],
        ),
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      asUser(salesA, (tx) =>
        tx.query(
          "update public.orders set stage = 'handed_over' where id = $1",
          [orderA],
        ),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("permits the proper roles and derives stages after related writes", async () => {
    await asUser(salesA, (tx) =>
      tx.query(
        "insert into public.payments (order_id, type, amount_idr, paid_at, recorded_by) values ($1, 'deposit', 3500000, now(), $2)",
        [orderA, salesA],
      ),
    );
    expect(
      (
        await db.query("select stage from public.orders where id = $1", [
          orderA,
        ])
      ).rows,
    ).toEqual([{ stage: "deposit_paid" }]);

    await asUser(product, async (tx) => {
      expect(
        (await tx.query("select id from public.orders")).rows,
      ).toHaveLength(2);
      const inserted = await tx.query<{ id: string }>(
        "insert into public.custom_specs (order_id, version, created_by) values ($1, 1, $2) returning id",
        [orderA, product],
      );
      const id = inserted.rows[0].id;
      await tx.query(
        "insert into public.custom_spec_parts (spec_id, part_group, color_raw) values ($1, 'Main Body Panels', 'Sample Blue')",
        [id],
      );
      await tx.query(
        "update public.custom_specs set status = 'approved', approved_at = now(), approved_by_customer = true where id = $1",
        [id],
      );
    });
    expect(
      (
        await db.query("select stage from public.orders where id = $1", [
          orderA,
        ])
      ).rows,
    ).toEqual([{ stage: "spec_approved" }]);
    await asUser(cx, (tx) =>
      tx.query(
        "insert into public.fulfilment (order_id, handover_type, handed_over_at) values ($1, 'pickup', now())",
        [orderA],
      ),
    );
    expect(
      (
        await db.query("select stage from public.orders where id = $1", [
          orderA,
        ])
      ).rows,
    ).toEqual([{ stage: "handed_over" }]);
    await expect(
      asUser(cx, (tx) =>
        tx.query(
          "insert into public.payments (order_id, type, amount_idr, paid_at, recorded_by) values ($1, 'balance', 1, now(), $2)",
          [orderA, cx],
        ),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("locks approved specs and their parts even for a privileged writer", async () => {
    await db.query(
      "insert into public.custom_specs (id, order_id, version) values ($1, $2, 1)",
      [spec, orderB],
    );
    await db.query(
      "insert into public.custom_spec_parts (spec_id, part_group, color_raw) values ($1, 'Fins Panel', 'Synthetic Gray')",
      [spec],
    );
    await db.query(
      "update public.custom_specs set status = 'approved', approved_at = now(), approved_by_customer = true where id = $1",
      [spec],
    );
    await expect(
      db.query(
        "update public.custom_specs set render_url = 'changed' where id = $1",
        [spec],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      db.query("delete from public.custom_spec_parts where spec_id = $1", [
        spec,
      ]),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      db.query(
        "insert into public.custom_spec_parts (spec_id, part_group) values ($1, 'Rims')",
        [spec],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await db.query(
      "insert into public.custom_specs (order_id, version) values ($1, 2)",
      [orderB],
    );
  });

  it("deduplicates single-send communications while allowing multiple WhatsApp events", async () => {
    await db.query(
      "insert into public.communications (order_id, kind, sent_at) values ($1, 'receipt', now()), ($1, 'whatsapp', now()), ($1, 'whatsapp', now())",
      [orderA],
    );
    await expect(
      db.query(
        "insert into public.communications (order_id, kind, sent_at) values ($1, 'receipt', now())",
        [orderA],
      ),
    ).rejects.toMatchObject({ code: "23505" });
  });
});

it("records a payment atomically and updates the order dashboard within sales permissions", async () => {
  const payment =
    "select public.record_order_payment($1, 'balance', 30000000, '2026-07-26T00:00:00Z', $2, '60000000-0000-4000-8000-000000000001')";
  const proof = `${orderB}/synthetic-proof.pdf`;
  await expect(
    asUser(salesA, (tx) => tx.query(payment, [orderB, proof])),
  ).rejects.toThrow("Order unavailable");
  await asUser(salesB, async (tx) => {
    await tx.query(
      "insert into storage.objects (bucket_id, name, owner_id) values ('payment-proofs', $1, $2)",
      [proof, salesB],
    );
    await tx.query(payment, [orderB, proof]);
    await tx.query(payment, [orderB, proof]);
    expect(
      (
        await tx.query(
          "delete from storage.objects where name = $1 returning name",
          [proof],
        )
      ).rows,
    ).toEqual([]);

    expect(
      (
        await tx.query(
          "select payment_status, attention_priority from public.v_orders_dashboard where order_id = $1",
          [orderB],
        )
      ).rows,
    ).toEqual([{ payment_status: "paid_off", attention_priority: null }]);
    expect(
      (
        await tx.query(
          "select proof_url from public.payments where order_id = $1 and type = 'balance'",
          [orderB],
        )
      ).rows,
    ).toEqual([{ proof_url: proof }]);
    expect(
      (
        await tx.query(
          "select public.order_journey('founders_edition') as journey",
        )
      ).rows,
    ).toEqual([
      {
        journey: {
          welcome: 0,
          filled: 1,
          approved: 0,
          factory: 0,
          ready: 0,
          shipped: 0,
          handed: 0,
          first_ride: 0,
          custom: 0,
          production: 0,
          production_edit: 0,
        },
      },
    ]);
  });
});

it("restricts access to payment proofs to staff who can see the order", async () => {
  const result = await asUser(salesA, (tx) =>
    tx.query("select name from storage.objects"),
  );
  expect(result.rows).toEqual([]);
  const bucket = await db.query(
    "select public from storage.buckets where id = 'payment-proofs'",
  );
  expect(bucket.rows).toEqual([{ public: false }]);
});

it("keeps spec renders private and limits each image to staff with access to its order", async () => {
  const [bucket] = (
    await db.query<{ public: boolean }>(
      "select public from storage.buckets where id = 'spec-renders'",
    )
  ).rows;
  expect(bucket).toEqual({ public: false });
  const name = `${spec}.png`;
  await db.query(
    "insert into storage.objects (bucket_id, name) values ('spec-renders', $1)",
    [name],
  );
  const visible = (tx: Parameters<Parameters<typeof asUser>[1]>[0]) =>
    tx.query(
      "select name from storage.objects where bucket_id = 'spec-renders'",
    );
  expect((await asUser(salesA, visible)).rows).toEqual([]);
  expect((await asUser(salesB, visible)).rows).toEqual([{ name }]);
  expect((await asUser(product, visible)).rows).toEqual([{ name }]);
});

it("syncs new and changed Sheet pictures only to a linked, editable spec", async () => {
  const renderSpec = "40000000-0000-4000-8000-000000000003";
  const token = "1".repeat(64);
  const picture = (ending: number) =>
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, ending]).toString(
      "base64",
    );
  await db.query(
    "insert into public.custom_specs (id, order_id, version, sheet_managed) values ($1, $2, 3, true)",
    [renderSpec, orderB],
  );
  await db.query(
    "insert into private.cmf_image_sources values (17, $1, 'sample customer')",
    [orderB],
  );
  await db.query(
    "insert into private.cmf_image_settings (token_hash) values (sha256(convert_to($1, 'UTF8')))",
    [token],
  );

  const sync = (
    key: string,
    customer: string,
    image?: string,
    expected?: string,
  ) =>
    db.transaction(async (tx) => {
      await tx.exec("set local role anon");
      const result = await tx.query<{
        result: { status: string; digest?: string };
      }>("select public.sync_cmf_sheet_render($1, 17, $2, $3, $4) as result", [
        key,
        customer,
        image ?? null,
        expected ?? null,
      ]);
      return result.rows[0].result;
    });
  await expect(sync("2".repeat(64), "sample customer")).rejects.toMatchObject({
    code: "PT401",
  });
  expect(await sync(token, "another customer")).toEqual({
    status: "no_editable_spec",
  });
  expect(await sync(token, "sample customer")).toMatchObject({
    status: "ready",
    specId: renderSpec,
    digest: null,
  });
  expect(await sync(token, "sample customer", picture(1), spec)).toEqual({
    status: "spec_changed",
  });
  const original = await sync(token, "sample customer", picture(1), renderSpec);
  expect(original).toMatchObject({
    status: "ready",
    digest: expect.any(String),
  });
  expect(await sync(token, "sample customer", picture(1), renderSpec)).toEqual(
    original,
  );
  const updated = await sync(token, "sample customer", picture(2), renderSpec);
  expect(updated.status).toBe("ready");
  expect(updated.digest).not.toBe(original.digest);

  const visible = (tx: Parameters<Parameters<typeof asUser>[1]>[0]) =>
    tx.query("select spec_id, digest from public.cmf_sheet_renders");
  expect((await asUser(salesA, visible)).rows).toEqual([]);
  expect((await asUser(salesB, visible)).rows).toEqual([
    { spec_id: renderSpec, digest: updated.digest },
  ]);
  await db.query(
    "update public.custom_specs set status = 'approved', approved_at = now(), approved_by_customer = true where id = $1",
    [renderSpec],
  );
  expect(await sync(token, "sample customer", picture(1), renderSpec)).toEqual({
    status: "no_editable_spec",
  });
});

it("opens dashboard data to confirmed company Google accounts without expanding write access", async () => {
  const viewer = "10000000-0000-4000-8000-000000000010";
  const otherDomain = "10000000-0000-4000-8000-000000000011";
  const otherProvider = "10000000-0000-4000-8000-000000000012";
  const unconfirmed = "10000000-0000-4000-8000-000000000013";

  await db.exec(
    "insert into private.auth_config (allowed_email_domain) values ('aerionmotors.com')",
  );
  await db.query(
    `insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) values
      ($1, 'reader@aerionmotors.com', now(), '{"provider":"google"}'),
      ($2, 'reader@aerionmotors.com.example.com', now(), '{"provider":"google"}'),
      ($3, 'other-method@aerionmotors.com', now(), '{"provider":"email"}'),
      ($4, 'unconfirmed@aerionmotors.com', null, '{"provider":"google"}')`,
    [viewer, otherDomain, otherProvider, unconfirmed],
  );
  await db.query(
    `update auth.users set email = 'sales@aerionmotors.com', email_confirmed_at = now(),
       raw_app_meta_data = '{"provider":"google"}' where id = $1`,
    [salesA],
  );

  await asUser(viewer, async (tx) => {
    expect((await tx.query("select role from public.profiles")).rows).toEqual(
      [],
    );
    expect(
      (
        await tx.query(
          "select order_id from public.v_orders_dashboard order by order_id",
        )
      ).rows,
    ).toEqual([{ order_id: orderA }, { order_id: orderB }]);
    expect(
      (await tx.query("select spec_id from public.cmf_sheet_renders")).rows,
    ).toHaveLength(1);
    expect(
      (
        await tx.query(
          "select name from storage.objects where bucket_id = 'spec-renders'",
        )
      ).rows,
    ).toEqual([{ name: `${spec}.png` }]);
    expect(
      (
        await tx.query(
          "select name from storage.objects where bucket_id = 'payment-proofs'",
        )
      ).rows,
    ).toEqual([]);
    expect(
      (
        await tx.query(
          "update public.orders set pic_name = 'Changed' where id = $1 returning id",
          [orderA],
        )
      ).rows,
    ).toEqual([]);
  });
  for (const user of [otherDomain, otherProvider, unconfirmed]) {
    expect(
      (await asUser(user, (tx) => tx.query("select id from public.orders")))
        .rows,
    ).toEqual([]);
  }
  expect(
    (
      await asUser(salesA, (tx) =>
        tx.query("select id from public.orders order by id"),
      )
    ).rows,
  ).toEqual([{ id: orderA }, { id: orderB }]);
  for (const user of [viewer, salesA]) {
    await expect(
      asUser(user, (tx) =>
        tx.query(
          "insert into public.payments (order_id, type, amount_idr, paid_at, recorded_by) values ($1, 'deposit', 1, now(), $2)",
          [orderB, user],
        ),
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      asUser(user, (tx) =>
        tx.query(
          "insert into public.notes (order_id, body, author_id) values ($1, 'Sample note', $2)",
          [orderB, user],
        ),
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      asUser(user, (tx) =>
        tx.query(
          "insert into storage.objects (bucket_id, name, owner_id) values ('payment-proofs', $1, $2)",
          [`${orderB}/new.png`, user],
        ),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  }
});
