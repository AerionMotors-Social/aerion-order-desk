import { createSign } from "node:crypto";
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

const tokenUrl = "https://oauth2.googleapis.com/token";
const sheetsUrl = "https://sheets.googleapis.com/v4/spreadsheets";
const scope = "https://www.googleapis.com/auth/spreadsheets.readonly";
const configSchema = z.object({
  DATABASE_URL: z.string().regex(/^postgres(?:ql)?:\/\//),
  GOOGLE_SERVICE_ACCOUNT_EMAIL: z.string().email(),
  GOOGLE_PRIVATE_KEY: z.string().min(1),
  SHEET_PREORDER_ID: z.string().regex(/^[\w-]+$/),
  SHEET_CMF_ID: z.string().regex(/^[\w-]+$/),
});

export function importConfiguration(
  env: Record<string, string | undefined> = process.env,
) {
  const config = configSchema.safeParse(env);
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

async function serviceAccountToken(config: Configuration) {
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
    throw new Error(
      `Google service-account authentication failed (HTTP ${response.status})`,
    );
  return z.object({ access_token: z.string() }).parse(await response.json())
    .access_token;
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
  const token = await serviceAccountToken(config);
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
