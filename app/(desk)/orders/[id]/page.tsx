import Link from "next/link";
import { EmptyPanel } from "@/components/empty-panel";
import { PageHeader } from "@/components/page-header";

export const metadata = { title: "Order profile" };

export default function OrderProfilePage() {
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
      <EmptyPanel>
        Select an order from Orders and payments to open its profile.
      </EmptyPanel>
    </>
  );
}
