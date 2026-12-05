import { describe, expect, it } from "vitest";

import { buildSetupQr, parseSetupQr } from "./qr";

describe("parseSetupQr", () => {
  it("parses url and name", () => {
    expect(
      parseSetupQr(
        "opentrolley://server?url=https%3A%2F%2Ftrolley.example.com%2F&name=Home",
      ),
    ).toEqual({
      ok: true,
      url: "https://trolley.example.com",
      name: "Home",
      warnings: [],
    });
  });

  it("round-trips through buildSetupQr", () => {
    const qr = buildSetupQr("https://t.example.com/app", "Family & friends");
    expect(parseSetupQr(qr)).toMatchObject({
      ok: true,
      url: "https://t.example.com/app",
      name: "Family & friends",
    });
  });

  it("surfaces LAN http warnings", () => {
    expect(
      parseSetupQr("opentrolley://server?url=http://192.168.1.2:3000"),
    ).toMatchObject({
      ok: true,
      warnings: ["insecure_local"],
    });
  });

  it("rejects foreign or malformed payloads", () => {
    expect(parseSetupQr("https://example.com")).toEqual({
      ok: false,
      error: "not_opentrolley",
    });
    expect(parseSetupQr("opentrolley://other?url=https://a.b")).toEqual({
      ok: false,
      error: "not_opentrolley",
    });
    expect(parseSetupQr("opentrolley://server")).toEqual({
      ok: false,
      error: "missing_url",
    });
    expect(parseSetupQr("opentrolley://server?url=ftp://x.y")).toMatchObject({
      ok: false,
      error: "invalid_url",
    });
  });

  it("refuses payloads carrying anything secret-like", () => {
    for (const extra of [
      "token=abc",
      "password=x",
      "invite=123",
      "access_token=z",
      "apiKey=1",
    ]) {
      expect(
        parseSetupQr(`opentrolley://server?url=https://a.example.com&${extra}`),
      ).toEqual({
        ok: false,
        error: "contains_secret",
      });
    }
    expect(
      parseSetupQr("opentrolley://user:pw@server?url=https://a.example.com"),
    ).toEqual({
      ok: false,
      error: "contains_secret",
    });
    expect(
      parseSetupQr("opentrolley://server?url=https://a.example.com?token=1"),
    ).toMatchObject({
      ok: false,
    });
  });

  it("refuses unknown parameters and truncates long names", () => {
    expect(
      parseSetupQr("opentrolley://server?url=https://a.example.com&foo=1"),
    ).toEqual({
      ok: false,
      error: "unexpected_params",
    });
    const r = parseSetupQr(
      `opentrolley://server?url=https://a.example.com&name=${"x".repeat(200)}`,
    );
    expect(r.ok && r.name?.length).toBe(60);
  });
});

describe("name sanitising", () => {
  it("strips control and bidi characters from QR names", () => {
    const r = parseSetupQr(
      "opentrolley://server?url=https%3A%2F%2Ft.example.com&name=Home%E2%80%AEevil%0A",
    );
    expect(r).toMatchObject({ ok: true, name: "Homeevil" });
  });
});
