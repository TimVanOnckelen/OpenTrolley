import { describe, expect, it } from "vitest";

import { packageName } from "./index.js";

describe("@opentrolley/web", () => {
  it("exposes its package name", () => {
    expect(packageName).toBe("@opentrolley/web");
  });
});
