import Link from "next/link";
import { EmptyPanel } from "@/components/empty-panel";
import { FilterPill, Metric, StatusChip } from "@/components/order-dashboard";
import { PageHeader } from "@/components/page-header";
import { SyncSheetsButton } from "@/components/sync-sheets-button";
import {
  editions,
  filterKey,
  orderDate,
  type Order,
} from "@/lib/order-dashboard";
import { createSupabaseClient } from "@/lib/supabase/server";

export const metadata = { title: "Orders overview" };

const linkClass = "text-accent underline-offset-4 hover:underline";
const colors = [
  { key: "custom", label: "Custom", color: "bg-accent" },
  { key: "production", label: "Production", color: "bg-chart-navy" },
  {
    key: "production_edit",
    label: "Production with edits",
    color: "bg-ok-bar",
  },
] as const;

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ edition?: string | string[] }>;
}) {
  const { edition: selected } = await searchParams;
  const edition =
    filterKey(editions, typeof selected === "string" ? selected : undefined) ??
    "all";
  const client = await createSupabaseClient();
  if (!client) return null;
  const kpiQuery = client.from("v_overview_kpis").select("*");
  let attentionQuery = client
    .from("v_orders_dashboard")
    .select("*")
    .not("attention_priority", "is", null);
  if (edition !== "all") attentionQuery = attentionQuery.eq("edition", edition);

  const [profile, sync, metrics, journey, attention] = await Promise.all([
    client.from("profiles").select("role").maybeSingle(),
    client.rpc("last_sheet_sync"),
    (edition === "all"
      ? kpiQuery.eq("all_editions", true)
      : kpiQuery.eq("edition", edition)
    ).maybeSingle(),
    client.rpc("order_journey", {
      selected_edition: edition === "all" ? null : edition,
    }),
    attentionQuery
      .order("attention_priority")
      .order("order_date", { nullsFirst: false })
      .order("order_id")
      .limit(6)
      .returns<Order[]>(),
  ]);

  const orders = metrics.data ?? {};
  const counts = (journey.data ?? {}) as Record<string, number>;
  const orderCount = Number(orders.pre_orders ?? 0);
  const founders = Number(orders.founder_orders ?? 0);
  const mixTotal = colors.reduce(
    (total, color) => total + (counts[color.key] ?? 0),
    0,
  );
  const filter = edition === "all" ? "" : `edition=${edition}`;
  const cards = [
    {
      number: "01",
      label: "Purchase",
      href: filter ? `/orders?${filter}` : "/orders",
      total: orderCount,
      done: Number(orders.paid_off ?? 0),
      warning: Number(orders.balance_due ?? 0),
      rows: [
        ["Pre-orders", orderCount],
        ["Deposit received", orders.paid ?? 0],
        ["Receipt and welcome sent", counts.welcome ?? 0],
        ["Paid off", orders.paid_off ?? 0],
      ],
    },
    {
      number: "02",
      label: "Custom spec",
      href: "/custom",
      total: founders,
      done: counts.factory ?? 0,
      warning: Number(orders.specs_waiting ?? 0),
      rows: [
        ["Waiting for spec", orders.specs_waiting ?? 0],
        ["Spec filled", counts.filled ?? 0],
        ["Approved by customer", counts.approved ?? 0],
        ["Sent to factory", counts.factory ?? 0],
      ],
    },
    {
      number: "03",
      label: "Delivery",
      href: "/kit",
      total: orderCount,
      done: counts.handed ?? 0,
      warning: 0,
      rows: [
        ["Unit ready", counts.ready ?? 0],
        ["Welcome kit shipped", counts.shipped ?? 0],
        ["Handed over", counts.handed ?? 0],
        ["First ride recorded", counts.first_ride ?? 0],
      ],
    },
  ];
  return (
    <>
      <PageHeader
        eyebrow={`Data as of ${orderDate(sync.data)}`}
        title="Orders overview"
        actions={
          profile.data?.role === "admin" ? <SyncSheetsButton /> : undefined
        }
      />
      <nav aria-label="Order edition" className="flex flex-wrap gap-2">
        {Object.entries(editions).map(([key, label]) => (
          <FilterPill
            key={key}
            active={key === edition}
            href={key === "all" ? "/" : `/?edition=${key}`}
          >
            {label}
          </FilterPill>
        ))}
      </nav>
      {metrics.error || journey.error || attention.error ? (
        <EmptyPanel>
          Order metrics could not be loaded. Refresh the page to try again.
        </EmptyPanel>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Metric
              label="Pre-orders"
              value={orderCount}
              note={
                orders.first_order_date
                  ? `${orderDate(orders.first_order_date)} – ${orderDate(orders.last_order_date)}`
                  : undefined
              }
            />
            <Metric
              label="Paid"
              value={orders.paid ?? 0}
              note={`${orders.refunded ?? 0} refunded · ${orders.balance_due ?? 0} balance due`}
            />
            <Metric
              label="Specs waiting"
              value={`${orders.specs_waiting ?? 0} of ${founders}`}
              variant="attention"
            />
            <Metric
              label="Welcome kits delivered"
              value={
                Number(orders.kits_tracked) > 0 ? orders.kits_delivered : "—"
              }
              variant={
                Number(orders.kits_tracked) > 0 ? undefined : "untracked"
              }
              note={
                Number(orders.kits_tracked) > 0 ? undefined : (
                  <Link href="/kit" className={linkClass}>
                    Start tracking
                  </Link>
                )
              }
            />
          </div>
          <section className="space-y-3">
            <h2 className="text-lg font-medium">Order journey</h2>
            <div className="grid gap-3 lg:grid-cols-3">
              {cards.map((card) => (
                <article
                  key={card.number}
                  className="grid gap-3 rounded-xl border bg-surface p-5"
                >
                  <div className="flex items-baseline justify-between">
                    <h3 className="font-medium">
                      <span className="mr-2 text-text-3">{card.number}</span>
                      {card.label}
                    </h3>
                    <Link
                      href={card.href}
                      className={linkClass}
                      aria-label={`Open ${card.label}`}
                    >
                      Open
                    </Link>
                  </div>
                  <dl className="grid gap-2">
                    {card.rows.map(([label, value]) => (
                      <div key={label} className="flex justify-between gap-2">
                        <dt className="text-text-2">{label}</dt>
                        <dd className="tabular-nums">{value}</dd>
                      </div>
                    ))}
                  </dl>
                  <div
                    className="flex h-1.5 overflow-hidden rounded-full bg-surface-2"
                    aria-label={`${card.done} complete, ${card.warning} need attention out of ${card.total}`}
                    role="img"
                  >
                    <div
                      className="bg-ok-bar"
                      style={{
                        width: `${card.total ? (100 * card.done) / card.total : 0}%`,
                      }}
                    />
                    <div
                      className="bg-accent"
                      style={{
                        width: `${card.total ? (100 * card.warning) / card.total : 0}%`,
                      }}
                    />
                  </div>
                </article>
              ))}
            </div>
          </section>
          <section className="space-y-4 rounded-xl border bg-surface p-5">
            <h2 className="text-lg font-medium">
              Founders Edition color choice
            </h2>
            <div
              className="flex h-2 overflow-hidden rounded-full bg-surface-2"
              aria-hidden="true"
            >
              {colors.map(({ key, color }) => (
                <div
                  key={key}
                  className={color}
                  style={{
                    width: `${mixTotal ? (100 * (counts[key] ?? 0)) / mixTotal : 0}%`,
                  }}
                />
              ))}
            </div>
            <ul className="flex flex-wrap gap-x-5 gap-y-2 text-text-2">
              {colors.map(({ key, color, label }) => (
                <li key={key} className="flex items-center gap-2">
                  <span className={`size-2 rounded-full ${color}`} />
                  {label} {counts[key] ?? 0}
                </li>
              ))}
            </ul>
          </section>
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-medium">Needs attention</h2>
              <Link
                href={`/orders?attention=1${filter ? `&${filter}` : ""}`}
                className={linkClass}
              >
                View all
              </Link>
            </div>
            {attention.data?.length ? (
              <div className="overflow-x-auto rounded-xl border bg-surface">
                <table className="w-full min-w-[650px] text-left">
                  <thead className="border-b border-border-strong text-text-3">
                    <tr>
                      {[
                        "Serial",
                        "Customer",
                        "PIC",
                        "Ordered",
                        "Issue",
                        "Action",
                      ].map((label) => (
                        <th
                          key={label}
                          scope="col"
                          className="px-4 py-3 font-medium"
                        >
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {attention.data.map((order) => (
                      <tr key={order.order_id}>
                        <td className="px-4 py-3">{order.serial ?? "—"}</td>
                        <td className="px-4 py-3">{order.customer_name}</td>
                        <td className="px-4 py-3">{order.pic_name ?? "—"}</td>
                        <td className="whitespace-nowrap px-4 py-3">
                          {orderDate(order.order_date)}
                        </td>
                        <td className="px-4 py-3">
                          <StatusChip tone="warning">
                            {order.attention_priority === 1
                              ? "Balance due"
                              : "Waiting for spec"}
                          </StatusChip>
                        </td>
                        <td className="px-4 py-3">
                          <Link
                            className={linkClass}
                            href={`/orders/${order.order_id}`}
                          >
                            Open
                            <span className="sr-only">
                              {" "}
                              {order.customer_name}
                            </span>
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyPanel>No orders need attention.</EmptyPanel>
            )}
          </section>
        </>
      )}
    </>
  );
}
