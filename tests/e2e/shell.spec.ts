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

test("shows imported order data, filter links and the payment form", async ({
  context,
  page,
  baseURL,
}) => {
  await setSession(context, baseURL!, "staff-test-token");
  await page.goto("/");
  await expect(page.getByText("1 of 1", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "View all" }).click();
  await expect(page).toHaveURL(/attention=1/);
  await expect(
    page.getByRole("link", { name: "Synthetic Customer" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Balance due 1" }).click();
  await expect(page).toHaveURL(/status=balance_due/);
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByLabel("Proof (optional)")).toBeVisible();
});

test("filters imported customization orders and opens their latest spec", async ({
  context,
  page,
  baseURL,
}) => {
  await setSession(context, baseURL!, "staff-test-token");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/custom");
  await page.getByRole("link", { name: "Custom color 1" }).click();
  await expect(
    page.getByRole("link", { name: /Waiting Customer/ }),
  ).toHaveCount(0);
  await page.getByRole("link", { name: /Synthetic Customer/ }).click();
  const spec = page.getByRole("table", { name: "Spec parts" });
  await expect(spec.getByText("TEST-SILVER")).toBeVisible();
  const visualization = page.getByRole("img", {
    name: "Scooter visualization for this custom spec",
  });
  await expect(visualization).toBeVisible();
  await expect
    .poll(() =>
      visualization.evaluate(
        (image) => (image as HTMLImageElement).naturalWidth,
      ),
    )
    .toBeGreaterThan(0);

  await expect(spec.getByText("Not in catalog")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("shows imported CMF totals and filters by part group", async ({
  context,
  page,
  baseURL,
}) => {
  await setSession(context, baseURL!, "staff-test-token");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/cmf");
  const mainBody = page.getByRole("table", { name: "Main Body Panels demand" });
  await expect(
    mainBody.getByRole("row", { name: "Total 12 1 13" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Fins Panel", exact: true }).click();
  const fins = page.getByRole("table", { name: "Fins Panel demand" });
  await expect(fins.getByText("Not in plan")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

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
