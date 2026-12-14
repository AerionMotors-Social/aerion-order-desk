import {
  colorStatus,
  edition,
  InvalidRow,
  key,
  orderDate,
  paidInMillions,
  paymentStatus,
  phone,
  required,
  rupiah,
  sourceGroup,
  testRide,
  text,
  webUrl,
} from "./normalizers";
import { field, type SheetRow } from "./rows";
import type { customers, orders } from "../../db/schema";

export type Customer = typeof customers.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type OrderReference = Order & { customer: Customer };

export function parseOrder(row: SheetRow, proofFormula: unknown) {
  const issues: string[] = [];
  function optional<T>(normalizer: () => T, fallback: T) {
    try {
      return normalizer();
    } catch (error) {
      if (!(error instanceof InvalidRow)) throw error;
      issues.push(error.message);
      return fallback;
    }
  }
  const cell = (name: string) => field(row, name);
  const serial = required(cell("Serial"), "Serial");
  const date = orderDate(cell("Order Date"));
  const ride = optional(() => testRide(cell("Test Ride")), null);
  const source = cell("Source");
  const color = cell("Color / Variant");
  const note = cell("Note");
  const customer = {
    fullName: required(cell("Customer Name"), "Customer Name"),
    phoneE164: optional(() => phone(cell("Phone")), null),
    email: text(cell("Email")),
    address: text(cell("Address")),
    city: text(cell("City")),
    province: text(cell("Province")),
    postalCode: text(cell("Postal Code")),
    householdMotorcycles: text(cell("Household Motorcycles")),
  };
  const order = {
    serial,
    referralCode: text(cell("Referral Code")),
    orderDate: date,
    edition: edition(serial),
    tier: text(cell("Tier")),
    picName: text(cell("PIC")),
    testRide: ride,
    source: text(source),
    sourceGroup: sourceGroup(source),
    reason: text(cell("Reason for Choosing Luna")),
    customerNotes: text(cell("Customer Notes")),
    colorRaw: text(color),
    colorStatus: colorStatus(color),
    priceIdr: optional(() => rupiah(cell("Price (IDR)")), null),
    paymentStatus: optional(
      () => paymentStatus(cell("Status"), note),
      "unknown",
    ),
    sheetRow: row.number,
    sheetNote: text(note),
  };
  return {
    order,
    customer,
    issues,
    paid: optional(() => paidInMillions(cell("Paid")), 0n),
    proofUrl:
      webUrl(
        typeof proofFormula === "string" ? proofFormula : cell("Payment Proof"),
      ) ?? webUrl(cell("Payment Proof")),
    handoverType: ride === "outside_jakarta" ? "shipment" : "pickup",
  } as const;
}

export type IncomingOrder = ReturnType<typeof parseOrder>;

export type OrderIdentity = {
  fullName: string;
  phoneE164: string | null;
  orderDate: string | null;
};

export function matchOrder(orders: OrderReference[], identity: OrderIdentity) {
  const sameName = (order: OrderReference) =>
    key(order.customer.fullName) === key(identity.fullName);
  const matchesNameDate = (order: OrderReference) =>
    sameName(order) && order.orderDate === identity.orderDate;
  const samePhone = identity.phoneE164
    ? orders.filter((order) => order.customer.phoneE164 === identity.phoneE164)
    : [];
  const qualifiedPhone = identity.orderDate
    ? samePhone.filter(matchesNameDate)
    : samePhone.filter(sameName);
  if (qualifiedPhone.length === 1) return qualifiedPhone[0];
  if (samePhone.length === 1) return samePhone[0];
  const matches = identity.orderDate
    ? orders.filter(matchesNameDate)
    : orders.filter(sameName);
  if (
    matches.length === 1 &&
    (!samePhone.length || samePhone.some((order) => order.id === matches[0].id))
  ) {
    return matches[0];
  }
  if (samePhone.length > 1 || matches.length > 1)
    throw new InvalidRow("Ambiguous order identity");
  return undefined;
}
