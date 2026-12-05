import { describe, expect, it } from "vitest";

import {
  canMerge,
  idleFlow,
  isEquivalentItemError,
  isUnitMismatch,
  openDuplicate,
  resolveDuplicate,
} from "./duplicate";

const base = { text: "2 apples", categoryId: null, existing: null };

describe("equivalent-item flow", () => {
  it("recognises the server's equivalent item error codes", () => {
    expect(isEquivalentItemError("equivalent_item_exists")).toBe(true);
    expect(isEquivalentItemError("equivalent_item_unit_mismatch")).toBe(true);
    expect(isEquivalentItemError("validation_error")).toBe(false);
  });

  it("offers merge and duplicate when the server allows both", () => {
    const flow = openDuplicate({
      ...base,
      code: "equivalent_item_exists",
      options: ["merge", "duplicate"],
    });
    expect(flow.state).toBe("prompting");
    expect(canMerge(flow)).toBe(true);
    expect(resolveDuplicate(flow, "merge")).toEqual({
      text: "2 apples",
      categoryId: null,
      onDuplicate: "merge",
    });
    expect(resolveDuplicate(flow, "duplicate")?.onDuplicate).toBe("duplicate");
  });

  it("forbids merge on a unit mismatch but always allows a separate item", () => {
    const flow = openDuplicate({
      ...base,
      code: "equivalent_item_unit_mismatch",
      options: ["duplicate"],
    });
    expect(isUnitMismatch(flow)).toBe(true);
    expect(canMerge(flow)).toBe(false);
    expect(resolveDuplicate(flow, "merge")).toBeNull();
    const noOptions = openDuplicate({
      ...base,
      code: "equivalent_item_unit_mismatch",
      options: [],
    });
    expect(resolveDuplicate(noOptions, "duplicate")).not.toBeNull();
  });

  it("ignores unknown options and the idle state", () => {
    const flow = openDuplicate({
      ...base,
      code: "equivalent_item_exists",
      options: ["merge", "bogus"],
    });
    expect(flow.state === "prompting" && flow.pending.options).toEqual([
      "merge",
      "duplicate",
    ]);
    expect(resolveDuplicate(idleFlow, "merge")).toBeNull();
    expect(canMerge(idleFlow)).toBe(false);
  });
});
