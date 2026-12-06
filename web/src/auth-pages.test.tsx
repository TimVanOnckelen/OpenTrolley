import { ThemeProvider } from "@opentrolley/ui";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "./App.js";
import { resetApiClient } from "./api/client.js";
import { createQueryClient } from "./api/queryClient.js";
import { I18nProvider, type Locale } from "./i18n/index.js";

type Handler = (body: unknown) => { status: number; body?: unknown };

function mockApi(routes: Record<string, Handler>) {
  const calls: { path: string; body: unknown }[] = [];
  let signedIn = false;
  resetApiClient();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      const path = new URL(request.url).pathname;
      const text = await request.clone().text();
      const body = text ? JSON.parse(text) : undefined;
      if (path === "/api/v1/auth/session") {
        return signedIn
          ? new Response(JSON.stringify(authBody), {
              status: 200,
              headers: { "content-type": "application/json" },
            })
          : new Response(
              JSON.stringify({ error: { code: "unauthorized", message: "x" } }),
              { status: 401, headers: { "content-type": "application/json" } },
            );
      }
      calls.push({ path, body });
      const handler = routes[path];
      if (!handler) return new Response(null, { status: 404 });
      const result = handler(body);
      if (
        result.status < 300 &&
        "csrfToken" in ((result.body as object | undefined) ?? {})
      ) {
        signedIn = true;
      }
      return new Response(
        result.body === undefined ? null : JSON.stringify(result.body),
        {
          status: result.status,
          headers: { "content-type": "application/json" },
        },
      );
    }),
  );
  return calls;
}

function renderAt(path: string, locale: Locale = "en") {
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { retry: false, gcTime: 0 } });
  return render(
    <ThemeProvider>
      <I18nProvider initialLocale={locale}>
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={[path]}>
            <App />
          </MemoryRouter>
        </QueryClientProvider>
      </I18nProvider>
    </ThemeProvider>,
  );
}

