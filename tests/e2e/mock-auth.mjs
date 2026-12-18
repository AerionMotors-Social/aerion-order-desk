import { createServer } from "node:http";

createServer((request, response) => {
  if (request.url === "/") {
    response.writeHead(200).end();
    return;
  }

  const token = request.headers.authorization?.slice("Bearer ".length);
  const email =
    token === "staff-test-token"
      ? "alix@example.test"
      : token === "outside-test-token"
        ? "alix@outside.test"
        : undefined;

  response.setHeader("Content-Type", "application/json");
  const url = new URL(request.url, "http://127.0.0.1");
  const specImage =
    "/storage/v1/object/sign/spec-renders/40000000-0000-4000-8000-000000000001.png";
  if (
    url.pathname === specImage &&
    request.method === "POST" &&
    token === "staff-test-token"
  ) {
    response.end(
      JSON.stringify({
        signedURL:
          "/object/sign/spec-renders/40000000-0000-4000-8000-000000000001.png?token=synthetic",
      }),
    );
    return;
  }
  if (
    url.pathname === specImage &&
    url.searchParams.get("token") === "synthetic"
  ) {
    response.setHeader("Content-Type", "image/png");
    response.end(
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=",
        "base64",
      ),
    );
    return;
  }
  if (token === "staff-test-token" && url.pathname.startsWith("/rest/v1/")) {
    const order = {
      order_id: "30000000-0000-4000-8000-000000000001",
      customer_name: "Synthetic Customer",
      serial: "FE-TEST",
      tier: "Tier 1",
      pic_name: "PIC A",
      order_date: "2026-07-26",
      payment_status: "balance_due",
      deposit_idr: "3500000",
      attention_priority: 1,
    };
    switch (url.pathname) {
      case "/rest/v1/profiles":
        response.end(JSON.stringify({ role: "sales", display_name: "PIC A" }));
        return;
      case "/rest/v1/rpc/last_sheet_sync":
        response.end(JSON.stringify("2026-07-26T03:00:00Z"));
        return;
      case "/rest/v1/rpc/order_journey":
        response.end(JSON.stringify({ custom: 1 }));
        return;
      case "/rest/v1/v_overview_kpis":
        response.end(
          JSON.stringify([
            {
              pre_orders: 1,
              paid: 1,
              balance_due: 1,
              founder_orders: 1,
              specs_waiting: 1,
              kits_tracked: 0,
              first_order_date: "2026-07-26",
              last_order_date: "2026-07-26",
            },
          ]),
        );
        return;
      case "/rest/v1/v_custom_board":
        response.end(
          JSON.stringify([
            {
              ...order,
              custom_type: "custom",
              board_column: "spec_filled",
              spec_id: "40000000-0000-4000-8000-000000000001",
              version: 1,
              spec_status: "draft",
              base_model: "Mock Luna",
              main_body_hex: "#999999",
            },
            {
              ...order,
              order_id: "30000000-0000-4000-8000-000000000002",
              customer_name: "Waiting Customer",
              custom_type: "production",
              board_column: "waiting",
              model_unconfirmed: true,
            },
          ]),
        );
        return;
      case "/rest/v1/custom_spec_parts":
        response.end(
          JSON.stringify([
            {
              part_group: "Main Body Panels",
              cmf_code: "TEST-SILVER",
              catalog: {
                color: "Test Silver",
                finish: "matte",
                hex_preview: "#999999",
              },
            },
            { part_group: "Fins Panel", color_raw: "Sample Blue" },
          ]),
        );
        return;
      case "/rest/v1/production_plan":
        response.end(
          JSON.stringify([{ model_color: "Sample Silver", units: 12 }]),
        );
        return;
      case "/rest/v1/v_cmf_demand":
        response.end(
          JSON.stringify([
            {
              part_group: "Main Body Panels",
              cmf_catalog_id: "test-silver",
              color: "Test Silver",
              cmf_code: "TEST-SILVER",
              finish: "matte",
              production_units: 12,
              custom_units: 1,
              total_units: 13,
            },
            {
              part_group: "Fins Panel",
              color: "Sample Blue",
              production_units: 0,
              custom_units: 1,
              total_units: 1,
              not_in_plan: true,
            },
          ]),
        );
        return;
      case "/rest/v1/v_orders_dashboard": {
        const status = url.searchParams.get("payment_status");
        const visible = !status || status === "eq.balance_due" ? [order] : [];
        response.setHeader("Content-Range", visible.length ? "0-0/1" : "*/0");
        response.end(
          request.method === "HEAD" ? undefined : JSON.stringify(visible),
        );
        return;
      }
    }
  }
  if (request.url !== "/auth/v1/user" || !email) {
    response
      .writeHead(401)
      .end(JSON.stringify({ message: "Unknown test user" }));
    return;
  }

  response.end(
    JSON.stringify({
      id: "48b2431d-1994-48c4-8c8d-c320b419bf42",
      email,
      app_metadata: { provider: "google" },
      user_metadata: {},
      aud: "authenticated",
      role: "authenticated",
    }),
  );
}).listen(3411, "127.0.0.1");
