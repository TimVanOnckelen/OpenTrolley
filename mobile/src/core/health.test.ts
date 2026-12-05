import { describe, expect, it } from "vitest";

import { parseApiMajor, probeServer } from "./health";

const json =
  (body: unknown, status = 200) =>
  async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });

describe("probeServer", () => {
  it("accepts a healthy server, with or without version info", async () => {
    expect(
      await probeServer("https://t.example.com", {
        fetch: json({ status: "ok", apiVersion: "1" }),
      }),
    ).toEqual({
      ok: true,
      apiVersion: "1",
      serverVersion: null,
    });
    expect(
      await probeServer("https://t.example.com", {
        fetch: json({ status: "ok", apiVersion: "1.2", version: "0.3.0" }),
      }),
    ).toEqual({ ok: true, apiVersion: "1.2", serverVersion: "0.3.0" });
  });

  it("requests the health endpoint under the base path", async () => {
    let url = "";
    await probeServer("https://t.example.com/sub", {
      fetch: async (r) => {
        url = r.url;
        return json({ status: "ok", apiVersion: "1" })();
      },
    });
    expect(url).toBe("https://t.example.com/sub/api/v1/health");
  });

  it("flags incompatible API versions", async () => {
    expect(
      await probeServer("https://t.example.com", {
        fetch: json({ status: "ok", apiVersion: "2" }),
      }),
    ).toMatchObject({ ok: false, error: "incompatible", apiVersion: "2" });
    expect(
      await probeServer("https://t.example.com", {
        fetch: json({ status: "ok", apiVersion: "banana" }),
      }),
    ).toMatchObject({ ok: false, error: "incompatible" });
  });

  it("rejects a bare {status:ok} without apiVersion as another service", async () => {
    expect(
      await probeServer("https://t.example.com", {
        fetch: json({ status: "ok" }),
      }),
    ).toMatchObject({ ok: false, error: "not_opentrolley" });
  });

  it("distinguishes unreachable, timeout, wrong service and server errors", async () => {
    expect(
      await probeServer("https://t.example.com", {
        fetch: async () => {
          throw new TypeError("Network request failed");
        },
      }),
    ).toEqual({ ok: false, error: "unreachable" });

    expect(
      await probeServer("https://t.example.com", {
        timeoutMs: 20,
        fetch: (req) =>
          new Promise((_, reject) =>
            req.signal.addEventListener("abort", () =>
              reject(new Error("aborted")),
            ),
          ),
      }),
    ).toEqual({ ok: false, error: "timeout" });

    expect(
      await probeServer("https://t.example.com", { fetch: json({ hello: 1 }) }),
    ).toMatchObject({
      ok: false,
      error: "not_opentrolley",
    });
    expect(
      await probeServer("https://t.example.com", {
        fetch: async () =>
          new Response("<html>nope</html>", {
            status: 200,
            headers: { "content-type": "text/html" },
          }),
      }),
    ).toMatchObject({ ok: false, error: "not_opentrolley" });
    expect(
      await probeServer("https://t.example.com", { fetch: json({}, 404) }),
    ).toMatchObject({
      ok: false,
      error: "not_opentrolley",
      status: 404,
    });
    expect(
      await probeServer("https://t.example.com", { fetch: json({}, 503) }),
    ).toMatchObject({
      ok: false,
      error: "http_error",
    });
  });
});

describe("parseApiMajor", () => {
  it("parses common forms", () => {
    expect(parseApiMajor("1")).toBe(1);
    expect(parseApiMajor("v1.4.2")).toBe(1);
    expect(parseApiMajor(2)).toBe(2);
    expect(parseApiMajor("x")).toBeNull();
    expect(parseApiMajor(undefined)).toBeNull();
  });
});
