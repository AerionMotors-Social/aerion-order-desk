import { EmptyPanel } from "@/components/empty-panel";
import { PageHeader } from "@/components/page-header";

export const metadata = { title: "Orders and payments" };

export default function Page() {
  return (
    <>
      <PageHeader eyebrow="Purchase" title="Orders and payments" />
      <EmptyPanel>No orders or payments to show.</EmptyPanel>
    </>
  );
}
