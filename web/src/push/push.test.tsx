import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installFakeServer } from "../test/fakeServer.js";
import { renderApp, violations } from "../test/render.js";

// base64url of 65 bytes (uncompressed P-256 point size); content is irrelevant for the mock.
const VAPID =
  "BAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8gISIjJCUmJygpKissLS4vMDEyMzQ1Njc4OTo7PD0-P0A";

interface Env {
  subscription: ReturnType<typeof makeSub> | null;
  subscribe: ReturnType<typeof vi.fn>;
  requestPermission: ReturnType<typeof vi.fn>;
  calls: { method: string; path: string; body: unknown }[];
}

function makeSub(key?: Uint8Array) {
  return {
    endpoint: "https://fcm.googleapis.com/fcm/send/abc",
    options: { applicationServerKey: key?.buffer ?? null },
    toJSON: () => ({
      endpoint: "https://fcm.googleapis.com/fcm/send/abc",
      keys: { p256dh: "p", auth: "a" },
    }),
    unsubscribe: vi.fn(async () => true),
  };
}

function install(opts: {
  permission?: NotificationPermission;
  supported?: boolean;
  existing?: boolean;
  vapid?: string;
}): Env {
  const env: Env = {
    subscription: opts.existing ? makeSub() : null,
    subscribe: vi.fn(),
    requestPermission: vi.fn(async () => "granted"),
    calls: [],
  };
  const server = installFakeServer({ role: "editor" });
  void server;
  const baseFetch = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      const url = new URL(request.url);
      if (url.pathname.startsWith("/api/v1/push/web")) {
        const text = await request.clone().text();
        env.calls.push({
          method: request.method,
          path: url.pathname,
          body: text ? JSON.parse(text) : undefined,
        });
        const j = (status: number, body?: unknown) =>
          new Response(body === undefined ? null : JSON.stringify(body), {
            status,
            headers: { "content-type": "application/json" },
          });
        if (url.pathname.endsWith("vapid-public-key"))
          return j(200, { publicKey: opts.vapid ?? VAPID });
        if (request.method === "POST")
          return j(201, { id: "20000000-0000-4000-8000-000000000001" });
        return j(204);
      }
      return baseFetch(request);
    }),
  );
  if (opts.supported === false) return env;
  const reg = {
    pushManager: {
      getSubscription: vi.fn(async () => env.subscription),
      subscribe: env.subscribe,
    },
  };
  env.subscribe.mockImplementation(
    async (o: { applicationServerKey: Uint8Array }) => {
      env.subscription = makeSub(o.applicationServerKey);
      return env.subscription;
    },
  );
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("Notification", {
    permission: opts.permission ?? "default",
    requestPermission: env.requestPermission,
  });
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { ready: Promise.resolve(reg) },
  });
  return env;
}

describe("web push in settings", () => {
  beforeEach(() => {
    delete (window as { PushManager?: unknown }).PushManager;
  });
  afterEach(() => {
    delete (navigator as { serviceWorker?: unknown }).serviceWorker;
    delete (window as { Notification?: unknown }).Notification;
  });

  it("subscribes with the VAPID key and registers the subscription", async () => {
    const env = install({});
    const user = userEvent.setup();
    const { container } = renderApp("/settings");
    await user.click(
      await screen.findByRole("button", { name: "Enable push on this device" }),
    );
    expect(
      await screen.findByRole("button", {
        name: "Disable push on this device",
      }),
    ).toBeInTheDocument();
    expect(env.requestPermission).toHaveBeenCalled();
    const arg = env.subscribe.mock.calls[0]?.[0] as {
      userVisibleOnly: boolean;
      applicationServerKey: Uint8Array;
    };
    expect(arg.userVisibleOnly).toBe(true);
    expect(arg.applicationServerKey).toHaveLength(65);
    const post = env.calls.find((c) => c.method === "POST");
    expect(post?.body).toMatchObject({
      endpoint: "https://fcm.googleapis.com/fcm/send/abc",
      keys: { p256dh: "p", auth: "a" },
    });
    expect(await violations(container)).toEqual([]);
  });

  it("explains a denied permission", async () => {
    const env = install({ permission: "denied" });
    renderApp("/settings");
    expect(
      await screen.findByText(/blocked for this site/),
    ).toBeInTheDocument();
    expect(env.subscribe).not.toHaveBeenCalled();
  });

  it("denied by the prompt shows the hint and does not subscribe", async () => {
    const env = install({});
    env.requestPermission.mockResolvedValue("denied");
    const user = userEvent.setup();
    renderApp("/settings");
    await user.click(
      await screen.findByRole("button", { name: "Enable push on this device" }),
    );
    expect(
      await screen.findByText(/blocked for this site/),
    ).toBeInTheDocument();
    expect(env.subscribe).not.toHaveBeenCalled();
  });

  it("shows a message and no button in unsupported browsers", async () => {
    install({ supported: false });
    const { container } = renderApp("/settings");
    expect(
      await screen.findByText(/does not support push/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /push on this device/ }),
    ).toBeNull();
    expect(await violations(container)).toEqual([]);
  });

  it("hints to install the PWA on iOS Safari", async () => {
    install({ supported: false });
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)",
    );
    renderApp("/settings");
    expect(await screen.findByText(/Home Screen/)).toBeInTheDocument();
  });

  it("re-subscribes when the server key changed", async () => {
    const env = install({ permission: "granted", existing: true });
    const old = env.subscription!;
    const user = userEvent.setup();
    // Already subscribed: the disable button shows; disable then enable to exercise the key check.
    renderApp("/settings");
    await screen.findByRole("button", { name: "Disable push on this device" });
    env.subscription = old; // existing sub has no applicationServerKey => mismatch on enable
    const { enablePush } = await import("./pushClient.js");
    await enablePush("u1");
    expect(old.unsubscribe).toHaveBeenCalled();
    expect(env.subscribe).toHaveBeenCalled();
    void user;
  });

  it("unsubscribes on sign-out (DELETE then pushManager.unsubscribe)", async () => {
    const env = install({ permission: "granted" });
    const user = userEvent.setup();
    renderApp("/settings");
    await user.click(
      await screen.findByRole("button", { name: "Enable push on this device" }),
    );
    await screen.findByRole("button", { name: "Disable push on this device" });
    const sub = env.subscription!;
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    await user.click(
      await screen.findByRole("button", {
        name: "Sign out and delete local data",
      }),
    );
    await waitFor(() => expect(sub.unsubscribe).toHaveBeenCalled());
    expect(
      env.calls.some(
        (c) =>
          c.method === "DELETE" &&
          c.path ===
            "/api/v1/push/web/subscriptions/20000000-0000-4000-8000-000000000001",
      ),
    ).toBe(true);
  });
});
