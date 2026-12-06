import { describe, expect, it, vi } from "vitest";

import { createBearerMiddleware, createProfileApi } from "./api";
import {
  AuthError,
  TokenManager,
  TokenStore,
  type RefreshTransport,
  type TokenPair,
} from "./auth";
import { memorySecrets } from "./testing";

const T0 = Date.parse("2026-01-01T00:00:00Z");
const pair = (n: number): TokenPair => ({
  tokenType: "Bearer",
  accessToken: `access-${n}`,
  refreshToken: `refresh-${n}`,
  accessTokenExpiresAt: new Date(T0 + 900_000).toISOString(),
  refreshTokenExpiresAt: new Date(T0 + 30 * 86_400_000).toISOString(),
});
const authBody = (n: number) => ({
  user: {
    id: "u1",
    email: "a@b.c",
    displayName: "A",
    householdId: null,
    role: null,
  },
  session: { id: "s1", kind: "mobile", expiresAt: new Date(T0).toISOString() },
  tokens: pair(n),
});

function setup(transport: RefreshTransport, start = T0) {
  const secrets = memorySecrets();
  let now = start;
  const onSignedOut = vi.fn();
  const manager = new TokenManager({
    store: new TokenStore(secrets, "profile-test1"),
    transport,
    now: () => now,
    skewMs: 30_000,
    onSignedOut,
  });
  return {
    secrets,
    manager,
    onSignedOut,
    advance: (ms: number) => (now += ms),
  };
}

