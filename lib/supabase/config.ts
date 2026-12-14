export function getSupabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return url && key ? { url, key } : null;
}

export function hasAllowedEmailDomain(
  email: string | undefined,
  domain: string | undefined,
) {
  const expectedDomain = domain?.trim().toLowerCase();
  if (!email || !expectedDomain) return false;

  const parts = email.toLowerCase().split("@");
  return parts.length === 2 && !!parts[0] && parts[1] === expectedDomain;
}
