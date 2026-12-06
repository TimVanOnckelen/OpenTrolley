import { describe, expect, it, vi } from "vitest";

import { createProfileStorage } from "./namespacing";
import type { KeyValueStore } from "./namespacing";
import type { ServerProfile } from "./profiles";
import {
  PushManager,
  PushRegistrar,
  resolveNotificationTarget,
  type PermissionState,
  type PushPlatform,
  type PushServerApi,
} from "./push";

function memoryKv(): KeyValueStore {
  const m = new Map<string, string>();
  return {
    getItem: async (k) => m.get(k) ?? null,
    setItem: async (k, v) => void m.set(k, v),
    removeItem: async (k) => void m.delete(k),
    getAllKeys: async () => [...m.keys()],
  };
}

const profile = (id: string, url: string): ServerProfile => ({
  id,
  name: id,
  url,
  createdAt: "2026-01-01T00:00:00.000Z",
  insecure: false,
});
const HOME = profile("home-profile-1", "https://home.example.com");
const WORK = profile("work-profile-1", "https://work.example.com");

function platform(
  over: Partial<PushPlatform> & { perm?: PermissionState } = {},
) {
  let perm: PermissionState = over.perm ?? "undetermined";
  let token = "ExponentPushToken[aaa]";
  const p: PushPlatform & {
    setToken(t: string): void;
    setPerm(p: PermissionState): void;
  } = {
    isPhysicalDevice: true,
    os: "android",
    projectId: "proj-1",
    getPermission: async () => perm,
    requestPermission: vi.fn(async () => {
      perm = "granted";
      return perm;
    }),
    getExpoPushToken: vi.fn(async () => token),
    getDeviceId: async () => "device-1",
    ...over,
    setToken: (t) => (token = t),
    setPerm: (x) => (perm = x),
  };
  return p;
}

function fakeApi(): PushServerApi & {
  registered: unknown[];
  unregistered: string[];
} {
  let n = 0;
  const api = {
    registered: [] as unknown[],
    unregistered: [] as string[],
    register: vi.fn(async (input: unknown) => {
      api.registered.push(input);
      return { id: `reg-${++n}` };
    }),
    unregister: vi.fn(async (id: string) => {
      api.unregistered.push(id);
    }),
  };
  return api;
}

function registrar(
  p: ServerProfile,
  plat: PushPlatform,
  api: PushServerApi,
  kv = memoryKv(),
) {
  return new PushRegistrar({
    profile: p,
    platform: plat,
    storage: createProfileStorage(kv, p.id).push,
    api,
  });
}

