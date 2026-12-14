import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://127.0.0.1:3410";
const authURL = "http://127.0.0.1:3411";

export default defineConfig({
  testDir: "./tests/e2e",
  use: { baseURL },
  projects: [
    {
      name: "chromium",
      use: devices["Desktop Chrome"],
    },
  ],
  webServer: [
    { command: "node tests/e2e/mock-auth.mjs", url: authURL },
    {
      command: "pnpm dev --hostname 127.0.0.1 --port 3410",
      url: baseURL + "/login",
      env: {
        WATCHPACK_POLLING: "true",
        NEXT_PUBLIC_SUPABASE_URL: authURL,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "mock-anon-key",
        ALLOWED_EMAIL_DOMAIN: "example.test",
      },
    },
  ],
});
