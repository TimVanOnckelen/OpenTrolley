import { describe, expect, it } from "vitest";

import { packageName } from "./index.js";

describe("@opentrolley/e2e", () => {
  it("exposes its package name", () => {
    expect(packageName).toBe("@opentrolley/e2e");
  });
});