describe("PushRegistrar", () => {
  it("is unavailable without an EAS project id, without prompting or calling the server", async () => {
    const plat = platform({ projectId: undefined });
    const api = fakeApi();
    const r = registrar(HOME, plat, api);
    expect(await r.status()).toEqual({
      kind: "unavailable",
      reason: "no_project_id",
    });
    expect(await r.enable()).toEqual({
      kind: "unavailable",
      reason: "no_project_id",
    });
    expect(plat.requestPermission).not.toHaveBeenCalled();
    expect(api.register).not.toHaveBeenCalled();
  });

  it("is unavailable on simulators", async () => {
    const r = registrar(HOME, platform({ isPhysicalDevice: false }), fakeApi());
    expect(await r.enable()).toEqual({
      kind: "unavailable",
      reason: "unsupported_device",
    });
  });

  it("asks for permission, registers the token and stores the registration", async () => {
    const plat = platform();
    const api = fakeApi();
    const r = registrar(HOME, plat, api);
    expect(await r.status()).toEqual({ kind: "off" });
    expect(await r.enable()).toEqual({
      kind: "enabled",
      token: "ExponentPushToken[aaa]",
    });
    expect(plat.requestPermission).toHaveBeenCalledOnce();
    expect(api.registered).toEqual([
      {
        token: "ExponentPushToken[aaa]",
        deviceId: "device-1",
        platform: "android",
      },
    ]);
    expect((await r.status()).kind).toBe("enabled");
  });

  it("does not register when permission is denied", async () => {
    const plat = platform({ perm: "denied" });
    const api = fakeApi();
    const r = registrar(HOME, plat, api);
    expect(await r.enable()).toEqual({ kind: "permission_denied" });
    expect(plat.requestPermission).not.toHaveBeenCalled();
    expect(api.register).not.toHaveBeenCalled();
    expect(await r.status()).toEqual({ kind: "off" });
  });

  it("reports permission_denied when the user revokes it later and skips re-registration", async () => {
    const plat = platform();
    const api = fakeApi();
    const r = registrar(HOME, plat, api);
    await r.enable();
    plat.setPerm("denied");
    expect(await r.status()).toEqual({ kind: "permission_denied" });
    expect(await r.sync("ExponentPushToken[new]")).toEqual({
      kind: "permission_denied",
    });
    expect(api.register).toHaveBeenCalledOnce();
  });

  it("re-registers on token rotation only when the token changed", async () => {
    const plat = platform();
    const api = fakeApi();
    const r = registrar(HOME, plat, api);
    await r.enable();
    await r.sync("ExponentPushToken[aaa]");
    expect(api.register).toHaveBeenCalledOnce();
    expect(await r.sync("ExponentPushToken[bbb]")).toEqual({
      kind: "enabled",
      token: "ExponentPushToken[bbb]",
    });
    expect(api.register).toHaveBeenCalledTimes(2);
    expect(api.registered[1]).toMatchObject({
      token: "ExponentPushToken[bbb]",
    });
  });

  it("sync without opt-in never registers", async () => {
    const api = fakeApi();
    const r = registrar(HOME, platform({ perm: "granted" }), api);
    expect(await r.sync("ExponentPushToken[x]")).toEqual({ kind: "off" });
    expect(api.register).not.toHaveBeenCalled();
  });

  it("surfaces token and registration failures without storing state", async () => {
    const failingToken = platform();
    failingToken.getExpoPushToken = async () => {
      throw new Error("fcm");
    };
    expect(await registrar(HOME, failingToken, fakeApi()).enable()).toEqual({
      kind: "error",
      code: "token",
    });

    const api = fakeApi();
    api.register = vi.fn(async () => {
      throw Object.assign(new Error("x"), { status: 503 });
    });
    const r = registrar(HOME, platform(), api);
    expect(await r.enable()).toEqual({
      kind: "error",
      code: "server_disabled",
    });
    expect(await r.status()).toEqual({ kind: "off" });
  });

  it("unregisters on sign-out and clears local state even if the server is unreachable", async () => {
    const api = fakeApi();
    const kv = memoryKv();
    const r = registrar(HOME, platform(), api, kv);
    await r.enable();
    expect(await r.disable()).toEqual({ serverNotified: true });
    expect(api.unregistered).toEqual(["reg-1"]);
    expect(await r.status()).toEqual({ kind: "off" });

    await r.enable();
    api.unregister = vi.fn(async () => {
      throw new Error("offline");
    });
    expect(await r.disable()).toEqual({ serverNotified: false });
    expect(await r.status()).toEqual({ kind: "off" });
  });

  it("ignores a stored registration that belongs to another server", async () => {
    const kv = memoryKv();
    const plat = platform();
    await registrar(HOME, plat, fakeApi(), kv).enable();
    const moved = profile(HOME.id, "https://other.example.com");
    const api = fakeApi();
    const r = registrar(moved, plat, api, kv);
    expect(await r.status()).toEqual({ kind: "off" });
    await r.disable();
    expect(api.unregister).not.toHaveBeenCalled();
  });
});

describe("PushManager profile isolation", () => {
  function setup() {
    const kv = memoryKv();
    const plat = platform();
    const apis = new Map<string, ReturnType<typeof fakeApi>>();
    const signedIn = new Set([HOME.id, WORK.id]);
    const mgr = new PushManager(
      (p) => {
        const api = fakeApi();
        apis.set(p.id, api);
        return registrar(p, plat, api, kv);
      },
      (id) => signedIn.has(id),
    );
    return { kv, plat, apis, mgr, signedIn };
  }

  it("registers only against the profile's own server and storage namespace", async () => {
    const { mgr, apis, kv } = setup();
    await mgr.for(HOME).enable();
    expect(apis.get(HOME.id)?.register).toHaveBeenCalledOnce();
    expect(apis.get(WORK.id)).toBeUndefined();
    expect(await mgr.for(WORK).status()).toEqual({ kind: "off" });
    const keys = await kv.getAllKeys();
    expect(keys).toEqual([`ot.${HOME.id}.push`]);
  });

  it("rotation re-registers every opted-in signed-in profile and skips the others", async () => {
    const { mgr, apis, signedIn, plat } = setup();
    await mgr.for(HOME).enable();
    await mgr.for(WORK).enable();
    plat.setToken("ExponentPushToken[rot]");
    signedIn.delete(WORK.id);
    const result = await mgr.syncAll([HOME, WORK], "ExponentPushToken[rot]");
    expect(Object.keys(result)).toEqual([HOME.id]);
    expect(apis.get(HOME.id)?.register).toHaveBeenCalledTimes(2);
    expect(apis.get(WORK.id)?.register).toHaveBeenCalledTimes(1);
  });

  it("disabling one profile leaves the other registered", async () => {
    const { mgr, apis } = setup();
    await mgr.for(HOME).enable();
    await mgr.for(WORK).enable();
    await mgr.for(HOME).disable();
    expect(apis.get(HOME.id)?.unregister).toHaveBeenCalledOnce();
    expect(apis.get(WORK.id)?.unregister).not.toHaveBeenCalled();
    expect((await mgr.for(WORK).status()).kind).toBe("enabled");
  });
});

