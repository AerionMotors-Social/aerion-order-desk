"use client";

import { useActionState, useRef } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { Order } from "@/lib/order-dashboard";
import { recordPayment } from "./payment-action";

const selectClass =
  "min-w-0 rounded-lg border border-border-strong bg-surface px-3 py-2";

export function RecordPayment({ orders }: { orders: Order[] }) {
  const attempt = useRef<string | null>(null);
  const [message, action, pending] = useActionState(
    async (previous: string | null, form: FormData) => {
      attempt.current ??= crypto.randomUUID();
      form.set("attempt", attempt.current);
      const result = await recordPayment(previous, form);
      if (result === "Payment recorded.") attempt.current = null;
      return result;
    },
    null,
  );

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button disabled={!orders.length}>Record payment</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Record payment</DialogTitle>
          <DialogDescription>
            Choose an order from the current results.
          </DialogDescription>
        </DialogHeader>
        <form action={action} className="grid gap-4">
          <label className="grid gap-1">
            Order
            <select
              className={selectClass}
              required
              name="order"
              defaultValue=""
            >
              <option value="" disabled>
                Select an order
              </option>
              {orders.map((order) => (
                <option key={order.order_id} value={order.order_id}>
                  {[order.serial, order.customer_name]
                    .filter(Boolean)
                    .join(" · ")}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1">
            Payment type
            <select className={selectClass} required name="kind">
              <option value="deposit">Deposit</option>
              <option value="balance">Balance</option>
              <option value="refund">Refund</option>
            </select>
          </label>
          <label className="grid gap-1">
            Amount (IDR)
            <Input
              required
              name="amount"
              inputMode="numeric"
              pattern="[1-9][0-9]*"
              maxLength={18}
            />
          </label>
          <label className="grid gap-1">
            Payment date
            <Input required name="date" type="date" />
          </label>
          <label className="grid gap-1">
            Proof (optional)
            <Input
              name="proof"
              type="file"
              accept="image/jpeg,image/png,application/pdf"
            />
          </label>
          {message && <p role="status">{message}</p>}
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save payment"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
