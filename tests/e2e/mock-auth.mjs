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
