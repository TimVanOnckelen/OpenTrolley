import { describe, expect, it } from "vitest";

import { createOpenTrolleyApiClient } from "./index.js";

describe("@opentrolley/api-client", () => {
  it("calls the health endpoint and returns the typed response", async () => {
    const requestedUrls: string[] = [];
    const client = createOpenTrolleyApiClient({
      baseUrl: "https://example.test",
      fetch: async (request) => {
        requestedUrls.push(request.url);
        return Response.json({ status: "ok" });
      },
    });

    const { data, response } = await client.GET("/api/v1/health");

    expect(response.status).toBe(200);
    expect(data).toEqual({ status: "ok" });
    expect(requestedUrls).toEqual(["https://example.test/api/v1/health"]);
  });
});
