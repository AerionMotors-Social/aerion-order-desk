import { EmptyPanel } from "@/components/empty-panel";
import { PageHeader } from "@/components/page-header";

export const metadata = { title: "Custom order tracker" };

export default function Page() {
  return (
    <>
      <PageHeader eyebrow="Onboarding" title="Custom order tracker" />
      <EmptyPanel>No custom orders to show.</EmptyPanel>
    </>
  );
}
