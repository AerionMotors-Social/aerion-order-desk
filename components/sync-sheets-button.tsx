"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { syncSheets } from "@/app/(desk)/sync-sheets";

export function SyncSheetsButton() {
  const [message, action, pending] = useActionState(syncSheets, "");
  return (
    <form action={action} className="space-y-2">
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? "Syncing…" : "Sync now"}
      </Button>
      <p aria-live="polite" className="text-xs text-text-2">
        {message}
      </p>
    </form>
  );
}