describe("resolveNotificationTarget", () => {
  const LIST = "0b1d2f3a-4c5d-4e6f-8a9b-0c1d2e3f4a5b";
  const data = { v: 1, kind: "list", listId: LIST, counts: { item_added: 2 } };

  it("opens the list of the only signed-in profile", () => {
    expect(
      resolveNotificationTarget(data, [HOME, WORK], {
        [HOME.id]: true,
        [WORK.id]: false,
      }),
    ).toEqual({ kind: "list", profileId: HOME.id, listId: LIST });
  });

  it("matches an explicit server url to a stored profile (normalised)", () => {
    expect(
      resolveNotificationTarget(
        { ...data, server: "https://work.example.com/" },
        [HOME, WORK],
        { [HOME.id]: true, [WORK.id]: true },
      ),
    ).toEqual({ kind: "list", profileId: WORK.id, listId: LIST });
  });

  it("matches by origin when the stored profile has a sub-path", () => {
    const SUB = { ...WORK, url: "https://work.example.com/trolley" };
    expect(
      resolveNotificationTarget(
        { ...data, server: "https://WORK.example.com" },
        [HOME, SUB],
        { [HOME.id]: true, [SUB.id]: true },
      ),
    ).toEqual({ kind: "list", profileId: SUB.id, listId: LIST });
  });

  it("same origin twice: needs exactly one signed-in profile", () => {
    const A = { ...WORK, id: "a", url: "https://x.example.com/a" };
    const B = { ...WORK, id: "b", url: "https://x.example.com/b" };
    const d = { ...data, server: "https://x.example.com" };
    expect(resolveNotificationTarget(d, [A, B], { a: true, b: true })).toEqual({
      kind: "ignore",
      reason: "ambiguous",
    });
    expect(resolveNotificationTarget(d, [A, B], { b: true })).toEqual({
      kind: "list",
      profileId: "b",
      listId: LIST,
    });
  });

  it("ignores a server that is not stored and malformed server values", () => {
    const signed = { [HOME.id]: true };
    expect(
      resolveNotificationTarget(
        { ...data, server: "https://evil.example" },
        [HOME],
        signed,
      ),
    ).toEqual({ kind: "ignore", reason: "unknown_server" });
    expect(
      resolveNotificationTarget({ ...data, server: 5 }, [HOME], signed),
    ).toEqual({ kind: "ignore", reason: "malformed" });
  });

  it("is ambiguous with several signed-in profiles and no server hint", () => {
    expect(
      resolveNotificationTarget(data, [HOME, WORK], {
        [HOME.id]: true,
        [WORK.id]: true,
      }),
    ).toEqual({ kind: "ignore", reason: "ambiguous" });
  });

  it("ignores when no profile is signed in", () => {
    expect(resolveNotificationTarget(data, [HOME], {})).toEqual({
      kind: "ignore",
      reason: "unknown_server",
    });
  });

  it("rejects malformed data and non-uuid list ids", () => {
    const s = { [HOME.id]: true };
    for (const bad of [
      null,
      "x",
      5,
      {},
      { kind: "list" },
      { kind: "list", listId: "../etc" },
      { kind: "other" },
    ])
      expect(resolveNotificationTarget(bad, [HOME], s)).toEqual({
        kind: "ignore",
        reason: "malformed",
      });
  });

  it("household notifications open the lists tab of the profile", () => {
    expect(
      resolveNotificationTarget(
        { v: 1, kind: "household", listId: null },
        [HOME],
        {
          [HOME.id]: true,
        },
      ),
    ).toEqual({ kind: "lists", profileId: HOME.id });
  });
});
