import Link from "next/link";
import { z } from "zod";
import { EmptyPanel } from "@/components/empty-panel";
import { PageHeader } from "@/components/page-header";
import { StatusChip } from "@/components/order-dashboard";
import {
  type Order,
  orderDate,
  paymentLabels,
  tableAmount,
} from "@/lib/order-dashboard";
import { createSupabaseClient } from "@/lib/supabase/server";

export const metadata = { title: "Order profile" };

export default async function OrderProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const client = await createSupabaseClient();
  const order =
    client && z.uuid().safeParse(id).success
      ? await client
          .from("v_orders_dashboard")
          .select("*")
          .eq("order_id", id)
          .maybeSingle<Order>()
      : null;

  return (
    <>
      <PageHeader
        eyebrow="Order details"
        title="Order profile"
        actions={
          <Link
            className="text-accent underline-offset-4 hover:underline"
            href="/orders"
          >
            All orders
          </Link>
        }
      />
      {order?.data ? (
        <section className="space-y-4 rounded-xl border bg-surface p-5">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-lg font-medium">{order.data.customer_name}</h2>
            <StatusChip>{paymentLabels[order.data.payment_status]}</StatusChip>
          </div>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <div>
              <dt className="eyebrow">Serial</dt>
              <dd>{order.data.serial ?? "—"}</dd>
            </div>
            <div>
              <dt className="eyebrow">Tier</dt>
              <dd>{order.data.tier ?? "—"}</dd>
            </div>
            <div>
              <dt className="eyebrow">PIC</dt>
              <dd>{order.data.pic_name ?? "—"}</dd>
            </div>
            <div>
              <dt className="eyebrow">Ordered</dt>
              <dd>{orderDate(order.data.order_date)}</dd>
            </div>
            <div>
              <dt className="eyebrow">Deposit (IDR)</dt>
              <dd>{tableAmount(order.data.deposit_idr)}</dd>
            </div>
          </dl>
        </section>
      ) : (
        <EmptyPanel>
          {order
            ? "This order is unavailable."
            : "Select an order from Orders and payments to open its profile."}
        </EmptyPanel>
      )}
    </>
  );
}
