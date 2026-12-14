import { describe, expect, it } from "vitest";
import { hasAllowedEmailDomain } from "../../lib/supabase/config";

describe("hasAllowedEmailDomain", () => {
  it("matches the configured domain case-insensitively", () => {
    expect(
      hasAllowedEmailDomain("employee@AERIONMOTORS.COM", "aerionmotors.com"),
    ).toBe(true);
  });

  it.each([
    "employee@gmail.com",
    "employee@sub.aerionmotors.com",
    "employee@aerionmotors.com.example.org",
    "employee@example.org@aerionmotors.com",
    "@aerionmotors.com",
    undefined,
  ])("rejects %s", (email) => {
    expect(hasAllowedEmailDomain(email, "aerionmotors.com")).toBe(false);
  });

  it("fails closed when the domain is missing", () => {
    expect(hasAllowedEmailDomain("employee@aerionmotors.com", undefined)).toBe(
      false,
    );
  });
});
