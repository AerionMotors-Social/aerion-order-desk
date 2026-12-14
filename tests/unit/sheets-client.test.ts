import { generateKeyPairSync } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { importConfiguration, readSheets } from "../../lib/import/sheets";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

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

it("uses local gcloud to mint a scoped, short-lived service-account token without a JSON key", async () => {
  const dir = await mkdtemp(join(tmpdir(), "aerion-fake-gcloud-"));
  try {
    await writeFile(
      join(dir, "gcloud"),
      "#!/bin/sh\n[ \"$*\" = 'auth print-access-token --quiet' ] || exit 1\nprintf 'synthetic-user-token\\n'\n",
      { mode: 0o700 },
    );
    vi.stubEnv("PATH", [dir, process.env.PATH].join(delimiter));

    const configuration = importConfiguration({
      DATABASE_URL: "postgres://synthetic:synthetic@localhost/test",
      GOOGLE_SERVICE_ACCOUNT_EMAIL:
        "test@synthetic-example.iam.gserviceaccount.com",
      GOOGLE_SHEETS_AUTH_MODE: "impersonation",
      SHEET_PREORDER_ID: "synthetic-preorders",
      SHEET_CMF_ID: "synthetic-cmf",
    });

    const fetch = vi.fn(async (input: URL | string, options?: RequestInit) => {
      const url = new URL(input);
      const authorization = new Headers(options?.headers).get("Authorization");
      if (url.host === "iamcredentials.googleapis.com") {
        expect(url.pathname).toBe(
          "/v1/projects/-/serviceAccounts/test%40synthetic-example.iam.gserviceaccount.com:generateAccessToken",
        );
        expect(authorization).toBe("Bearer synthetic-user-token");
        expect(JSON.parse(String(options?.body))).toEqual({
          scope: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
          lifetime: "900s",
        });
        return Response.json({ accessToken: "synthetic-scoped-token" });
      }
      expect(url.host).toBe("sheets.googleapis.com");
      expect(authorization).toBe("Bearer synthetic-scoped-token");
      return Response.json({
        valueRanges: url.searchParams
          .getAll("ranges")
          .map(() => ({ values: [] })),
      });
    });
    vi.stubGlobal("fetch", fetch);
    await expect(readSheets(configuration)).resolves.toMatchObject({
      orders: [],
      custom: [],
    });
    expect(fetch).toHaveBeenCalledTimes(5);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
