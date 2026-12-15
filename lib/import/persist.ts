import { and, eq, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import {
  cmfCatalog,
  communications,
  customers,
  customSpecParts,
  customSpecs,
  fulfilment,
  orders,
  parts,
  payments,
  productionPartColors,
  productionPlan,
} from "../../db/schema";
import { InvalidRow, key, timestamp } from "./normalizers";
import {
  matchOrder,
  type IncomingOrder,
  type OrderReference,
} from "./order-rows";
import type { parseCustom, parseManagement } from "./catalog-rows";

export type ImportDatabase = PgDatabase<PgQueryResultHKT>;
export type ImportTransaction = Parameters<
  Parameters<ImportDatabase["transaction"]>[0]
>[0];
type Lookup = Pick<ImportTransaction, "select" | "insert" | "update">;
export type Mutation = "created" | "updated" | "unchanged";

function equal(a: unknown, b: unknown) {
  if (a instanceof Date && b instanceof Date)
    return a.valueOf() === b.valueOf();
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((item, index) => item === b[index]);
  return a === b;
}

function changed<T extends object>(existing: T, incoming: Partial<T>) {
  return Object.entries(incoming).some(
    ([name, value]) => !equal(existing[name as keyof T], value),
  );
}

export async function orderReferences(db: Lookup): Promise<OrderReference[]> {
  const references = await db
    .select({ order: orders, customer: customers })
    .from(orders)
    .innerJoin(customers, eq(orders.customerId, customers.id));
  return references.map(({ order, customer }) => ({ ...order, customer }));
}

export async function persistOrder(
  db: Lookup,
  references: OrderReference[],
  claimedOrderIds: Set<string>,
  input: IncomingOrder,
): Promise<{
  reference: OrderReference;
  mutation: Mutation;
  issues: string[];
}> {
  const issues = [...input.issues];
  const matched = matchOrder(references, {
    ...input.customer,
    orderDate: input.order.orderDate,
  });
  if (matched && claimedOrderIds.has(matched.id))
    throw new InvalidRow("Multiple input rows matched the same order");

  // Lock the order before reading its ledger, as the payment action does.
  const [locked] = matched
    ? await db
        .select()
        .from(orders)
        .where(eq(orders.id, matched.id))
        .for("update")
    : [];
  const current =
    locked && matched ? { ...locked, customer: matched.customer } : undefined;
  const ledger = current
    ? await db.select().from(payments).where(eq(payments.orderId, current.id))
    : [];

  const knownCustomer =
    current?.customer ??
    (input.customer.phoneE164
      ? (
          await db
            .select()
            .from(customers)
            .where(eq(customers.phoneE164, input.customer.phoneE164))
            .limit(1)
        )[0]
      : undefined);
  let customer = knownCustomer;
  let customerChanged = false;
  const customerValues = {
    ...input.customer,
    // A blank or unreadable sheet phone cannot erase an established order identifier.
    phoneE164: input.customer.phoneE164 ?? knownCustomer?.phoneE164 ?? null,
  };
  if (!customer) {
    [customer] = await db.insert(customers).values(customerValues).returning();
  } else if (changed(customer, customerValues)) {
    [customer] = await db
      .update(customers)
      .set({ ...customerValues, updatedAt: new Date() })
      .where(eq(customers.id, customer.id))
      .returning();
    customerChanged = true;
  }

  const orderValues = {
    ...input.order,
    priceIdr: input.order.priceIdr ?? current?.priceIdr ?? null,
    colorStatus:
      current?.colorStatus === "confirmed" &&
      key(current.colorRaw) === key(input.order.colorRaw)
        ? ("confirmed" as const)
        : input.order.colorStatus,
    paymentStatus:
      current && ledger.some((entry) => entry.recordedBy !== null)
        ? current.paymentStatus
        : current?.paymentStatus === "paid_off" &&
            input.order.paymentStatus !== "refunded"
          ? ("paid_off" as const)
          : input.order.paymentStatus,
    customerId: customer.id,
  };
  let order = current;
  let mutation: Mutation = "unchanged";
  if (!order) {
    const [inserted] = await db.insert(orders).values(orderValues).returning();
    order = { ...inserted, customer };
    mutation = "created";
  } else if (changed(order, orderValues)) {
    const [updated] = await db
      .update(orders)
      .set(orderValues)
      .where(eq(orders.id, order.id))
      .returning();
    order = { ...updated, customer };
    mutation = "updated";
  }

  const [delivery] = await db
    .select()
    .from(fulfilment)
    .where(eq(fulfilment.orderId, order.id))
    .limit(1);
  let childrenChanged = false;
  if (!delivery) {
    await db
      .insert(fulfilment)
      .values({ orderId: order.id, handoverType: input.handoverType });
    childrenChanged = true;
  } else if (
    !delivery.handoverConfirmedAt &&
    !delivery.handedOverAt &&
    delivery.kitStatus === "not_started" &&
    delivery.handoverType !== input.handoverType
  ) {
    await db
      .update(fulfilment)
      .set({ handoverType: input.handoverType })
      .where(eq(fulfilment.orderId, order.id));
    childrenChanged = true;
  }

  const paidAt = timestamp(order.orderDate);
  async function importPayment(type: "deposit" | "refund", amountIdr: bigint) {
    if (amountIdr <= 0n || !order) return false;
    const sheetImportKey = `sheets:${order.id}:${type}`;
    const previous = ledger.find(
      (entry) => entry.sheetImportKey === sheetImportKey,
    );
    const proofUrl = input.proofUrl ?? previous?.proofUrl ?? null;
    if (previous) {
      const values = { amountIdr, paidAt, proofUrl };
      if (!changed(previous, values)) return false;
      await db.update(payments).set(values).where(eq(payments.id, previous.id));
      return true;
    }
    if (
      ledger.some(
        (entry) => entry.type === type && entry.amountIdr === amountIdr,
      )
    )
      return false;
    await db.insert(payments).values({
      orderId: order.id,
      type,
      amountIdr,
      paidAt,
      proofUrl,
      sheetImportKey,
    });
    return true;
  }
  childrenChanged =
    (await importPayment("deposit", input.paid)) || childrenChanged;
  if (input.order.paymentStatus === "refunded") {
    const refundAmount =
      input.paid ||
      ledger
        .filter((entry) => entry.type === "deposit")
        .reduce((total, entry) => total + entry.amountIdr, 0n);
    if (refundAmount === 0n)
      issues.push("Refund noted without a deposit amount");
    childrenChanged =
      (await importPayment("refund", refundAmount)) || childrenChanged;
  }
  if (mutation === "unchanged" && (childrenChanged || customerChanged))
    mutation = "updated";
  return { reference: { ...order, customer }, mutation, issues };
}

export type Catalog = typeof cmfCatalog.$inferSelect;
type Management = NonNullable<ReturnType<typeof parseManagement>>;

export async function persistManagement(db: Lookup, data: Management) {
  const [previousPart] = await db
    .select()
    .from(parts)
    .where(
      and(
        eq(parts.partGroup, data.part.partGroup),
        sql`${parts.side} is not distinct from ${data.part.side}::text`,
      ),
    )
    .limit(1);
  const part = {
    ...data.part,
    bomPartNumbers: [
      ...new Set([
        ...(previousPart?.bomPartNumbers ?? []),
        ...data.part.bomPartNumbers,
      ]),
    ],
    digitalId: data.part.digitalId ?? previousPart?.digitalId ?? null,
  };
  let mutation: Mutation = "unchanged";
  if (!previousPart) {
    await db.insert(parts).values(part);
    mutation = "created";
  } else if (changed(previousPart, part)) {
    await db.update(parts).set(part).where(eq(parts.id, previousPart.id));
    mutation = "updated";
  }
  if (!data.variant) return { catalog: null, mutation };
  const [previousVariant] = await db
    .select()
    .from(cmfCatalog)
    .where(
      and(
        eq(cmfCatalog.code, data.variant.code),
        eq(cmfCatalog.color, data.variant.color),
        eq(cmfCatalog.finish, data.variant.finish),
      ),
    )
    .limit(1);
  const variant = {
    ...data.variant,
    material: previousVariant?.material ?? data.variant.material,
    hexPreview: data.variant.hexPreview ?? previousVariant?.hexPreview ?? null,
    aliases: [
      ...new Set([
        ...(previousVariant?.aliases ?? []),
        ...data.variant.aliases,
      ]),
    ],
  };
  if (!previousVariant) {
    const [catalog] = await db.insert(cmfCatalog).values(variant).returning();
    return { catalog, mutation: "created" as const };
  }
  if (changed(previousVariant, variant)) {
    const [catalog] = await db
      .update(cmfCatalog)
      .set(variant)
      .where(eq(cmfCatalog.id, previousVariant.id))
      .returning();
    return {
      catalog,
      mutation: mutation === "created" ? mutation : ("updated" as const),
    };
  }

  return { catalog: previousVariant, mutation };
}

export async function persistProduction(
  db: Lookup,
  plan: (typeof productionPlan.$inferInsert)[],
) {
  let mutation: Mutation = "unchanged";
  const existing = await db
    .select()
    .from(productionPlan)
    .where(eq(productionPlan.batch, 1));
  for (const incoming of plan) {
    const previous = existing.find(
      (row) => row.modelColor === incoming.modelColor,
    );
    if (!previous) {
      await db.insert(productionPlan).values(incoming);
      mutation = "created";
    } else if (previous.units !== incoming.units) {
      await db
        .update(productionPlan)
        .set({ units: incoming.units })
        .where(
          and(
            eq(productionPlan.batch, incoming.batch),
            eq(productionPlan.modelColor, incoming.modelColor),
          ),
        );
      if (mutation !== "created") mutation = "updated";
    }
  }
  return mutation;
}

export async function persistProductionColor(
  db: Lookup,
  values: typeof productionPartColors.$inferInsert,
) {
  const where = and(
    eq(productionPartColors.batch, values.batch),
    eq(productionPartColors.modelColor, values.modelColor),
    eq(productionPartColors.partGroup, values.partGroup),
  );
  const [previous] = await db
    .select()
    .from(productionPartColors)
    .where(where)
    .limit(1);
  if (!previous) {
    await db.insert(productionPartColors).values(values);
    return "created";
  }
  if (previous.cmfCatalogId === values.cmfCatalogId) return "unchanged";
  await db
    .update(productionPartColors)
    .set({ cmfCatalogId: values.cmfCatalogId })
    .where(where);
  return "updated";
}

export type ResolvedPart = ReturnType<typeof parseCustom>["parts"][number] & {
  cmfCatalogId: string | null;
  cmfCode: string | null;
};

export async function persistCustom(
  db: Lookup,
  orderId: string,
  data: ReturnType<typeof parseCustom>,
  resolvedParts: ResolvedPart[],
): Promise<Mutation> {
  const [currentOrder] = await db
    .select()
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);
  const orderValues = {
    customType: data.type,
    modelUnconfirmed: data.modelUnconfirmed,
  };
  let mutation: Mutation = "unchanged";
  if (changed(currentOrder, orderValues)) {
    await db.update(orders).set(orderValues).where(eq(orders.id, orderId));
    mutation = "updated";
  }
  if (!resolvedParts.some((part) => part.colorRaw)) return mutation;

  const [current] = await db
    .select()
    .from(customSpecs)
    .where(eq(customSpecs.orderId, orderId))
    .orderBy(sql`${customSpecs.version} desc`)
    .limit(1);
  if (
    current &&
    (current.version !== 1 ||
      current.status !== "draft" ||
      !current.sheetManaged)
  )
    return mutation;
  const header = {
    baseModel: data.baseModel,
    accentType: data.accentType,
    renderUrl: data.renderUrl ?? current?.renderUrl ?? null,
  };
  let spec = current;
  if (!spec) {
    [spec] = await db
      .insert(customSpecs)
      .values({ ...header, orderId, version: 1, sheetManaged: true })
      .returning();
    await db
      .insert(customSpecParts)
      .values(resolvedParts.map((part) => ({ ...part, specId: spec.id })));
    return "created";
  }
  if (changed(spec, header)) {
    await db.update(customSpecs).set(header).where(eq(customSpecs.id, spec.id));
    mutation = "updated";
  }
  const existingParts = await db
    .select()
    .from(customSpecParts)
    .where(eq(customSpecParts.specId, spec.id));
  for (const part of resolvedParts) {
    const previous = existingParts.find(
      (candidate) => candidate.partGroup === part.partGroup,
    );
    if (!previous) {
      await db.insert(customSpecParts).values({ ...part, specId: spec.id });
      mutation = "updated";
    } else if (part.colorRaw && changed(previous, part)) {
      await db
        .update(customSpecParts)
        .set(part)
        .where(
          and(
            eq(customSpecParts.specId, spec.id),
            eq(customSpecParts.partGroup, part.partGroup),
          ),
        );
      mutation = "updated";
    }
  }
  return mutation;
}

export async function persistCommunication(
  db: Lookup,
  values: typeof communications.$inferInsert,
) {
  const inserted = await db
    .insert(communications)
    .values(values)
    .onConflictDoNothing()
    .returning({ id: communications.id });
  return inserted.length ? "created" : "unchanged";
}