describe("TokenManager", () => {
  it("stores tokens in secure storage and serves the cached access token", async () => {
    const refresh = vi.fn();
    const { manager, secrets } = setup({ refresh });
    await manager.setTokens(pair(1));
    expect(await manager.getAccessToken()).toBe("access-1");
    expect(refresh).not.toHaveBeenCalled();
    expect(secrets.keys().sort()).toEqual([
      "ot.profile-test1.auth.access",
      "ot.profile-test1.auth.refresh",
    ]);
  });

  it("refreshes near expiry and persists the rotated refresh token", async () => {
    const refresh = vi.fn(async (rt: string) => {
      expect(rt).toBe("refresh-1");
      return pair(2);
    });
    const { manager, advance } = setup({ refresh });
    await manager.setTokens(pair(1));
    advance(900_000 - 10_000); // inside the skew window
    expect(await manager.getAccessToken()).toBe("access-2");
    expect(await manager.readRefreshToken()).toBe("refresh-2");
  });

  it("shares one refresh between concurrent callers (no refresh-token reuse)", async () => {
    let calls = 0;
    const { manager, advance } = setup({
      refresh: async () => {
        calls++;
        await new Promise((r) => setTimeout(r, 5));
        return pair(2);
      },
    });
    await manager.setTokens(pair(1));
    advance(900_000);
    const tokens = await Promise.all([
      manager.getAccessToken(),
      manager.getAccessToken(),
      manager.getAccessToken(),
    ]);
    expect(tokens).toEqual(["access-2", "access-2", "access-2"]);
    expect(calls).toBe(1);
  });

  it("signs out and wipes tokens when the refresh token is rejected", async () => {
    const { manager, secrets, onSignedOut, advance } = setup({
      refresh: async () => {
        throw new AuthError("invalid_credentials", 401);
      },
    });
    await manager.setTokens(pair(1));
    advance(900_000);
    await expect(manager.getAccessToken()).rejects.toMatchObject({
      code: "signed_out",
    });
    expect(secrets.keys()).toEqual([]);
    expect(onSignedOut).toHaveBeenCalledOnce();
    expect(await manager.isSignedIn()).toBe(false);
  });

  it("does not resurrect tokens when signed out during an in-flight refresh", async () => {
    let release!: () => void;
    const { manager, secrets, advance } = setup({
      refresh: async () => {
        await new Promise<void>((r) => (release = r));
        return pair(2);
      },
    });
    await manager.setTokens(pair(1));
    advance(900_000);
    const pending = manager.getAccessToken();
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    await manager.signOutLocal();
    release();
    await expect(pending).rejects.toMatchObject({ code: "signed_out" });
    expect(secrets.keys()).toEqual([]);
  });

  it("does not rotate again for a 401 caused by an already-replaced token", async () => {
    const refresh = vi.fn(async () => pair(2));
    const { manager } = setup({ refresh });
    await manager.setTokens(pair(1));
    expect(await manager.refreshAfterRejection("access-1")).toBe("access-2");
    expect(await manager.refreshAfterRejection("access-1")).toBe("access-2");
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("keeps tokens on transient failures", async () => {
    const { manager, advance } = setup({
      refresh: async () => {
        throw new AuthError("network");
      },
    });
    await manager.setTokens(pair(1));
    advance(900_000);
    await expect(manager.getAccessToken()).rejects.toMatchObject({
      code: "network",
    });
    expect(await manager.isSignedIn()).toBe(true);
  });

  it("reports signed_out without any stored token", async () => {
    const { manager } = setup({ refresh: vi.fn() });
    await expect(manager.getAccessToken()).rejects.toMatchObject({
      code: "signed_out",
    });
  });
});

describe("profile API + bearer middleware", () => {
  function server() {
    const seen: { url: string; auth: string | null }[] = [];
    let valid = "access-1";
    const handler = vi.fn(async (req: Request): Promise<Response> => {
      const path = new URL(req.url).pathname;
      const auth = req.headers.get("authorization");
      seen.push({ url: path, auth });
      const json = (b: unknown, status = 200) =>
        new Response(JSON.stringify(b), {
          status,
          headers: { "content-type": "application/json" },
        });
      if (path === "/api/v1/auth/login") {
        return json(authBody(1));
      }
      if (path === "/api/v1/auth/refresh") {
        const body = (await req.json()) as { refreshToken: string };
        if (body.refreshToken !== "refresh-1")
          return json({ error: { code: "invalid_token" } }, 401);
        valid = "access-2";
        return json(authBody(2));
      }
      if (auth !== `Bearer ${valid}`)
        return json({ error: { code: "unauthorized" } }, 401);
      if (path === "/api/v1/auth/sessions") {
        return json({
          sessions: [
            {
              id: "s1",
              kind: "mobile",
              deviceName: "Phone",
              userAgent: null,
              ipAddress: null,
              createdAt: "2026-01-01T00:00:00Z",
              lastUsedAt: "2026-01-01T00:00:00Z",
              expiresAt: "2026-02-01T00:00:00Z",
              current: true,
            },
          ],
        });
      }
      return new Response(null, { status: 204 });
    });
    return { handler, seen, expire: () => (valid = "something-else") };
  }

  function build(srv: ReturnType<typeof server>) {
    const secrets = memorySecrets();
    const { refreshTransport, api, tokens } = (() => {
      const transportHolder: { t?: RefreshTransport } = {};
      const tokens = new TokenManager({
        store: new TokenStore(secrets, "profile-test1"),
        transport: { refresh: (rt) => transportHolder.t!.refresh(rt) },
        now: () => T0,
      });
      const api = createProfileApi(
        "https://t.example.com",
        tokens,
        srv.handler,
      );
      return { refreshTransport: transportHolder, api, tokens };
    })();
    return { api, tokens, secrets, refreshTransport };
  }

  it("logs in, sends bearer tokens, refreshes+retries once on 401 and logs out", async () => {
    const srv = server();
    const { api, tokens, refreshTransport, secrets } = build(srv);
    const { createRefreshTransport } = await import("./api");
    refreshTransport.t = createRefreshTransport(
      "https://t.example.com",
      srv.handler,
    );

    await api.login("a@b.c", "pw", "Pixel");
    // login must not carry an Authorization header
    expect(srv.seen[0]).toEqual({ url: "/api/v1/auth/login", auth: null });

    srv.expire();
    const sessions = await api.listSessions();
    expect(sessions).toHaveLength(1);
    const paths = srv.seen.map((s) => `${s.url}:${s.auth}`);
    expect(paths).toContain("/api/v1/auth/sessions:Bearer access-1");
    expect(paths).toContain("/api/v1/auth/refresh:null");
    expect(paths.at(-1)).toBe("/api/v1/auth/sessions:Bearer access-2");
    expect(await tokens.readRefreshToken()).toBe("refresh-2");

    await api.logout();
    expect(secrets.keys()).toEqual([]);
  });

  it("maps failed login to invalid_credentials", async () => {
    const handler = vi.fn(
      async () =>
        new Response("{}", {
          status: 401,
          headers: { "content-type": "application/json" },
        }),
    );
    const tokens = new TokenManager({
      store: new TokenStore(memorySecrets(), "profile-test1"),
      transport: { refresh: vi.fn() },
    });
    const api = createProfileApi("https://t.example.com", tokens, handler);
    await expect(api.login("a@b.c", "bad")).rejects.toMatchObject({
      code: "invalid_credentials",
    });
    await expect(
      createProfileApi("https://t.example.com", tokens, async () => {
        throw new TypeError("offline");
      }).login("a@b.c", "x"),
    ).rejects.toMatchObject({ code: "network" });
  });

  it("exposes a middleware factory", () => {
    const tokens = new TokenManager({
      store: new TokenStore(memorySecrets(), "profile-test1"),
      transport: { refresh: vi.fn() },
    });
    expect(
      createBearerMiddleware(tokens, async () => new Response()),
    ).toHaveProperty("onRequest");
  });
});
