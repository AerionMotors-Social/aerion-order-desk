import { EmptyPanel } from "@/components/empty-panel";
import { PageHeader } from "@/components/page-header";

export const metadata = { title: "CMF demand" };

export default function Page() {
  return (
    <>
      <PageHeader eyebrow="Production" title="CMF demand" />
      <EmptyPanel>No production plan or CMF demand to show.</EmptyPanel>
    </>
  );
}
