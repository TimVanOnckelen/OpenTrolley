import { describe, expect, it } from "vitest";

import { createCsrfMiddleware, createOpenTrolleyApiClient } from "./index.js";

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

describe("auth endpoints", () => {
  it("adds the CSRF header to mutating requests only", async () => {
    const seen: Array<{ method: string; csrf: string | null }> = [];
    const client = createOpenTrolleyApiClient({
      baseUrl: "https://example.test",
      fetch: async (request) => {
        seen.push({
          method: request.method,
          csrf: request.headers.get("x-csrf-token"),
        });
        return request.method === "POST"
          ? new Response(null, { status: 204 })
          : Response.json({ sessions: [] });
      },
    });
    client.use(createCsrfMiddleware(() => "token-1"));

    await client.GET("/api/v1/auth/sessions");
    await client.POST("/api/v1/auth/logout");

    expect(seen).toEqual([
      { method: "GET", csrf: null },
      { method: "POST", csrf: "token-1" },
    ]);
  });
});

describe("lists, items and activity endpoints", () => {
  it("builds typed paths for list items, quick add and the activity cursor", async () => {
    const seen: string[] = [];
    const client = createOpenTrolleyApiClient({
      baseUrl: "https://example.test",
      fetch: async (request) => {
        seen.push(
          `${request.method} ${new URL(request.url).pathname}${new URL(request.url).search}`,
        );
        return Response.json({ items: [], events: [], nextCursor: null });
      },
    });
    const listId = "11111111-1111-4111-8111-111111111111";
    await client.GET("/api/v1/lists/{listId}/items", {
      params: { path: { listId }, query: { status: "active" } },
    });
    await client.POST("/api/v1/lists/{listId}/quick-add", {
      params: { path: { listId } },
      body: { text: "2 kg apples", locale: "en" },
    });
    await client.GET("/api/v1/activity", {
      params: { query: { limit: 10, cursor: "42" } },
    });
    expect(seen).toEqual([
      `GET /api/v1/lists/${listId}/items?status=active`,
      `POST /api/v1/lists/${listId}/quick-add`,
      "GET /api/v1/activity?limit=10&cursor=42",
    ]);
  });
});
