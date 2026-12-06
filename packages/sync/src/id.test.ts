import { webcrypto } from "node:crypto";
import { describe, expect, it } from "vitest";
import { randomId } from "./id.js";

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("randomId", () => {
  it("uses crypto.randomUUID when available", () => {
    expect(randomId({ randomUUID: () => "fixed" })).toBe("fixed");
  });

  it("falls back to getRandomValues outside secure contexts (plain HTTP)", () => {
    const insecure = {
      getRandomValues: webcrypto.getRandomValues.bind(webcrypto),
    } as Parameters<typeof randomId>[0];
    const ids = new Set(Array.from({ length: 200 }, () => randomId(insecure)));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(id).toMatch(UUID_V4);
  });

  it("throws when no random source exists", () => {
    expect(() => randomId({})).toThrow(/getRandomValues/);
  });
});
