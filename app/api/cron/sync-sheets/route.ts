import { isCronAuthorized } from "@/lib/import/cron-auth";
import { ImportInProgress, runSheetsImport } from "@/lib/import/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(request: Request) {
  if (
    !isCronAuthorized(
      request.headers.get("authorization"),
      process.env.CRON_SECRET,
    )
  ) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    return Response.json(await runSheetsImport());
  } catch (error) {
    if (error instanceof ImportInProgress) {
      return Response.json(
        { error: "Import already running" },
        { status: 409 },
      );
    }
    console.error("Google Sheets import failed");
    return Response.json(
      { error: "Google Sheets import failed" },
      { status: 500 },
    );
  }
}

// Vercel Cron invokes a scheduled path with GET.
export const GET = POST;
