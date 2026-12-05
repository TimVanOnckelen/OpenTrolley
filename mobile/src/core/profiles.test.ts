import { beforeEach, describe, expect, it } from "vitest";

import { TokenStore } from "./auth";
import { createProfileStorage, profileKey, secretKey } from "./namespacing";
import { ProfileError, ProfileStore } from "./profiles";
import { memoryKv, memorySecrets } from "./testing";

let kv: ReturnType<typeof memoryKv>;
let secrets: ReturnType<typeof memorySecrets>;
let n: number;
const make = () =>
  new ProfileStore({
    kv,
    secrets,
    newId: () => `profile-${String(++n).padStart(4, "0")}`,
    now: () => new Date("2026-01-01T00:00:00Z"),
  });

beforeEach(() => {
  kv = memoryKv();
  secrets = memorySecrets();
  n = 0;
});

describe("ProfileStore", () => {
  it("adds, names, activates the first profile and persists", async () => {
    const store = make();
    await store.load();
    const a = await store.add({
      url: "https://a.example.com/",
      name: "  Home ",
    });
    const b = await store.add({ url: "http://192.168.1.4:3000" });
    expect(a).toMatchObject({
      name: "Home",
      url: "https://a.example.com",
      insecure: false,
    });
    expect(b).toMatchObject({ name: "192.168.1.4:3000", insecure: true });
    expect(store.getActive()?.id).toBe(a.id);

    const reloaded = make();
    await reloaded.load();
    expect(reloaded.list().map((p) => p.id)).toEqual([a.id, b.id]);
    expect(reloaded.getActive()?.id).toBe(a.id);
  });

  it("rejects invalid and duplicate urls", async () => {
    const store = make();
    await store.load();
    const a = await store.add({ url: "https://a.example.com" });
    await expect(
      store.add({ url: "http://public.example.com" }),
    ).rejects.toMatchObject({
      code: "insecure_not_allowed",
    });
    await expect(
      store.add({ url: "https://A.example.com/" }),
    ).rejects.toMatchObject({
      code: "duplicate",
      existingId: a.id,
    });
  });

  it("renames and switches", async () => {
    const store = make();
    await store.load();
    const a = await store.add({ url: "https://a.example.com" });
    const b = await store.add({ url: "https://b.example.com" });
    await store.rename(b.id, "Parents");
    await store.setActive(b.id);
    expect(store.get(b.id)?.name).toBe("Parents");
    expect(store.getActive()?.id).toBe(b.id);
    await expect(store.rename(a.id, "  ")).rejects.toBeInstanceOf(ProfileError);
    await expect(store.setActive("nope")).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("removing a profile wipes only its own secrets and namespaced data", async () => {
    const store = make();
    await store.load();
    const a = await store.add({ url: "https://a.example.com" });
    const b = await store.add({ url: "https://b.example.com" });
    for (const p of [a, b]) {
      await new TokenStore(secrets, p.id).write({
        accessToken: `acc-${p.id}`,
        refreshToken: `ref-${p.id}`,
      });
      const s = createProfileStorage(kv, p.id);
      await s.outbox.save("[]");
      await s.syncCursor.set("42");
      await s.catalog.save("{}");
      await s.push.set("token");
    }

    await store.remove(a.id);

    expect(store.list().map((p) => p.id)).toEqual([b.id]);
    expect(store.getActive()?.id).toBe(b.id);
    expect(secrets.keys().sort()).toEqual(
      [secretKey(b.id, "access"), secretKey(b.id, "refresh")].sort(),
    );
    const remaining = Object.keys(kv.dump()).filter((k) =>
      k.startsWith("ot.profile-"),
    );
    expect(remaining.every((k) => k.startsWith(`ot.${b.id}.`))).toBe(true);
    expect(remaining).toHaveLength(4);
  });
});

describe("per-profile namespacing", () => {
  it("keeps outbox, cursor, catalog and push separate per profile", async () => {
    const a = createProfileStorage(kv, "profile-aaaa");
    const b = createProfileStorage(kv, "profile-bbbb");
    await a.outbox.save("A");
    await a.syncCursor.set("1");
    await a.catalog.save("catA");
    await a.push.set("pushA");
    expect(await b.outbox.load()).toBeNull();
    expect(await b.syncCursor.get()).toBeNull();
    expect(await b.catalog.load()).toBeNull();
    expect(await b.push.get()).toBeNull();
    await b.syncCursor.set("9");
    expect(await a.syncCursor.get()).toBe("1");
    await a.wipe();
    expect(await a.outbox.load()).toBeNull();
    expect(await b.syncCursor.get()).toBe("9");
  });

  it("builds secure-store safe keys and rejects bad ids", () => {
    expect(profileKey("profile-aaaa", "auth", "refresh")).toBe(
      "ot.profile-aaaa.auth.refresh",
    );
    expect(() => profileKey("../evil", "outbox")).toThrow();
    expect(() => profileKey("profile-aaaa", "auth", "a/b")).toThrow();
  });
});
