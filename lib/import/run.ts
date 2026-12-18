import { sql } from "drizzle-orm";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { cmfCatalog, importErrors, importRuns } from "../../db/schema";
import { profiles } from "../../db/auth-schema";
import { parseCustom, parseManagement, parseProduction } from "./catalog-rows";
import {
  cmfAlias,
  InvalidRow,
  key,
  orderDate,
  phone,
  positiveInteger,
  required,
  text,
  timestamp,
} from "./normalizers";
import {
  matchOrder,
  parseOrder,
  type OrderIdentity,
  type OrderReference,
} from "./order-rows";
import {
  orderReferences,
  persistCommunication,
  persistCustom,
  persistManagement,
  persistOrder,
  persistProduction,
  persistProductionColor,
  type ImportDatabase,
  type ImportTransaction,
  type Mutation,
} from "./persist";
import { customParts, field, rows, tabs, type SheetRow } from "./rows";
import { importConfiguration, readSheets, type SheetSource } from "./sheets";

export class ImportInProgress extends Error {}

type ErrorRow = typeof importErrors.$inferInsert;
type Summary = {
  rowsRead: number;
  rowsCreated: number;
  rowsUpdated: number;
  errorCount: number;
};

function rowIssue(error: unknown): string {
  if (error instanceof InvalidRow) return error.message;
  const cause =
    error && typeof error === "object" && "cause" in error
      ? error.cause
      : error;
  const code =
    cause && typeof cause === "object" && "code" in cause
      ? String(cause.code)
      : "";
  if (/^(22|23)[0-9A-Z]{3}$/.test(code))
    return `A PostgreSQL data constraint rejected this row (${code})`;
  throw error;
}

function indexAlias(
  index: Map<string, Set<string>>,
  alias: string,
  id: string,
) {
  if (!alias) return;
  const existing = index.get(alias) ?? new Set<string>();
  existing.add(id);
  index.set(alias, existing);
}

