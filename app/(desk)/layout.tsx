import { redirect } from "next/navigation";
import { Sidebar } from "@/components/sidebar";
import { Button } from "@/components/ui/button";
import { signOut } from "@/app/login/actions";
import { hasAllowedEmailDomain } from "@/lib/supabase/config";
import { createSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function DeskLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const client = await createSupabaseClient();
  if (!client) redirect("/login?error=setup");

  const { data } = await client.auth.getUser();
  if (!data.user) redirect("/login");
  if (
    data.user.app_metadata.provider !== "google" ||
    !hasAllowedEmailDomain(data.user.email, process.env.ALLOWED_EMAIL_DOMAIN)
  ) {
    redirect("/login?error=domain");
  }

  const { data: lastSync } = await client.rpc("last_sheet_sync");
  const formattedSync = lastSync
    ? new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Jakarta",
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(lastSync))
    : undefined;

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:bg-bg focus:p-3"
      >
        Skip to content
      </a>
      <Sidebar lastSync={formattedSync} />
      <main
        id="content"
        className="flex w-full max-w-[1180px] min-w-0 flex-col gap-8 px-5 py-8 sm:px-8 lg:px-12 lg:py-10"
      >
        {children}
        <form action={signOut} className="mt-auto self-end">
          <Button type="submit" variant="ghost">
            Sign out
          </Button>
        </form>
      </main>
    </div>
  );
}
