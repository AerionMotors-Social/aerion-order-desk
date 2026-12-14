import { EmptyPanel } from "@/components/empty-panel";
import { PageHeader } from "@/components/page-header";

export const metadata = { title: "Welcome kit and handover" };

export default function Page() {
  return (
    <>
      <PageHeader eyebrow="Onboarding" title="Welcome kit and handover" />
      <EmptyPanel>No welcome kits to track yet.</EmptyPanel>
    </>
  );
}
