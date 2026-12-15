import { createHash, randomBytes } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { z } from "zod";
import { scope, tokenUrl } from "../lib/import/sheets";

const clientSchema = z.object({
  installed: z.object({
    client_id: z.string().endsWith(".apps.googleusercontent.com"),
    client_secret: z.string().min(1),
  }),
});

async function authorize(client: z.infer<typeof clientSchema>["installed"]) {
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const server = createServer();

  try {
    const redirectUri = await new Promise<string>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        if (!address || typeof address === "string") {
          reject(new Error("Could not open the local OAuth callback."));
          return;
        }
        resolve(`http://127.0.0.1:${address.port}/oauth/callback`);
      });
    });
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = new URLSearchParams({
      client_id: client.client_id,
      redirect_uri: redirectUri,
      response_type: "code",
      scope,
      access_type: "offline",
      prompt: "consent select_account",
      code_challenge: challenge,
      code_challenge_method: "S256",
      state,
    }).toString();

    const code = await new Promise<string>((resolve, reject) => {
      const timeout = setTimeout(
        () =>
          reject(new Error("Google consent timed out. Run the command again.")),
        5 * 60 * 1000,
      );
      server.on("request", (request, response) => {
        response.setHeader("Content-Type", "text/plain; charset=utf-8");
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("Referrer-Policy", "no-referrer");
        const callback = URL.parse(request.url ?? "/", redirectUri);
        if (
          request.method !== "GET" ||
          callback?.pathname !== "/oauth/callback" ||
          callback.searchParams.get("state") !== state
        ) {
          response.writeHead(400).end("Invalid OAuth callback.");
          return;
        }
        clearTimeout(timeout);
        const received = callback.searchParams.get("code");
        if (!received) {
          response.writeHead(400).end("Google consent was not completed.");
          reject(new Error("Google consent was not completed."));
          return;
        }
        response.end(
          "Google returned consent. Return to Terminal for the connection result.",
        );
        resolve(received);
      });
      console.log(
        `Open this URL in your browser. Choose an account that can open both sheets.\n\n${url.href}\n`,
      );
    });

    const response = await fetch(tokenUrl, {
      method: "POST",
      body: new URLSearchParams({
        ...client,
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      }),
      signal: AbortSignal.timeout(15000),
    }).catch(() => {
      throw new Error("Could not reach Google OAuth.");
    });
    if (!response.ok) {
      throw new Error(
        `Google rejected the OAuth exchange (HTTP ${response.status}).`,
      );
    }
    const tokens = z
      .object({
        access_token: z.string().min(1),
        refresh_token: z.string().min(1),
        scope: z.string(),
      })
      .safeParse(await response.json().catch(() => null));
    if (!tokens.success || !tokens.data.scope.split(" ").includes(scope)) {
      throw new Error(
        "Google did not grant offline read-only Sheets access. Run authorization again and approve Sheets access.",
      );
    }
    return tokens.data;
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

async function saveConfiguration(values: Record<string, string>) {
  const path = ".env.local";
  const current = await readFile(path, "utf8").catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return "";
      throw error;
    },
  );
  const retained = current
    .split(/\r?\n/)
    .filter((line) => {
      const key = /^\s*(?:export\s+)?([A-Z_]+)\s*=/.exec(line)?.[1];
      return !key || !Object.hasOwn(values, key);
    })
    .join("\n")
    .trimEnd();
  const updates = Object.entries(values).map(
    ([key, value]) => `${key}=${JSON.stringify(value)}`,
  );
  const temp = `${path}.${randomBytes(12).toString("hex")}.tmp`;
  await writeFile(
    temp,
    `${retained ? `${retained}\n` : ""}${updates.join("\n")}\n`,
    {
      mode: 0o600,
      flag: "wx",
    },
  );
  try {
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}

async function main() {
  const path = process.argv[2];
  if (!path)
    throw new Error(
      'Usage: pnpm import:sheets:authorize "/path/to/client.json"',
    );
  const parsed = clientSchema.safeParse(
    await readFile(path, "utf8")
      .then((content) => JSON.parse(content))
      .catch(() => null),
  );
  if (!parsed.success)
    throw new Error("Select the downloaded Google Desktop app client JSON.");
  const sheets = z
    .tuple([z.string().regex(/^[\w-]+$/), z.string().regex(/^[\w-]+$/)])
    .safeParse([process.env.SHEET_PREORDER_ID, process.env.SHEET_CMF_ID]);
  if (!sheets.success)
    throw new Error(
      "Set SHEET_PREORDER_ID and SHEET_CMF_ID in .env.local first.",
    );
  const client = parsed.data.installed;
  const tokens = await authorize(client);
  for (const [index, id] of sheets.data.entries()) {
    const response = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${id}?fields=spreadsheetId`,
      {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
        signal: AbortSignal.timeout(15000),
      },
    ).catch(() => {
      throw new Error("Could not reach the Google Sheets API.");
    });
    await response.body?.cancel();
    if (!response.ok) {
      const sheet = index === 0 ? "Purchase" : "Customization";
      throw new Error(
        `${sheet} sheet check failed (HTTP ${response.status}). Check the sheet ID, account access and whether the Google Sheets API is enabled.`,
      );
    }
  }
  await saveConfiguration({
    GOOGLE_SHEETS_AUTH_MODE: "oauth",
    GOOGLE_SHEETS_OAUTH_CLIENT_ID: client.client_id,
    GOOGLE_SHEETS_OAUTH_CLIENT_SECRET: client.client_secret,
    GOOGLE_SHEETS_OAUTH_REFRESH_TOKEN: tokens.refresh_token,
  });
  console.log(
    "Both Google Sheets are accessible. OAuth settings saved in .env.local.",
  );
}

main().catch((error: unknown) => {
  console.error(
    error instanceof Error
      ? error.message
      : "Could not authorize Google Sheets.",
  );
  process.exitCode = 1;
});
