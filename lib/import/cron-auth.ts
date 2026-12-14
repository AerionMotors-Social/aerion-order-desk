import { timingSafeEqual } from "node:crypto";

export function isCronAuthorized(
  header: string | null,
  secret: string | undefined,
) {
  if (!secret || !header) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const provided = Buffer.from(header);
  return (
    provided.length === expected.length && timingSafeEqual(provided, expected)
  );
}
