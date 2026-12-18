import { z } from "zod";
import { hasAllowedEmailDomain } from "@/lib/supabase/config";
import { createSupabaseClient } from "@/lib/supabase/server";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success)
    return new Response(null, { status: 404 });

  const client = await createSupabaseClient();
  if (!client) return new Response(null, { status: 503 });
  const {
    data: { user },
  } = await client.auth.getUser();
  if (
    user?.app_metadata.provider !== "google" ||
    !hasAllowedEmailDomain(user.email, process.env.ALLOWED_EMAIL_DOMAIN)
  ) {
    return new Response(null, { status: 401 });
  }

  const { data } = await client
    .from("cmf_sheet_renders")
    .select("mime_type,image")
    .eq("spec_id", id)
    .maybeSingle();
  if (
    !data ||
    typeof data.image !== "string" ||
    !data.image.startsWith("\\x")
  ) {
    return new Response(null, { status: 404 });
  }

  return new Response(
    Uint8Array.from(Buffer.from(data.image.slice(2), "hex")),
    {
      headers: {
        "Content-Type": data.mime_type,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}
