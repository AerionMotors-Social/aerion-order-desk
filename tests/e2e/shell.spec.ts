import { expect, test, type BrowserContext } from "@playwright/test";

async function setSession(
  context: BrowserContext,
  baseURL: string,
  accessToken: string,
) {
  const session = {
    access_token: accessToken,
    refresh_token: "test-refresh-token",
    expires_at: Math.floor(Date.now() / 1000) + 3600,
  };

  await context.addCookies([
    {
      name: "sb-127-auth-token",
      value:
        "base64-" + Buffer.from(JSON.stringify(session)).toString("base64url"),
      url: baseURL,
    },
  ]);
}

const routes = [
  ["/", "Orders overview", "Overview"],
  ["/orders", "Orders and payments", "Orders and payments"],
  ["/custom", "Custom order tracker", "Custom order tracker"],
  ["/cmf", "CMF demand", "CMF demand"],
  ["/kit", "Welcome kit and handover", "Welcome kit and handover"],
  ["/orders/profile", "Order profile", "Order profiles"],
] as const;

for (const [route, title, navLabel] of routes) {
  test(`renders ${route} for a staff account at 390px`, async ({
    context,
    page,
    baseURL,
  }) => {
    await setSession(context, baseURL!, "staff-test-token");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(route);
    await expect(
      page.getByRole("heading", { name: title, level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: navLabel, exact: true }),
    ).toHaveAttribute("aria-current", "page");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
  });
}

test("prompts anonymous visitors to sign in", async ({ page }) => {
  await page.goto("/orders");
  await expect(page).toHaveURL(/\/login$/);
  await expect(
    page.getByRole("button", { name: "Continue with Google" }),
  ).toBeEnabled();
});

test("blocks a verified session from an outside domain", async ({
  context,
  page,
  baseURL,
}) => {
  await setSession(context, baseURL!, "outside-test-token");
  await page.goto("/");
  await expect(page).toHaveURL(/\/login\?error=domain$/);
  await expect(page.getByRole("status")).toHaveText(
    "Use your Aerion Motors Google account.",
  );
});
