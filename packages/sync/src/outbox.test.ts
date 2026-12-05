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

  it("clear removes every entry from memory and storage", async () => {
    const storage = new MemoryOutboxStorage();
    const box = make(storage);
    await box.enqueue({ entity: "item", entityId: itemId, op: "check" });
    await box.clear();
    expect(box.list()).toHaveLength(0);
    expect(await storage.load()).toHaveLength(0);
  });
});

describe("Outbox hardening", () => {
  it("turns endlessly retryable rejections into visible failures", async () => {
    const box = new Outbox({
      storage: new MemoryOutboxStorage(),
      deviceId: "dev",
      newId,
      maxAttempts: 3,
    });
    const m = await box.enqueue({
      entity: "item",
      entityId: itemId,
      op: "check",
    });
    const retryable: MutationResult = {
      mutationId: m.mutationId,
      status: "rejected",
      code: "entity_not_found",
      message: "x",
    };
    await box.applyResults([retryable]);
    await box.applyResults([retryable]);
    expect(box.pendingCount).toBe(1);
    await box.applyResults([retryable]);
    expect(box.pendingCount).toBe(0);
    expect(box.rejected()[0]?.code).toBe("retries_exhausted");
  });

  it("two instances on one storage never lose each other's mutations", async () => {
    const storage = new MemoryOutboxStorage();
    // Stands in for navigator.locks shared by both tabs.
    let tail: Promise<unknown> = Promise.resolve();
    const exclusive = <T>(fn: () => Promise<T>): Promise<T> => {
      const run = tail.then(fn, fn);
      tail = run.catch(() => undefined);
      return run;
    };
    const tab = () =>
      new Outbox({ storage, deviceId: "dev", newId, exclusive });
    const a = tab();
    const b = tab();
    await a.init();
    await b.init();
    const [m1, m2] = await Promise.all([
      a.enqueue({ entity: "item", entityId: itemId, op: "check" }),
      b.enqueue({ entity: "item", entityId: itemId, op: "uncheck" }),
    ]);
    const c = make(storage);
    await c.init();
    expect(
      c
        .list()
        .map((e) => e.mutation.mutationId)
        .sort(),
    ).toEqual([m1.mutationId, m2.mutationId].sort());
    // A tab that pushed removes the entries; the other tab, once it reloads
    // (or before its next mutation), sees them gone and does not resend them.
    await a.applyResults([ok(m1), ok(m2)]);
    await b.enqueue({ entity: "item", entityId: itemId, op: "delete" });
    const d = make(storage);
    await d.init();
    expect(d.list()).toHaveLength(1);
    expect(d.list()[0]?.mutation.op).toBe("delete");
  });
});
