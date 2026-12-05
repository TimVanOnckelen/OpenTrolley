import { ThemeProvider, ToastProvider } from "@opentrolley/ui";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminApp } from "./AdminApp.js";
import { I18nProvider } from "./i18n.js";

type Handler = (
  req: Request,
  body: unknown,
) => { status?: number; body?: unknown } | undefined;

let routes: Record<string, Handler> = {};
let calls: { key: string; body: unknown }[] = [];

function json(status: number, body: unknown) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const session = (role: string | null) => ({
  user: {
    id: "u-owner",
    email: "o@example.com",
    displayName: "Olivia",
    householdId: "h1",
    role,
  },
  session: {},
  csrfToken: "csrf-1",
});

const member = (id: string, role: string, extra = {}) => ({
  userId: id,
  email: `${id}@example.com`,
  displayName: `Name ${id}`,
  role,
  status: "active",
  disabledAt: null,
  joinedAt: "2026-01-01T00:00:00.000Z",
  hasPassword: true,
  oidcLinked: false,
  ...extra,
});

const settings = {
  household: { id: "h1", name: "Casa" },
  retention: { completedItemsDays: 30, activityDays: 90, tombstoneDays: 30 },
  settings: [
    ["retention.completedItemsDays", "retention", "int", false, 30, false, 1],
    ["retention.activityDays", "retention", "int", false, 90, false, 1],
    ["retention.tombstoneDays", "retention", "int", false, 30, false, 30],
    ["oidc.issuer", "oidc", "string", false, "https://idp", true, null],
    ["oidc.clientId", "oidc", "string", false, "cid", true, null],
    ["oidc.clientSecret", "oidc", "string", true, null, true, null],
    ["oidc.buttonLabel", "oidc", "string", false, "SSO", true, null],
    ["push.vapidPublicKey", "push", "string", false, null, false, null],
    ["push.vapidPrivateKey", "push", "string", true, null, false, null],
    ["push.vapidSubject", "push", "string", false, null, false, null],
    ["push.expoAccessToken", "push", "string", true, null, false, null],
  ].map(([key, group, type, secret, value, locked, min]) => ({
    key,
    group,
    type,
    secret,
    value,
    isSet: secret ? locked : value !== null,
    locked,
    source: locked ? "env" : "default",
    default: null,
    min,
    max: null,
    envOnly: group === "oidc",
    env: String(key).toUpperCase().replace(".", "_"),
  })),
};

const status = {
  version: "1.2.3",
  database: { ok: true },
  migrations: { applied: 4, pending: 0, latest: "m4" },
  jobs: [
    {
      name: "retention-cleanup",
      schedule: "17 3 * * *",
      enabled: true,
      lastRun: null,
    },
  ],
  jobRuns: [],
  counts: {
    members: 2,
    lists: 1,
    activeItems: 3,
    completedItems: 1,
    tombstones: 0,
    activityEvents: 5,
    recents: 4,
  },
  sync: { purgedThroughSeq: "0" },
  oidc: { configured: true, localLoginEnabled: true },
  push: { webPushConfigured: false, expoConfigured: false },
  retention: settings.retention,
};

function baseRoutes(role: string | null = "owner"): Record<string, Handler> {
  return {
    "GET /api/v1/auth/session": () =>
      role === "none"
        ? {
            status: 401,
            body: { error: { code: "unauthorized", message: "x" } },
          }
        : { body: session(role) },
    "GET /api/v1/members": () => ({
      body: {
        members: [
          member("u-owner", "owner"),
          member("u-ed", "editor"),
          member("u-ad", "admin"),
        ],
      },
    }),
    "GET /api/v1/invitations": () => ({ body: { invitations: [] } }),
    "GET /api/v1/recovery-links": () => ({ body: { recoveryLinks: [] } }),
    "GET /api/v1/categories": () => ({
      body: {
        categories: [
          {
            id: "c1",
            catalogKey: "produce",
            label: null,
            defaultLabel: { en: "Produce", nl: "Groente" },
            name: "Produce",
            iconKey: "apple",
            hidden: false,
            rank: "a0",
            version: 1,
            serverSeq: "1",
          },
          {
            id: "c2",
            catalogKey: null,
            label: "Snacks",
            defaultLabel: null,
            name: "Snacks",
            iconKey: "cookie",
            hidden: true,
            rank: "a1",
            version: 1,
            serverSeq: "2",
          },
        ],
      },
    }),
    "GET /api/v1/admin/settings": () => ({ body: settings }),
    "GET /api/v1/admin/status": () => ({ body: status }),
  };
}