const authBody = {
  user: {
    id: "u",
    email: "a@example.com",
    displayName: "A",
    householdId: "h",
    role: "viewer",
  },
  session: { id: "s", kind: "web", expiresAt: "2030-01-01T00:00:00Z" },
  csrfToken: "csrf-1",
};
const providers = (over: object = {}) => ({
  status: 200,
  body: {
    localLoginEnabled: true,
    oidc: { enabled: false, buttonLabel: null },
    ...over,
  },
});
const preview = (over: object = {}) => ({
  status: 200,
  body: {
    role: "editor",
    householdName: "The Smiths",
    localLoginEnabled: true,
    oidcEnabled: false,
    oidcButtonLabel: null,
    ...over,
  },
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function violations(node: Element) {
  const results = await axe.run(node, {
    rules: { "color-contrast": { enabled: false } },
  });
  return results.violations.map((v) => v.id);
}

describe("invite redemption page", () => {
  it("previews the invitation, redeems it and enters the app", async () => {
    const calls = mockApi({
      "/api/v1/invitations/preview": () => preview(),
      "/api/v1/invitations/redeem": () => ({ status: 201, body: authBody }),
    });
    const user = userEvent.setup();
    const { container } = renderAt("/invite/oti_secret-token");
    expect(await screen.findByText(/The Smiths/)).toBeInTheDocument();
    expect(await violations(container)).toEqual([]);
    expect(calls[0]).toEqual({
      path: "/api/v1/invitations/preview",
      body: { token: "oti_secret-token" },
    });

    await user.type(screen.getByLabelText(/Your name/), "Sam");
    await user.type(screen.getByLabelText(/Email/), "sam@example.com");
    await user.type(
      screen.getByLabelText(/Password/),
      "correct horse battery staple",
    );
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Shopping lists" }),
    ).toBeInTheDocument();
    expect(
      calls.filter((c) => c.body !== undefined).at(-1)?.body,
    ).toMatchObject({
      token: "oti_secret-token",
      displayName: "Sam",
      email: "sam@example.com",
    });
  });

  it("explains an invalid invitation", async () => {
    mockApi({
      "/api/v1/invitations/preview": () => ({
        status: 404,
        body: { error: { code: "invitation_invalid", message: "x" } },
      }),
    });
    renderAt("/invite/oti_dead");
    expect(
      await screen.findByRole("heading", {
        name: "This invitation cannot be used",
      }),
    ).toBeInTheDocument();
  });

  it("shows a translated redemption error", async () => {
    mockApi({
      "/api/v1/invitations/preview": () => preview(),
      "/api/v1/invitations/redeem": () => ({
        status: 409,
        body: { error: { code: "email_taken", message: "x" } },
      }),
    });
    const user = userEvent.setup();
    renderAt("/invite/oti_x", "nl");
    await user.type(await screen.findByLabelText(/Je naam/), "Sam");
    await user.type(screen.getByLabelText(/E-mailadres/), "sam@example.com");
    await user.type(screen.getByLabelText(/Wachtwoord/), "pass pass pass 1");
    await user.click(screen.getByRole("button", { name: "Account aanmaken" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Er bestaat al een account met dit e-mailadres.",
    );
  });

  it("offers only single sign-on when password accounts are disabled", async () => {
    mockApi({
      "/api/v1/invitations/preview": () =>
        preview({
          localLoginEnabled: false,
          oidcEnabled: true,
          oidcButtonLabel: "Sign in with Acme",
        }),
    });
    renderAt("/invite/oti_x");
    expect(
      await screen.findByRole("button", { name: "Sign in with Acme" }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/Password/)).not.toBeInTheDocument();
  });
});

describe("recovery page", () => {
  it("sets a new password and points to sign-in", async () => {
    const calls = mockApi({
      "/api/v1/recovery/redeem": () => ({ status: 204 }),
    });
    const user = userEvent.setup();
    const { container } = renderAt("/recover/otx_secret");
    expect(await violations(container)).toEqual([]);
    await user.type(
      screen.getByLabelText(/^New password/),
      "new passphrase 42",
    );
    await user.type(
      screen.getByLabelText(/^Repeat new password/),
      "new passphrase 42",
    );
    await user.click(screen.getByRole("button", { name: "Set new password" }));
    expect(
      await screen.findByRole("heading", { name: "Password updated" }),
    ).toBeInTheDocument();
    expect(calls[0]).toEqual({
      path: "/api/v1/recovery/redeem",
      body: { token: "otx_secret", password: "new passphrase 42" },
    });
  });

  it("refuses mismatching passwords without calling the server", async () => {
    const calls = mockApi({});
    const user = userEvent.setup();
    renderAt("/recover/otx_secret");
    await user.type(
      screen.getByLabelText(/^New password/),
      "new passphrase 42",
    );
    await user.type(screen.getByLabelText(/^Repeat new password/), "different");
    await user.click(screen.getByRole("button", { name: "Set new password" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The passwords do not match.",
    );
    expect(calls).toHaveLength(0);
  });

  it("reports an invalid or used link", async () => {
    mockApi({
      "/api/v1/recovery/redeem": () => ({
        status: 404,
        body: { error: { code: "recovery_invalid", message: "x" } },
      }),
    });
    const user = userEvent.setup();
    renderAt("/recover/otx_secret");
    await user.type(
      screen.getByLabelText(/^New password/),
      "new passphrase 42",
    );
    await user.type(
      screen.getByLabelText(/^Repeat new password/),
      "new passphrase 42",
    );
    await user.click(screen.getByRole("button", { name: "Set new password" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This recovery link is invalid, expired or already used.",
    );
  });
});

describe("login and setup pages wired to the API", () => {
  it("signs in and shows the SSO button the server advertises", async () => {
    const calls = mockApi({
      "/api/v1/auth/providers": () =>
        providers({
          oidc: { enabled: true, buttonLabel: "Sign in with Acme" },
        }),
      "/api/v1/auth/login": () => ({ status: 200, body: authBody }),
    });
    const user = userEvent.setup();
    renderAt("/login");
    expect(
      await screen.findByRole("button", { name: "Sign in with Acme" }),
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^Email/), "a@example.com");
    await user.type(screen.getByLabelText(/^Password/), "secret secret 1");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Shopping lists" }),
    ).toBeInTheDocument();
    expect(calls.filter((c) => c.body !== undefined).at(-1)).toEqual({
      path: "/api/v1/auth/login",
      body: { email: "a@example.com", password: "secret secret 1" },
    });
  });

  it("hides the password form when local login is disabled", async () => {
    mockApi({
      "/api/v1/auth/providers": () =>
        providers({
          localLoginEnabled: false,
          oidc: { enabled: true, buttonLabel: "Sign in with Acme" },
        }),
    });
    renderAt("/login");
    await screen.findByRole("button", { name: "Sign in with Acme" });
    expect(screen.queryByLabelText(/^Password/)).not.toBeInTheDocument();
  });

  it("shows redirect errors from the OIDC callback", async () => {
    mockApi({ "/api/v1/auth/providers": () => providers() });
    renderAt("/login?error=oidc_invite_required");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "needs an invitation",
    );
  });

  it("sends visitors of a fresh server from sign-in to first-run setup", async () => {
    mockApi({
      "/api/v1/auth/providers": () => providers(),
      "/api/v1/setup/status": () => ({
        status: 200,
        body: { setupRequired: true },
      }),
    });
    renderAt("/login");
    expect(
      await screen.findByRole("button", { name: "Create household" }),
    ).toBeInTheDocument();
  });

  it("stays on sign-in once setup is done", async () => {
    const calls = mockApi({
      "/api/v1/auth/providers": () => providers(),
      "/api/v1/setup/status": () => ({
        status: 200,
        body: { setupRequired: false },
      }),
    });
    renderAt("/login");
    await waitFor(() =>
      expect(calls.some((c) => c.path === "/api/v1/setup/status")).toBe(true),
    );
    expect(
      await screen.findByRole("button", { name: "Sign in" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Create household" }),
    ).not.toBeInTheDocument();
  });

  it("creates the owner during setup", async () => {
    const calls = mockApi({
      "/api/v1/setup": () => ({ status: 201, body: authBody }),
    });
    const user = userEvent.setup();
    renderAt("/setup");
    await user.type(screen.getByLabelText(/Your name/), "Olivia");
    await user.type(screen.getByLabelText(/Household name/), "Home");
    await user.type(screen.getByLabelText(/Email/), "o@example.com");
    await user.type(screen.getByLabelText(/Password/), "correct horse battery");
    await user.click(screen.getByRole("button", { name: "Create household" }));
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { level: 1, name: "Shopping lists" }),
      ).toBeInTheDocument(),
    );
    expect(calls[0]?.body).toEqual({
      displayName: "Olivia",
      householdName: "Home",
      email: "o@example.com",
      password: "correct horse battery",
    });
  });
});
