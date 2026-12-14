"use server";

import { revalidatePath } from "next/cache";
import { ImportInProgress, runSheetsImport } from "@/lib/import/run";
import { hasAllowedEmailDomain } from "@/lib/supabase/config";
import { createSupabaseClient } from "@/lib/supabase/server";

export async function syncSheets() {
  const client = await createSupabaseClient();
  if (!client) return "Sign in as an admin to sync.";

  const { data } = await client.auth.getUser();
  if (
    data.user?.app_metadata.provider !== "google" ||
    !hasAllowedEmailDomain(data.user.email, process.env.ALLOWED_EMAIL_DOMAIN)
  )
    return "Sign in as an admin to sync.";

  const { data: profile } = await client
    .from("profiles")
    .select("role")
    .eq("id", data.user.id)
    .single();
  if (profile?.role !== "admin") return "Only admins can sync the sheets.";

  try {
    const result = await runSheetsImport();
    revalidatePath("/", "layout");
    return `Sync complete. ${result.rowsCreated} created, ${result.rowsUpdated} updated, ${result.errorCount} issues.`;
  } catch (error) {
    if (error instanceof ImportInProgress)
      return "An import is already running.";
    console.error("Admin Google Sheets import failed");
    return "Sync failed. Check the importer configuration and try again.";
  }
}
