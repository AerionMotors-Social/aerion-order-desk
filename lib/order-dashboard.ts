export const editions = {
  all: "All editions",
  founders_edition: "Founders Edition",
  luna_signature: "Luna Signature",
  just_luna: "Just Luna",
};

export const paymentLabels = {
  unknown: "Status missing",
  deposit_paid: "Deposit paid",
  balance_due: "Balance due",
  paid_off: "Paid off",
  refunded: "Refunded",
};

export const statusFilters = { all: "All orders", ...paymentLabels };

export type Order = {
  order_id: string;
  customer_name: string;
  serial: string | null;
  tier: string | null;
  pic_name: string | null;
  order_date: string | null;
  deposit_idr: string | number;
  payment_status: keyof typeof paymentLabels;
  attention_priority: number | null;
};

export function filterKey<T extends string>(
  options: Record<T, string>,
  value?: string,
) {
  return value && Object.hasOwn(options, value) ? (value as T) : undefined;
}

const date = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeZone: "Asia/Jakarta",
});
const rupiah = new Intl.NumberFormat("en-US");

export function orderDate(value?: string | null) {
  return value ? date.format(new Date(value)) : "—";
}

export function tableAmount(value: string | number) {
  return rupiah.format(BigInt(value));
}