function setup(role: string | null = "owner", redirect = vi.fn()) {
  routes = baseRoutes(role);
  return redirect;
}

function mount(path: string, redirect = vi.fn()) {
  return {
    redirect,
    ...render(
      <I18nProvider initial="en">
        <ThemeProvider>
          <ToastProvider>
            <MemoryRouter initialEntries={[path]}>
              <AdminApp redirect={redirect} />
            </MemoryRouter>
          </ToastProvider>
        </ThemeProvider>
      </I18nProvider>,
    ),
  };
}

beforeEach(() => {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request | string, init?: RequestInit) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url);
      const key = `${req.method} ${url.pathname}`;
      const text = req.method === "GET" ? "" : await req.text();
      const body = text ? JSON.parse(text) : undefined;
      calls.push({ key, body });
      const handler =
        routes[key] ??
        Object.entries(routes).find(([k]) => {
          const [m, p] = k.split(" ");
          return (
            m === req.method &&
            p!.includes("*") &&
            url.pathname.startsWith(p!.replace("*", ""))
          );
        })?.[1];
      if (!handler) return json(404, { error: { code: "nf", message: key } });
      const out = handler(req, body) ?? {};
      return json(out.status ?? (out.body === undefined ? 204 : 200), out.body);
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("AdminApp", () => {
  it("redirects unauthenticated visitors to the main app login", async () => {
    const redirect = vi.fn();
    setup("none");
    mount("/members", redirect);
    await waitFor(() => expect(redirect).toHaveBeenCalledWith("/login"));
  });

  it("shows a forbidden state for editors and viewers without loading admin data", async () => {
    for (const role of ["editor", "viewer"]) {
      setup(role);
      const { container, unmount } = mount("/members");
      expect(
        await screen.findByRole("heading", {
          name: "Administrator access required",
        }),
      ).toBeInTheDocument();
      expect(calls.some((c) => c.key === "GET /api/v1/members")).toBe(false);
      const results = await axe.run(container, {
        rules: { "color-contrast": { enabled: false } },
      });
      expect(results.violations.map((v) => v.id)).toEqual([]);
      unmount();
    }
  });

  it("renders every section without accessibility violations", async () => {
    for (const section of [
      "members",
      "invites",
      "recovery",
      "categories",
      "settings",
      "status",
    ]) {
      setup();
      const { container, unmount } = mount(`/${section}`);
      await screen.findByRole("heading", { level: 1 });
      await waitFor(() =>
        expect(screen.queryByRole("status", { name: "Loading…" })).toBeNull(),
      );
      const results = await axe.run(container, {
        rules: { "color-contrast": { enabled: false } },
      });
      expect(results.violations.map((v) => `${section}:${v.id}`)).toEqual([]);
      unmount();
    }
  });

  it("members: owners can change roles and transfer ownership; owner row is read-only", async () => {
    setup();
    routes["PATCH /api/v1/members/u-ed"] = () => ({});
    routes["POST /api/v1/members/transfer-ownership"] = () => ({});
    const user = userEvent.setup();
    mount("/members");
    await screen.findByText("Name u-ed");
    expect(
      screen.queryByRole("combobox", { name: "Role of Name u-owner" }),
    ).toBeNull();
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Role of Name u-ed" }),
      "viewer",
    );
    await waitFor(() =>
      expect(
        calls.find((c) => c.key === "PATCH /api/v1/members/u-ed")?.body,
      ).toEqual({ role: "viewer" }),
    );
    expect(
      calls.find((c) => c.key === "PATCH /api/v1/members/u-ed"),
    ).toBeDefined();
    await user.click(screen.getAllByRole("button", { name: "Make owner" })[0]!);
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Make owner" }),
    );
    await waitFor(() =>
      expect(
        calls.some((c) => c.key === "POST /api/v1/members/transfer-ownership"),
      ).toBe(true),
    );
  });

  it("members: admins cannot manage other admins or transfer ownership", async () => {
    setup("admin");
    mount("/members");
    await screen.findByText("Name u-ed");
    expect(screen.queryByRole("button", { name: "Make owner" })).toBeNull();
    // Only the editor row is manageable (role select present).
    expect(screen.getAllByRole("combobox")).toHaveLength(1);
  });

  it("invites: creates an invitation and renders the link and QR code", async () => {
    setup();
    routes["POST /api/v1/invitations"] = () => ({
      body: {
        invitation: {},
        token: "tok",
        url: "https://x.test/join/tok",
        qrPayload: "opentrolley://join?server=https%3A%2F%2Fx.test&token=tok",
      },
    });
    const user = userEvent.setup();
    mount("/invites");
    await screen.findByRole("button", { name: "Create invitation" });
    await user.click(screen.getByRole("button", { name: "Create invitation" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText("Invitation link")).toHaveValue(
      "https://x.test/join/tok",
    );
    expect(
      within(dialog).getByRole("img", { name: "QR code for the invitation" }),
    ).toBeInTheDocument();
    expect(
      calls.find((c) => c.key === "POST /api/v1/invitations")?.body,
    ).toMatchObject({ role: "viewer", maxUses: 1, expiresInHours: 168 });
  });

  it("settings: locked values are disabled, secrets are never shown, saving sends only edits", async () => {
    setup();
    routes["PUT /api/v1/admin/settings"] = () => ({});
    const user = userEvent.setup();
    const { container } = mount("/settings");
    const secret = await screen.findByLabelText("Client secret");
    expect(secret).toBeDisabled();
    expect(secret).toHaveValue("");
    expect(container.innerHTML).not.toContain("env-secret");
    expect(screen.getAllByText("Locked").length).toBeGreaterThan(0);
    const tomb = screen.getByLabelText(/Keep deletion markers/);
    await user.clear(tomb);
    await user.type(tomb, "45");
    await user.type(screen.getByLabelText("VAPID private key"), "s3cret");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(
        calls.find((c) => c.key === "PUT /api/v1/admin/settings")?.body,
      ).toEqual({
        householdName: "Casa",
        settings: {
          "retention.tombstoneDays": 45,
          "push.vapidPrivateKey": "s3cret",
        },
      }),
    );
  });

  it("settings: clearing recents requires confirmation", async () => {
    setup();
    routes["DELETE /api/v1/recents"] = () => ({ body: { cleared: 4 } });
    const user = userEvent.setup();
    mount("/settings");
    await user.click(
      await screen.findByRole("button", { name: "Clear learned recents" }),
    );
    expect(calls.some((c) => c.key === "DELETE /api/v1/recents")).toBe(false);
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Clear learned recents" }),
    );
    await waitFor(() =>
      expect(calls.some((c) => c.key === "DELETE /api/v1/recents")).toBe(true),
    );
  });

  it("status: runs a job now", async () => {
    setup();
    routes["POST /api/v1/admin/jobs/retention-cleanup/run"] = () => ({
      body: { run: { status: "success" } },
    });
    const user = userEvent.setup();
    mount("/status");
    await screen.findByText("1.2.3");
    await user.click(screen.getByRole("button", { name: "Run now" }));
    await waitFor(() =>
      expect(
        calls.some(
          (c) => c.key === "POST /api/v1/admin/jobs/retention-cleanup/run",
        ),
      ).toBe(true),
    );
  });

  it("categories: reorders and offers delete only for custom categories", async () => {
    setup();
    routes["POST /api/v1/categories/c2/move"] = () => ({ body: {} });
    const user = userEvent.setup();
    mount("/categories");
    await screen.findByText("Snacks");
    expect(screen.getAllByRole("button", { name: "Delete" })).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Move Snacks up" }));
    await waitFor(() =>
      expect(
        calls.find((c) => c.key === "POST /api/v1/categories/c2/move")?.body,
      ).toEqual({ beforeId: "c1" }),
    );
  });

  it("switches to Dutch", async () => {
    setup();
    const user = userEvent.setup();
    mount("/status");
    await screen.findByRole("heading", { level: 1, name: "Status" });
    await user.click(screen.getByRole("button", { name: /Language: NL/ }));
    expect(
      await screen
        .findByText("Beheernavigatie", { selector: "nav" })
        .catch(() => null),
    ).toBeDefined();
    expect(
      screen.getByRole("navigation", { name: "Beheernavigatie" }),
    ).toBeInTheDocument();
  });
});
