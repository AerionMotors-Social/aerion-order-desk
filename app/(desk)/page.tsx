import { EmptyPanel } from "@/components/empty-panel";
import { PageHeader } from "@/components/page-header";

export const metadata = { title: "Orders overview" };

export default function Page() {
  return (
    <>
      <PageHeader eyebrow="Data as of —" title="Orders overview" />
      <EmptyPanel>No orders have been imported yet.</EmptyPanel>
    </>
  );
}
