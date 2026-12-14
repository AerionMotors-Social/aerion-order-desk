import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/page-header";
import { Wordmark } from "@/components/wordmark";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { signInWithGoogle } from "./actions";

const messages: Record<string, string> = {
  domain: "Use your Aerion Motors Google account.",
  "sign-in": "Google sign-in did not complete. Try again.",
  setup: "Google sign-in is unavailable until Supabase is configured.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const configured = Boolean(
    getSupabaseConfig() && process.env.ALLOWED_EMAIL_DOMAIN?.trim(),
  );
  const message = !configured
    ? messages.setup
    : error
      ? messages[error]
      : undefined;

  return (
    <main className="grid min-h-screen place-items-center p-5">
      <Card className="w-full max-w-[440px] gap-8 p-6 sm:p-8">
        <CardHeader className="p-0">
          <Wordmark />
        </CardHeader>
        <CardContent className="space-y-6 p-0">
          <PageHeader eyebrow="Aerion Motors team" title="Sign in" />
          {message && (
            <p
              role="status"
              className="rounded-sm bg-warn-bg p-3 text-warn-text"
            >
              {message}
            </p>
          )}
          <form action={signInWithGoogle}>
            <Button className="w-full" type="submit" disabled={!configured}>
              Continue with Google
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
