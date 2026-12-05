import { describe, expect, it } from "vitest";

import { isLocalHost, normalizeServerUrl } from "./url";

describe("normalizeServerUrl", () => {
  it("accepts https and strips trailing slash, query and hash", () => {
    expect(normalizeServerUrl(" https://Trolley.Example.com/ ")).toEqual({
      ok: true,
      url: "https://trolley.example.com",
      host: "trolley.example.com",
      warnings: [],
    });
    const r = normalizeServerUrl("https://x.example.com/sub/path/?a=1#h");
    expect(r.ok && r.url).toBe("https://x.example.com/sub/path");
  });

  it("defaults scheme-less input to https, or http for local hosts", () => {
    const pub = normalizeServerUrl("trolley.example.com");
    expect(pub.ok && pub.url).toBe("https://trolley.example.com");
    const lan = normalizeServerUrl("192.168.1.20:3000");
    expect(lan).toMatchObject({ ok: true, url: "http://192.168.1.20:3000" });
    const localhost = normalizeServerUrl("localhost:3000");
    expect(localhost).toMatchObject({ ok: true, url: "http://localhost:3000" });
  });

  it("warns for http on local addresses", () => {
    expect(normalizeServerUrl("http://192.168.1.5")).toMatchObject({
      ok: true,
      warnings: ["insecure_local"],
    });
    expect(normalizeServerUrl("http://localhost:8080")).toMatchObject({
      ok: true,
      warnings: ["insecure_local"],
    });
    expect(normalizeServerUrl("http://nas.local")).toMatchObject({ ok: true });
  });

  it("rejects http for public hosts", () => {
    expect(normalizeServerUrl("http://trolley.example.com")).toEqual({
      ok: false,
      error: "insecure_not_allowed",
    });
    expect(normalizeServerUrl("http://8.8.8.8")).toEqual({
      ok: false,
      error: "insecure_not_allowed",
    });
  });

  it("rejects empty, malformed, unsupported schemes and embedded credentials", () => {
    expect(normalizeServerUrl("  ")).toEqual({ ok: false, error: "empty" });
    expect(normalizeServerUrl("https://")).toMatchObject({ ok: false });
    expect(normalizeServerUrl("ftp://example.com")).toEqual({
      ok: false,
      error: "unsupported_scheme",
    });
    expect(normalizeServerUrl("javascript:alert(1)")).toEqual({
      ok: false,
      error: "unsupported_scheme",
    });
    expect(normalizeServerUrl("https://user:pw@example.com")).toEqual({
      ok: false,
      error: "credentials_in_url",
    });
    expect(normalizeServerUrl("https://exa mple.com")).toMatchObject({
      ok: false,
    });
  });
});

describe("isLocalHost", () => {
  it("recognises LAN ranges only", () => {
    for (const h of [
      "localhost",
      "127.0.0.1",
      "10.0.0.2",
      "172.16.0.1",
      "172.31.255.1",
      "192.168.0.9",
      "[::1]",
      "box.local",
    ]) {
      expect(isLocalHost(h)).toBe(true);
    }
    for (const h of ["172.32.0.1", "11.0.0.1", "example.com", "192.169.0.1"]) {
      expect(isLocalHost(h)).toBe(false);
    }
  });
});
