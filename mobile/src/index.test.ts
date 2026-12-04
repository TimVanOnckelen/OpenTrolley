import { describe, expect, it } from "vitest";

import { packageName } from "./index.js";

describe("@opentrolley/mobile", () => {
  it("exposes its package name", () => {
    expect(packageName).toBe("@opentrolley/mobile");
  });
});
