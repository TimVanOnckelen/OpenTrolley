import { describe, expect, it } from "vitest";

import { packageName } from "./index.js";

describe("@opentrolley/sync", () => {
  it("exposes its package name", () => {
    expect(packageName).toBe("@opentrolley/sync");
  });
});
