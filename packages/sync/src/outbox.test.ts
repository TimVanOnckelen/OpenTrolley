import { describe, expect, it } from "vitest";

import { MemoryOutboxStorage, Outbox, type MutationResult } from "./index.js";

let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
const itemId = "11111111-1111-4111-8111-111111111111";

const make = (storage = new MemoryOutboxStorage()) =>
  new Outbox({ storage, deviceId: "dev", newId, now: () => 1 });

const ok = (m: { mutationId: string }): MutationResult => ({
  mutationId: m.mutationId,
  status: "accepted",
});

describe("Outbox", () => {
  it("persists mutations across restarts in FIFO order with monotonic times", async () => {
    const storage = new MemoryOutboxStorage();
    const box = make(storage);
    const a = await box.enqueue({
      entity: "item",
      entityId: itemId,
      op: "check",
    });
    const b = await box.enqueue({
      entity: "item",
      entityId: itemId,
      op: "uncheck",
    });
    expect(b.clientTime).toBeGreaterThan(a.clientTime);
    const reopened = make(storage);
    await reopened.init();
    expect(reopened.nextBatch().map((m) => m.mutationId)).toEqual([
      a.mutationId,
      b.mutationId,
    ]);
  });

  it("removes accepted entries and keeps rejected ones visible", async () => {
    const box = make();
    const a = await box.enqueue({
      entity: "item",
      entityId: itemId,
      op: "check",
    });
    const b = await box.enqueue({
      entity: "item",
      entityId: itemId,
      op: "delete",
    });
    await box.applyResults([
      ok(a),
      {
        mutationId: b.mutationId,
        status: "rejected",
        code: "insufficient_role",
        message: "no",
      },
    ]);
    expect(box.pendingCount).toBe(0);
    expect(box.rejected()).toHaveLength(1);
    expect(box.rejected()[0]!.code).toBe("insufficient_role");
  });

  it("keeps retryable rejections pending", async () => {
    const box = make();
    const a = await box.enqueue({
      entity: "item",
      entityId: itemId,
      op: "check",
    });
    await box.applyResults([
      {
        mutationId: a.mutationId,
        status: "rejected",
        code: "entity_not_found",
        retryable: true,
      },
    ]);
    expect(box.pendingCount).toBe(1);
  });

  it("retry requeues under a new mutation id; dismiss removes", async () => {
    const box = make();
    const a = await box.enqueue({
      entity: "item",
      entityId: itemId,
      op: "delete",
    });
    await box.applyResults([
      {
        mutationId: a.mutationId,
        status: "rejected",
        code: "insufficient_role",
      },
    ]);
    const again = await box.retry(a.mutationId);
    expect(again!.mutationId).not.toBe(a.mutationId);
    expect(box.pendingCount).toBe(1);
    await box.applyResults([
      {
        mutationId: again!.mutationId,
        status: "rejected",
        code: "insufficient_role",
      },
    ]);
    expect(await box.dismiss(again!.mutationId)).toBe(true);
    expect(box.list()).toHaveLength(0);
  });

  it("flush replays after a transport failure without losing entries", async () => {
    const box = make();
    await box.enqueue({ entity: "item", entityId: itemId, op: "check" });
    await expect(
      box.flush(async () => {
        throw new Error("offline");
      }),
    ).rejects.toThrow("offline");
    expect(box.pendingCount).toBe(1);
    const summary = await box.flush(async (ms) => ms.map(ok));
    expect(summary).toEqual({ sent: 1, accepted: 1, rejected: 0 });
    expect(box.pendingCount).toBe(0);
  });

  it("flush stops when a batch makes no progress", async () => {
    const box = make();
    await box.enqueue({ entity: "item", entityId: itemId, op: "check" });
    let calls = 0;
    await box.flush(async (ms) => {
      calls++;
      return ms.map((m) => ({
        mutationId: m.mutationId,
        status: "rejected" as const,
        code: "entity_not_found" as const,
        retryable: true,
      }));
    });
    expect(calls).toBe(1);
    expect(box.pendingCount).toBe(1);
  });

  it("surfaces retryably rejected entries as rejected after the attempt cap, and clears", async () => {
    const storage = new MemoryOutboxStorage();
    const box = make(storage);
    const a = await box.enqueue({
      entity: "item",
      entityId: itemId,
      op: "check",
    });
    const retryable = (): MutationResult => ({
      mutationId: a.mutationId,
      status: "rejected",
      code: "entity_not_found",
    });
    await box.applyResults([retryable()]);
    await box.applyResults([retryable()]);
    expect(await box.rejectExhausted(3, "retry_limit", "gave up")).toBe(0);
    await box.applyResults([retryable()]);
    expect(await box.rejectExhausted(3, "retry_limit", "gave up")).toBe(1);
    expect(box.pendingCount).toBe(0);
    expect(box.rejected()[0]).toMatchObject({ code: "retry_limit" });
    expect((await storage.load())[0]?.state).toBe("rejected");
    await box.clear();
    expect(box.list()).toHaveLength(0);
    expect(await storage.load()).toHaveLength(0);
  });
});
