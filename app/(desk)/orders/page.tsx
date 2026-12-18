import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { EmptyPanel } from "@/components/empty-panel";
import { FilterPill, Metric, StatusChip } from "@/components/order-dashboard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createSupabaseClient } from "@/lib/supabase/server";
import {
  editions,
  filterKey,
  orderDate,
  paymentLabels,
  statusFilters,
  tableAmount,
  type Order,
} from "@/lib/order-dashboard";
import { RecordPayment } from "./record-payment";

export const metadata = { title: "Orders and payments" };

const pageSize = 20;
const statuses = Object.keys(paymentLabels) as Array<
  keyof typeof paymentLabels
>;

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const term = q
    .replace(/[^\p{L}\p{M}\p{N}\s’'@+-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const status =
    filterKey(
      statusFilters,
      typeof params.status === "string" ? params.status : undefined,
    ) ?? "all";
  const edition =
    filterKey(
      editions,
      typeof params.edition === "string" ? params.edition : undefined,
    ) ?? "all";
  const attention = params.attention === "1";
  const requestedPage =
    typeof params.page === "string" ? Number(params.page) : 1;
  const page =
    Number.isSafeInteger(requestedPage) && requestedPage > 0
      ? Math.min(100000, requestedPage)
      : 1;
  const client = await createSupabaseClient();
  if (!client) return null;

  function base() {
    let query = client!
      .from("v_orders_dashboard")
      .select("*", { count: "exact" });
    if (term)
      query = query.or(`customer_name.ilike.*${term}*,serial.ilike.*${term}*`);
    if (edition !== "all") query = query.eq("edition", edition);
    if (attention) query = query.not("attention_priority", "is", null);
    return query;
  }

  const rows = status === "all" ? base() : base().eq("payment_status", status);
  const [results, profile, ...counts] = await Promise.all([
    (attention
      ? rows
          .order("attention_priority")
          .order("order_date", { nullsFirst: false })
      : rows.order("order_date", { ascending: false, nullsFirst: false })
    )
      .order("order_id")
      .range((page - 1) * pageSize, page * pageSize - 1)
      .returns<Order[]>(),
    client.from("profiles").select("role,display_name").maybeSingle(),
    ...statuses.map((value) => {
      let query = client
        .from("v_orders_dashboard")
        .select("order_id", { count: "exact", head: true })
        .eq("payment_status", value);
      if (term)
        query = query.or(
          `customer_name.ilike.*${term}*,serial.ilike.*${term}*`,
        );
      if (edition !== "all") query = query.eq("edition", edition);
      if (attention) query = query.not("attention_priority", "is", null);
      return query;
    }),
  ]);

  function href(nextStatus: keyof typeof statusFilters, nextPage = 1) {
    const next = new URLSearchParams();
    if (q) next.set("q", q);
    if (edition !== "all") next.set("edition", edition);
    if (attention) next.set("attention", "1");
    if (nextStatus !== "all") next.set("status", nextStatus);
    if (nextPage > 1) next.set("page", String(nextPage));
    return next.size ? `/orders?${next}` : "/orders";
  }

  const count = Object.fromEntries(
    statuses.map((value, index) => [value, counts[index].count ?? 0]),
  ) as Record<keyof typeof paymentLabels, number>;
  const total = Object.values(count).reduce((sum, value) => sum + value, 0);
  const lastPage = Math.max(1, Math.ceil((results.count ?? 0) / pageSize));
  const orders = results.data ?? [];
  const failed = results.error || counts.some((result) => result.error);
  const payableOrders =
    profile.data?.role === "admin"
      ? orders
      : orders.filter(
          (order) =>
            profile.data?.role === "sales" &&
            order.pic_name === profile.data.display_name,
        );

  return (
    <>
      <PageHeader eyebrow="Purchase" title="Orders and payments" />
      <div className="flex flex-wrap items-end gap-3">
        <form
          action="/orders"
          className="flex min-w-0 flex-wrap items-end gap-2"
        >
          <label className="grid gap-2">
            <span className="sr-only">Search by name or serial</span>
            <Input
              name="q"
              defaultValue={q}
              placeholder="Search by name or serial"
              maxLength={100}
            />
          </label>
          {status !== "all" && (
            <input type="hidden" name="status" value={status} />
          )}
          {edition !== "all" && (
            <input type="hidden" name="edition" value={edition} />
          )}
          {attention && <input type="hidden" name="attention" value="1" />}
          <Button variant="outline" type="submit">
            Search
          </Button>
        </form>
        {payableOrders.length > 0 && <RecordPayment orders={payableOrders} />}
      </div>
      {attention && (
        <p className="text-text-2">
          Needs attention{" "}
          <Link href="/orders" className="ml-2 text-accent">
            Clear filter
          </Link>
        </p>
      )}
      {failed ? (
        <EmptyPanel>
          Orders could not be loaded. Refresh the page to try again.
        </EmptyPanel>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Metric label="Pre-orders" value={total} />
            <Metric
              label="Paid"
              value={count.deposit_paid + count.balance_due + count.paid_off}
            />
            <Metric
              label="Balance due"
              value={count.balance_due}
              variant="attention"
            />
            <Metric label="Status missing" value={count.unknown} />
            <Metric label="Refunded" value={count.refunded} />
          </div>
          <nav aria-label="Payment status" className="flex flex-wrap gap-2">
            {Object.entries(statusFilters).map(([key, label]) => {
              const value = key as keyof typeof statusFilters;
              return (
                <FilterPill
                  key={value}
                  href={href(value)}
                  active={status === value}
                >
                  {label}{" "}
                  <span className="ml-2 tabular-nums text-text-3">
                    {value === "all" ? total : count[value]}
                  </span>
                </FilterPill>
              );
            })}
          </nav>
          {orders.length ? (
            <div className="overflow-x-auto rounded-xl border bg-surface">
              <table className="w-full min-w-[760px] text-left">
                <thead className="border-b border-border-strong text-text-3">
                  <tr>
                    {[
                      "Serial",
                      "Customer",
                      "Tier",
                      "PIC",
                      "Ordered",
                      "Deposit (IDR)",
                      "Status",
                    ].map((cell) => (
                      <th
                        key={cell}
                        scope="col"
                        className={`whitespace-nowrap px-4 py-3 font-medium ${cell === "Deposit (IDR)" ? "text-right" : ""}`}
                      >
                        {cell}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {orders.map((order) => (
                    <tr key={order.order_id}>
                      <td className="px-4 py-3">{order.serial ?? "—"}</td>
                      <td className="px-4 py-3">
                        <Link
                          className="text-accent hover:underline"
                          href={`/orders/${order.order_id}`}
                        >
                          {order.customer_name}
                        </Link>
                      </td>
                      <td className="px-4 py-3">{order.tier ?? "—"}</td>
                      <td className="px-4 py-3">{order.pic_name ?? "—"}</td>
                      <td className="whitespace-nowrap px-4 py-3">
                        {orderDate(order.order_date)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {tableAmount(order.deposit_idr)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusChip
                          tone={
                            order.payment_status === "balance_due"
                              ? "warning"
                              : order.payment_status === "paid_off"
                                ? "paid"
                                : undefined
                          }
                        >
                          {paymentLabels[order.payment_status]}
                        </StatusChip>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyPanel>No orders match these filters.</EmptyPanel>
          )}
          {(lastPage > 1 || page > 1) && (
            <nav
              aria-label="Order pages"
              className="flex flex-wrap items-center justify-end gap-3"
            >
              {page > 1 && (
                <FilterPill
                  href={href(status, Math.min(page - 1, lastPage))}
                  active={false}
                >
                  Previous
                </FilterPill>
              )}
              <span className="text-text-2">
                Page {page} of {lastPage}
              </span>
              {page < lastPage && (
                <FilterPill href={href(status, page + 1)} active={false}>
                  Next
                </FilterPill>
              )}
            </nav>
          )}
        </>
      )}
    </>
  );
}
