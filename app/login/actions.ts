"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createSupabaseClient } from "@/lib/supabase/server";

export async function signInWithGoogle() {
  const client = await createSupabaseClient();
  const origin = (await headers()).get("origin");
  const domain = process.env.ALLOWED_EMAIL_DOMAIN?.trim().toLowerCase();
  if (!client || !origin || !domain) redirect("/login?error=setup");

  const { data, error } = await client.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: new URL("/auth/callback", origin).toString(),
      queryParams: { hd: domain },
    },
  });
  if (error || !data.url) redirect("/login?error=sign-in");
  redirect(data.url);
}

export async function signOut() {
  const client = await createSupabaseClient();
  await client?.auth.signOut({ scope: "local" });
  redirect("/login");
}
