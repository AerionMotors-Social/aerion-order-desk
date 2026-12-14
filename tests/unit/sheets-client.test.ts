import { generateKeyPairSync } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { importConfiguration, readSheets } from "../../lib/import/sheets";

afterEach(() => vi.unstubAllGlobals());

it("signs a read-only service-account request and batches exact source tabs", async () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const configuration = importConfiguration({
    DATABASE_URL: "postgres://synthetic:synthetic@localhost/test",
    GOOGLE_SERVICE_ACCOUNT_EMAIL:
      "test@synthetic-example.iam.gserviceaccount.com",
    GOOGLE_PRIVATE_KEY: privateKey
      .export({ type: "pkcs8", format: "pem" })
      .toString()
      .replaceAll("\n", "\\n"),
    SHEET_PREORDER_ID: "synthetic-preorders",
    SHEET_CMF_ID: "synthetic-cmf",
  });

  const ranges: string[] = [];
  const fetch = vi.fn(async (input: string | URL, options?: RequestInit) => {
    const url = new URL(input);
    if (url.hostname === "oauth2.googleapis.com") {
      expect(options?.method).toBe("POST");
      expect(options?.body).toBeInstanceOf(URLSearchParams);
      const assertion = (options?.body as URLSearchParams).get("assertion")!;
      const [, payload, signature] = assertion.split(".");
      expect(signature).toBeTruthy();
      expect(
        JSON.parse(Buffer.from(payload, "base64url").toString()),
      ).toMatchObject({
        iss: configuration.GOOGLE_SERVICE_ACCOUNT_EMAIL,
        scope: "https://www.googleapis.com/auth/spreadsheets.readonly",
        aud: "https://oauth2.googleapis.com/token",
      });
      return Response.json({ access_token: "synthetic-access-token" });
    }

    expect(url.host).toBe("sheets.googleapis.com");
    expect(url.pathname).toMatch(/\/values:batchGet$/);
    expect(options?.method).toBeUndefined();
    expect(new Headers(options?.headers).get("Authorization")).toBe(
      "Bearer synthetic-access-token",
    );
    const requested = url.searchParams.getAll("ranges");
    ranges.push(...requested);
    return Response.json({
      valueRanges: requested.map((range) => ({ values: [[range]] })),
    });
  });
  vi.stubGlobal("fetch", fetch);

  const source = await readSheets(configuration);
  expect(source.orders).toEqual([["'Data'!A1:AA"]]);
  expect(source.renderFormula).toEqual([["'Custom Order'!D3:D"]]);
  expect(ranges).toEqual(
    expect.arrayContaining([
      "'Founders Edition'!A1:W",
      "'Receipt Log'!A1:G",
      "'Welcome Email Log'!A1:F",
      "'Order Management'!A5:AF",
      "'Production Order'!A1:P30",
      "'Custom Order'!A2:S",
    ]),
  );
  expect(fetch).toHaveBeenCalledTimes(5);
});

it("reports missing configuration names without printing values", () => {
  expect(() => importConfiguration({ DATABASE_URL: "bogus-value" })).toThrow(
    /DATABASE_URL.*GOOGLE_SERVICE_ACCOUNT_EMAIL/,
  );
  expect(() =>
    importConfiguration({ DATABASE_URL: "bogus-value" }),
  ).not.toThrow(/bogus-value/);
});
