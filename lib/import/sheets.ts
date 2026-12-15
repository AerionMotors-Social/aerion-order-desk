import { execFile } from "node:child_process";
import { createSign } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import type { Cell } from "./normalizers";

export type Values = Cell[][];
export type SheetSource = {
  orders: Values;
  founders: Values;
  receipts: Values;
  welcomes: Values;
  management: Values;
  production: Values;
  custom: Values;
  proofFormula: Values;
  renderFormula: Values;
};

export const tokenUrl = "https://oauth2.googleapis.com/token";
const sheetsUrl = "https://sheets.googleapis.com/v4/spreadsheets";
export const scope = "https://www.googleapis.com/auth/spreadsheets.readonly";
const runGcloud = promisify(execFile);
const commonConfiguration = {
  DATABASE_URL: z.string().regex(/^postgres(?:ql)?:\/\//),
  SHEET_PREORDER_ID: z.string().regex(/^[\w-]+$/),
  SHEET_CMF_ID: z.string().regex(/^[\w-]+$/),
};
const configSchema = z.discriminatedUnion("GOOGLE_SHEETS_AUTH_MODE", [
  z.object({
    ...commonConfiguration,
    GOOGLE_SHEETS_AUTH_MODE: z.literal("key"),
    GOOGLE_SERVICE_ACCOUNT_EMAIL: z.string().email(),
    GOOGLE_PRIVATE_KEY: z.string().trim().min(1),
  }),
  z.object({
    ...commonConfiguration,
    GOOGLE_SHEETS_AUTH_MODE: z.literal("impersonation"),
    GOOGLE_SERVICE_ACCOUNT_EMAIL: z.string().email(),
  }),
  z.object({
    ...commonConfiguration,
    GOOGLE_SHEETS_AUTH_MODE: z.literal("oauth"),
    GOOGLE_SHEETS_OAUTH_CLIENT_ID: z.string().trim().min(1),
    GOOGLE_SHEETS_OAUTH_CLIENT_SECRET: z.string().trim().min(1),
    GOOGLE_SHEETS_OAUTH_REFRESH_TOKEN: z.string().trim().min(1),
  }),
]);

export class SheetsAuthenticationError extends Error {}

export function importConfiguration(
  env: Record<string, string | undefined> = process.env,
) {
  const config = configSchema.safeParse({
    ...env,
    GOOGLE_SHEETS_AUTH_MODE: env.GOOGLE_SHEETS_AUTH_MODE || "key",
  });
  if (!config.success) {
    const fields = config.error.issues
      .map((issue) => issue.path.join("."))
      .join(", ");
    throw new Error(
      `Missing or invalid Sheets import configuration: ${fields}`,
    );
  }
  return config.data;
}

type Configuration = ReturnType<typeof importConfiguration>;

function encode(value: object) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

async function tokenFromKey(
  config: Extract<Configuration, { GOOGLE_SHEETS_AUTH_MODE: "key" }>,
) {
  const issuedAt = Math.floor(Date.now() / 1000);
  const claims = encode({
    iss: config.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    scope,
    aud: tokenUrl,
    iat: issuedAt,
    exp: issuedAt + 3600,
  });
  const payload = `${encode({ alg: "RS256", typ: "JWT" })}.${claims}`;
  const privateKey = config.GOOGLE_PRIVATE_KEY.replaceAll("\\n", "\n").trim();
  const signature = createSign("RSA-SHA256")
    .update(payload)
    .sign(privateKey, "base64url");
  const response = await fetch(tokenUrl, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${payload}.${signature}`,
    }),
    signal: AbortSignal.timeout(15000),
    cache: "no-store",
  });
  if (!response.ok)
    throw new SheetsAuthenticationError(
      `Google service-account authentication failed (HTTP ${response.status})`,
    );
  return z.object({ access_token: z.string() }).parse(await response.json())
    .access_token;
}

async function tokenFromImpersonation(email: string) {
  let sourceToken: string;
  try {
    const result = await runGcloud(
      "gcloud",
      ["auth", "print-access-token", "--quiet"],
      {
        timeout: 20000,
        maxBuffer: 32768,
      },
    );
    sourceToken = result.stdout.trim();
    if (!sourceToken) throw new Error("Empty access token");
  } catch {
    throw new SheetsAuthenticationError(
      "Could not authenticate with gcloud. Sign in with the Google Cloud CLI.",
    );
  }

  const target = encodeURIComponent(email);
  const url = `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${target}:generateAccessToken`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${sourceToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ scope: [scope], lifetime: "900s" }),
    signal: AbortSignal.timeout(15000),
    cache: "no-store",
  });
  if (!response.ok) {
    throw new SheetsAuthenticationError(
      `Google service-account impersonation failed (HTTP ${response.status}). Check the IAM Service Account Credentials API and Token Creator access on this service account.`,
    );
  }
  return z
    .object({ accessToken: z.string().min(1) })
    .parse(await response.json()).accessToken;
}

async function getAccessToken(config: Configuration) {
  if (config.GOOGLE_SHEETS_AUTH_MODE === "key") return tokenFromKey(config);
  if (config.GOOGLE_SHEETS_AUTH_MODE === "impersonation") {
    return tokenFromImpersonation(config.GOOGLE_SERVICE_ACCOUNT_EMAIL);
  }

  const response = await fetch(tokenUrl, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: config.GOOGLE_SHEETS_OAUTH_CLIENT_ID,
      client_secret: config.GOOGLE_SHEETS_OAUTH_CLIENT_SECRET,
      refresh_token: config.GOOGLE_SHEETS_OAUTH_REFRESH_TOKEN,
    }),
    signal: AbortSignal.timeout(15000),
    cache: "no-store",
  }).catch(() => {
    throw new SheetsAuthenticationError("Could not reach Google OAuth.");
  });
  if (!response.ok) {
    throw new SheetsAuthenticationError(
      `Google OAuth refresh failed (HTTP ${response.status}). Check the credentials and reconnect Sheets if consent expired.`,
    );
  }
  const result = z
    .object({ access_token: z.string().min(1) })
    .safeParse(await response.json().catch(() => null));
  if (!result.success) {
    throw new SheetsAuthenticationError(
      "Google OAuth did not return an access token.",
    );
  }
  return result.data.access_token;
}

const valueRanges = z.object({
  valueRanges: z.array(
    z.object({
      values: z
        .array(
          z.array(z.union([z.string(), z.number(), z.boolean(), z.null()])),
        )
        .default([]),
    }),
  ),
});

async function readRanges(
  token: string,
  sheetId: string,
  ranges: string[],
  formulas = false,
) {
  const url = new URL(`${sheetsUrl}/${sheetId}/values:batchGet`);
  for (const range of ranges) url.searchParams.append("ranges", range);
  url.searchParams.set(
    "valueRenderOption",
    formulas ? "FORMULA" : "UNFORMATTED_VALUE",
  );
  if (!formulas) url.searchParams.set("dateTimeRenderOption", "SERIAL_NUMBER");
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(25000),
    cache: "no-store",
  });
  if (!response.ok)
    throw new Error(`Google Sheets read failed (HTTP ${response.status})`);
  const result = valueRanges.safeParse(await response.json());
  if (!result.success || result.data.valueRanges.length !== ranges.length) {
    throw new Error("Google Sheets returned an unexpected set of ranges");
  }
  return result.data.valueRanges.map((range) => range.values);
}

export async function readSheets(config: Configuration): Promise<SheetSource> {
  const token = await getAccessToken(config);
  const [
    [orders, founders, receipts, welcomes],
    [management, production, custom],
    [proofFormula],
    [renderFormula],
  ] = await Promise.all([
    readRanges(token, config.SHEET_PREORDER_ID, [
      "'Data'!A1:AA",
      "'Founders Edition'!A1:W",
      "'Receipt Log'!A1:G",
      "'Welcome Email Log'!A1:F",
    ]),
    readRanges(token, config.SHEET_CMF_ID, [
      "'Order Management'!A5:AF",
      "'Production Order'!A1:P30",
      "'Custom Order'!A2:S",
    ]),
    readRanges(token, config.SHEET_PREORDER_ID, ["'Data'!W2:W"], true),
    readRanges(token, config.SHEET_CMF_ID, ["'Custom Order'!D3:D"], true),
  ]);
  return {
    orders,
    founders,
    receipts,
    welcomes,
    management,
    production,
    custom,
    proofFormula,
    renderFormula,
  };
}
