import { EmptyPanel } from "@/components/empty-panel";
import { PageHeader } from "@/components/page-header";
import { SyncSheetsButton } from "@/components/sync-sheets-button";
import { createSupabaseClient } from "@/lib/supabase/server";

export const metadata = { title: "Orders overview" };

const formatter = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeZone: "Asia/Jakarta",
});

export default async function Page() {
  const client = await createSupabaseClient();
  const profile = client
    ? await client.from("profiles").select("role").maybeSingle()
    : null;
  const result = client ? await client.rpc("last_sheet_sync") : null;

  return (
    <>
      <PageHeader
        eyebrow={`Data as of ${result?.data ? formatter.format(new Date(result.data)) : "—"}`}
        title="Orders overview"
        actions={
          profile?.data?.role === "admin" ? <SyncSheetsButton /> : undefined
        }
      />
      <EmptyPanel>Order metrics will appear here.</EmptyPanel>
    </>
  );
}
