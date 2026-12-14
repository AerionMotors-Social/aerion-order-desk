import { NextResponse, type NextRequest } from "next/server";
import { hasAllowedEmailDomain } from "@/lib/supabase/config";
import { createSupabaseClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const client = await createSupabaseClient();

  if (!code || !client)
    return NextResponse.redirect(new URL("/login?error=sign-in", origin));

  const { data, error } = await client.auth.exchangeCodeForSession(code);
  if (error)
    return NextResponse.redirect(new URL("/login?error=sign-in", origin));

  if (
    data.user?.app_metadata.provider !== "google" ||
    !hasAllowedEmailDomain(data.user.email, process.env.ALLOWED_EMAIL_DOMAIN)
  ) {
    await client.auth.signOut({ scope: "local" });
    return NextResponse.redirect(new URL("/login?error=domain", origin));
  }

  return NextResponse.redirect(new URL("/", origin));
}