export async function importSheets(
  db: ImportDatabase,
  source: SheetSource,
  startedAt = new Date(),
) {
  return db.transaction(async (tx) => {
    const [gate] = await tx
      .select({
        locked: sql<boolean>`pg_try_advisory_xact_lock(1461748, 3)`,
      })
      .from(sql`(select 1) as import_gate`);
    if (!gate.locked)
      throw new ImportInProgress("A Sheets import is already running");

    const [run] = await tx
      .insert(importRuns)
      .values({ sheet: "Google Sheets", startedAt })
      .returning();
    const summary: Summary = {
      rowsRead: 0,
      rowsCreated: 0,
      rowsUpdated: 0,
      errorCount: 0,
    };
    const issues: ErrorRow[] = [];
    function issue(row: SheetRow, message: string, orderId?: string) {
      issues.push({
        runId: run.id,
        sheet: row.sheet,
        tab: row.tab,
        row: row.number,
        message,
        raw: row.cells,
        orderId,
      });
    }
    function count(mutation: Mutation) {
      if (mutation === "created") summary.rowsCreated++;
      if (mutation === "updated") summary.rowsUpdated++;
    }
    function read(
      tab: (typeof tabs)[keyof typeof tabs],
      values: SheetSource[keyof SheetSource],
      columns: readonly string[],
    ) {
      try {
        const records = rows(values, tab, columns);
        summary.rowsRead += records.length;
        return records;
      } catch (error) {
        issue({ ...tab, number: tab.header, cells: {} }, rowIssue(error));
        return [];
      }
    }
    async function rowWork<T>(
      row: SheetRow,
      action: (nested: ImportTransaction) => Promise<T>,
      orderId?: string,
    ) {
      try {
        return await tx.transaction(action);
      } catch (error) {
        issue(row, rowIssue(error), orderId);
        return undefined;
      }
    }

    const references = await orderReferences(tx);
    const claimedOrderIds = new Set<string>();
    const sourceSerials = new Map<
      string,
      { row: SheetRow; orderId: string }[]
    >();
    const orderRows = read(tabs.orders, source.orders, [
      "Serial",
      "Referral Code",
      "Order Date",
      "Customer Name",
      "Tier",
      "PIC",
      "Test Ride",
      "Color / Variant",
      "Price (IDR)",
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
      "Status",
      "Note",
    ]);
    for (const row of orderRows) {
      const result = await rowWork(row, async (nested) => {
        const input = parseOrder(row, source.proofFormula[row.number - 2]?.[0]);
        return persistOrder(nested, references, claimedOrderIds, input);
      });
      if (!result) continue;
      const existing = references.findIndex(
        (order) => order.id === result.reference.id,
      );
      if (existing === -1) references.push(result.reference);
      else references[existing] = result.reference;
      for (const reference of references) {
        if (reference.customerId === result.reference.customerId)
          reference.customer = result.reference.customer;
      }
      claimedOrderIds.add(result.reference.id);
      const serial = key(result.reference.serial);
      const entries = sourceSerials.get(serial) ?? [];
      entries.push({ row, orderId: result.reference.id });
      sourceSerials.set(serial, entries);
      for (const message of result.issues)
        issue(row, message, result.reference.id);
      count(result.mutation);
    }
    for (const entries of sourceSerials.values()) {
      if (entries.length < 2) continue;
      for (const entry of entries)
        issue(
          entry.row,
          "Serial is shared by more than one order",
          entry.orderId,
        );
    }

    const productionRow = {
      ...tabs.production,
      number: tabs.production.header,
      cells: {},
    };
    const production = await rowWork(productionRow, async (nested) => {
      const { plan } = parseProduction(source.production);
      return {
        models: new Set(plan.map((item) => item.modelColor as string)),
        mutation: await persistProduction(nested, plan),
      };
    });
    if (production) {
      summary.rowsRead++;
      count(production.mutation);
    }

    const catalog = new Map(
      (await tx.select().from(cmfCatalog)).map((entry) => [entry.id, entry]),
    );
    const byPart = new Map<string, Set<string>>();
    const productionMappings = new Map<
      string,
      {
        row: SheetRow;
        partGroup: string;
        modelColor: string;
        catalogId: string;
        priority: number;
        ambiguous: boolean;
      }
    >();
    for (const row of read(tabs.management, source.management, [
      "Order type",
      "Part / CMF group",
      "Side",
      "Color / Finish",
      "CMF code",
      "Models",
    ])) {
      const result = await rowWork(row, async (nested) => {
        const data = parseManagement(row);
        return data
          ? { data, ...(await persistManagement(nested, data)) }
          : null;
      });
      if (!result) continue;
      count(result.mutation);
      if (!result.catalog) continue;
      const entry = result.catalog;
      catalog.set(entry.id, entry);
      const group = result.data.part.partGroup;
      for (const alias of result.data.variant?.aliases ?? []) {
        indexAlias(byPart, `${key(group)}:\u0000${cmfAlias(alias)}`, entry.id);
      }
      for (const modelColor of result.data.models) {
        const mappingKey = `${key(group)}:\u0000${modelColor}`;
        const previous = productionMappings.get(mappingKey);
        if (!previous || result.data.priority > previous.priority) {
          productionMappings.set(mappingKey, {
            row,
            partGroup: group,
            modelColor,
            catalogId: entry.id,
            priority: result.data.priority,
            ambiguous: false,
          });
        } else if (
          result.data.priority === previous.priority &&
          previous.catalogId !== entry.id
        ) {
          previous.ambiguous = true;
        }
      }
    }
    if (production) {
      for (const mapping of productionMappings.values()) {
        if (mapping.ambiguous) {
          issue(
            mapping.row,
            "Production part has conflicting CMF assignments for the same model",
          );
        } else if (production.models.has(mapping.modelColor)) {
          const mutation = await rowWork(mapping.row, (nested) =>
            persistProductionColor(nested, {
              batch: 1,
              partGroup: mapping.partGroup,
              modelColor: mapping.modelColor,
              cmfCatalogId: mapping.catalogId,
            }),
          );
          if (mutation) count(mutation);
        }
      }
    }

    const byAlias = new Map<string, Set<string>>();
    for (const entry of catalog.values()) {
      for (const alias of entry.aliases)
        indexAlias(byAlias, cmfAlias(alias), entry.id);
    }
    const founderReferences = new Map<number, OrderIdentity | null>();
    for (const row of read(tabs.founders, source.founders, [
      "No.",
      "Customer Name",
      "Phone",
      "Order Date",
    ])) {
      try {
        const number = positiveInteger(
          field(row, "No."),
          "Founders Edition No.",
        );
        const fullName = required(
          field(row, "Customer Name"),
          "Founders Edition Customer Name",
        );
        let phoneE164: string | null = null;
        try {
          phoneE164 = phone(field(row, "Phone"));
        } catch (error) {
          issue(row, rowIssue(error));
        }
        const dateCell = field(row, "Order Date");
        const date = text(dateCell) ? orderDate(dateCell) : null;
        if (founderReferences.has(number)) {
          issue(row, "Duplicate Founders Edition No.");
          founderReferences.set(number, null);
        } else {
          founderReferences.set(number, {
            fullName,
            phoneE164,
            orderDate: date,
          });
        }
      } catch (error) {
        issue(row, rowIssue(error));
      }
    }

    const linkedFounderOrders = references.filter(
      (order) => order.edition === "founders_edition",
    );
    const customRows = read(tabs.custom, source.custom, [
      "PO No",
      "Customer Name",
      "Image Visualization",
      "Custom or Production",
      "Accent Custom or Production",
      ...customParts,
      "Production model",
      "Match status",
    ]);
    const linkedCustom = new Set<string>();
    for (const row of customRows) {
      let activeOrderId: string | undefined;
      try {
        const data = parseCustom(
          row,
          source.renderFormula[row.number - 3]?.[0],
        );
        const identity = founderReferences.get(data.po);
        if (!identity)
          throw new InvalidRow(
            "PO No did not resolve on the Founders Edition tab",
          );
        const order = matchOrder(linkedFounderOrders, identity);
        if (!order)
          throw new InvalidRow(
            "Founders Edition reference did not resolve to an order",
          );
        activeOrderId = order.id;
        if (linkedCustom.has(order.id))
          throw new InvalidRow("Multiple custom rows matched the same order");
        if (
          data.customerName &&
          key(data.customerName) !== key(identity.fullName)
        ) {
          issue(
            row,
            "Custom Order customer name differs from the Founders Edition reference",
            order.id,
          );
        }
        const parts = data.parts.map((part) => {
          const alias = cmfAlias(part.colorRaw);
          const local = byPart.get(`${key(part.partGroup)}:\u0000${alias}`);
          const candidates = local ?? byAlias.get(alias);
          const catalogId =
            candidates?.size === 1 ? [...candidates][0] : undefined;
          const variant = catalogId ? catalog.get(catalogId) : undefined;
          return {
            ...part,
            cmfCatalogId: variant?.id ?? null,
            cmfCode: variant?.code ?? null,
          };
        });
        const unmatched = parts
          .filter((part) => part.colorRaw && !part.cmfCatalogId)
          .map((part) => part.partGroup);
        if (unmatched.length)
          issue(
            row,
            `CMF not in catalog or ambiguous for: ${unmatched.join(", ")}`,
            order.id,
          );
        const mutation = await rowWork(
          row,
          async (nested) => {
            if (
              data.customerName &&
              key(data.customerName) === key(identity.fullName)
            ) {
              await nested.execute(sql`
                insert into private.cmf_image_sources (po, order_id, customer_key)
                values (${data.po}, ${order.id}, ${key(identity.fullName)})
                on conflict do nothing
              `);
            }
            return persistCustom(nested, order.id, data, parts);
          },
          order.id,
        );
        if (mutation) {
          count(mutation);
          linkedCustom.add(order.id);
        }
      } catch (error) {
        issue(row, rowIssue(error), activeOrderId);
      }
    }

    const profileRows = await tx
      .select({ id: profiles.id, name: profiles.displayName })
      .from(profiles);
    const communicationSources = [
      { tab: tabs.receipts, values: source.receipts, kind: "receipt" as const },
      {
        tab: tabs.welcomes,
        values: source.welcomes,
        kind: "welcome_email" as const,
      },
    ];
    for (const { tab, values, kind } of communicationSources) {
      const candidates = [];
      for (const row of read(tab, values, [
        "Serial",
        "Customer Name",
        "Sent at",
      ])) {
        try {
          const serial = key(required(field(row, "Serial"), "Serial"));
          const name = key(
            required(field(row, "Customer Name"), "Customer Name"),
          );
          const matches: OrderReference[] = references.filter(
            (order) =>
              key(order.serial) === serial &&
              key(order.customer.fullName) === name,
          );
          if (!matches.length) continue; // Receipt and welcome tabs contain intentional test rows.
          if (matches.length > 1)
            throw new InvalidRow("Communication matches more than one order");
          const sender = text(field(row, "Sent by"));
          const staff = sender
            ? profileRows.filter((profile) => key(profile.name) === key(sender))
            : [];
          candidates.push({
            row,
            orderId: matches[0].id,
            sentAt: timestamp(field(row, "Sent at")),
            sentBy: staff.length === 1 ? staff[0].id : null,
            sentByLabel: sender,
            result: text(field(row, "Result")),
          });
        } catch (error) {
          issue(row, rowIssue(error));
        }
      }
      candidates.sort(
        (a, b) =>
          a.sentAt.getTime() - b.sentAt.getTime() ||
          a.row.number - b.row.number,
      );
      for (const { row, ...candidate } of candidates) {
        const mutation = await rowWork(
          row,
          (nested) => persistCommunication(nested, { ...candidate, kind }),
          candidate.orderId,
        );
        if (mutation) count(mutation);
      }
    }

    summary.errorCount = issues.length;
    for (let start = 0; start < issues.length; start += 200) {
      await tx.insert(importErrors).values(issues.slice(start, start + 200));
    }
    await tx
      .update(importRuns)
      .set({ ...summary, finishedAt: new Date() })
      .where(sql`${importRuns.id} = ${run.id}`);
    return { runId: run.id, ...summary };
  });
}

export async function runSheetsImport() {
  const startedAt = new Date();
  const config = importConfiguration();
  const connection = postgres(config.DATABASE_URL, {
    max: 1,
    prepare: false,
    connect_timeout: 10,
  });
  const database = drizzle(connection);
  try {
    return await importSheets(database, await readSheets(config), startedAt);
  } catch (error) {
    if (!(error instanceof ImportInProgress)) {
      // A failed run must remain visible without recording SQL, credentials or response bodies.
      try {
        await database.transaction(async (tx) => {
          const failedAt = new Date();
          const [run] = await tx
            .insert(importRuns)
            .values({
              sheet: "Google Sheets",
              startedAt,
              finishedAt: failedAt,
              failedAt,
              errorCount: 1,
            })
            .returning();
          await tx.insert(importErrors).values({
            runId: run.id,
            sheet: "Google Sheets",
            tab: "Sync",
            message:
              "Import did not complete. Verify source access and database connectivity.",
          });
        });
      } catch {
        // The original failure is more useful when the database itself is unavailable.
      }
    }
    throw error;
  } finally {
    await connection.end({ timeout: 5 });
  }
}
