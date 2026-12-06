import { describe, expect, it } from "vitest";

import {
  HybridClock,
  compareStamp,
  isRetryable,
  parseCursor,
  stampGroups,
  validateMutation,
  validatePushEnvelope,
} from "./index.js";

const id = "11111111-1111-4111-8111-111111111111";
const valid = {
  mutationId: id,
  deviceId: "dev",
  entity: "item",
  entityId: id,
  op: "update",
  payload: { name: "x", quantity: null },
  baseVersion: 2,
  clientTime: 1000,
};

describe("validateMutation", () => {
  it("accepts a well-formed mutation", () => {
    expect(validateMutation(valid).ok).toBe(true);
  });
  it("collects issues", () => {
    const r = validateMutation({
      ...valid,
      mutationId: "nope",
      op: "explode",
      payload: { bogus: 1 },
      baseVersion: -1,
    });
    expect(r.ok).toBe(false);
    if (!r.ok)
      expect(r.issues.map((i) => i.path).sort()).toEqual([
        "baseVersion",
        "mutationId",
        "op",
        "payload.bogus",
      ]);
  });
  it("rejects unknown payload fields and conflicting placements", () => {
    expect(validateMutation({ ...valid, payload: { bogus: 1 } }).ok).toBe(
      false,
    );
    expect(
      validateMutation({
        ...valid,
        op: "move",
        payload: { beforeId: id, afterId: id },
      }).ok,
    ).toBe(false);
    expect(
      validateMutation({ ...valid, op: "move", payload: { rank: "!!" } }).ok,
    ).toBe(false);
  });
  it("requires listId and name when creating an item", () => {
    expect(
      validateMutation({ ...valid, op: "create", payload: { name: "x" } }).ok,
    ).toBe(false);
    expect(
      validateMutation({
        ...valid,
        op: "create",
        payload: { name: "x", listId: id },
      }).ok,
    ).toBe(true);
  });
  it("rejects non-objects and unknown entities", () => {
    expect(validateMutation(null).ok).toBe(false);
    expect(validateMutation({ ...valid, entity: "category" }).ok).toBe(false);
  });
});

describe("validatePushEnvelope", () => {
  it("bounds the batch", () => {
    expect(validatePushEnvelope({ mutations: [] }).ok).toBe(false);
    expect(
      validatePushEnvelope({ mutations: new Array(101).fill({}) }).ok,
    ).toBe(false);
    expect(validatePushEnvelope({ mutations: [{}] }).ok).toBe(true);
  });
});

describe("cursors and clocks", () => {
  it("parses cursors", () => {
    expect(parseCursor(undefined)).toBe(0n);
    expect(parseCursor("42")).toBe(42n);
    expect(parseCursor("-1")).toBeNull();
    expect(parseCursor("abc")).toBeNull();
  });
  it("HybridClock is strictly monotonic and follows observed time", () => {
    let wall = 100;
    const clock = new HybridClock("d", () => wall);
    const a = clock.tick();
    const b = clock.tick();
    expect(b.t).toBeGreaterThan(a.t);
    clock.observe(5000);
    expect(clock.tick().t).toBeGreaterThan(5000);
    wall = 10_000;
    expect(clock.tick().t).toBe(10_000);
  });
  it("stamps never move backwards", () => {
    const meta = stampGroups({}, ["name"], { t: 10, d: "a" }, 2);
    const next = stampGroups(meta, ["name"], { t: 5, d: "b" }, 3);
    expect(next.name).toEqual({ t: 10, d: "a", v: 3 });
    expect(compareStamp({ t: 1, d: "a" }, { t: 1, d: "b" })).toBeLessThan(0);
  });
  it("classifies retryable rejections", () => {
    expect(isRetryable("entity_not_found")).toBe(true);
    expect(isRetryable("insufficient_role")).toBe(false);
  });
});
