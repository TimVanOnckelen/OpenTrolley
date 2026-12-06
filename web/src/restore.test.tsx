import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { installFakeServer } from "./test/fakeServer.js";
import { renderApp, violations } from "./test/render.js";

const SUMMARY = {
  dryRun: true,
  backup: {
    formatVersion: 1,
    appVersion: "1.2.3",
    schemaMigration: "m",
    catalogVersion: "1.0.0",
    createdAt: "2026-12-01T10:00:00.000Z",
    includesOidcLinks: false,
  },
  household: { id: "10000000-0000-4000-8000-000000000001", name: "The Smiths" },
  counts: { lists: 2, items: 14 },
  warnings: ["Members other than the owner need a recovery link"],
};

function setup(respond: (body: Record<string, unknown>) => Response) {
  installFakeServer({ role: null });
  const base = globalThis.fetch;
  const bodies: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      if (new URL(request.url).pathname === "/api/v1/setup/restore") {
        const body = (await request.clone().json()) as Record<string, unknown>;
        bodies.push(body);
        return respond(body);
      }
      return base(request);
    }),
  );
  return bodies;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

async function fill(
  user: ReturnType<typeof userEvent.setup>,
  confirm = "supersecret1",
) {
  await user.click(
    await screen.findByRole("button", {
      name: "Restore from a backup instead",
    }),
  );
  const file = new File(
    [JSON.stringify({ format: "opentrolley-backup", formatVersion: 1 })],
    "backup.json",
    { type: "application/json" },
  );
  await user.upload(screen.getByLabelText(/^Backup file/), file);
  await user.type(screen.getByLabelText("Passphrase"), "pp");
  await user.type(screen.getByLabelText(/^Owner password/), "supersecret1");
  await user.type(screen.getByLabelText(/^Repeat owner password/), confirm);
  await user.click(screen.getByRole("button", { name: "Check backup" }));
}

describe("restore from backup on the setup screen", () => {
  it("rejects an oversized file client-side without calling the server", async () => {
    const bodies = setup(() => json(200, SUMMARY));
    const user = userEvent.setup();
    renderApp("/setup");
    await user.click(
      await screen.findByRole("button", {
        name: "Restore from a backup instead",
      }),
    );
    const big = new File(["{}"], "big.json", { type: "application/json" });
    Object.defineProperty(big, "size", { value: 129 * 1024 * 1024 });
    await user.upload(screen.getByLabelText(/^Backup file/), big);
    await user.type(screen.getByLabelText(/^Owner password/), "supersecret1");
    await user.type(
      screen.getByLabelText(/^Repeat owner password/),
      "supersecret1",
    );
    await user.click(screen.getByRole("button", { name: "Check backup" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/too large/);
    expect(bodies).toHaveLength(0);
  });

  it("dry-runs, shows the summary, restores and goes to /login", async () => {
    const bodies = setup((b) =>
      json(200, { ...SUMMARY, dryRun: b.dryRun === true }),
    );
    const user = userEvent.setup();
    const { container } = renderApp("/setup");
    await fill(user);
    expect(await screen.findByText("This backup is valid")).toBeInTheDocument();
    expect(screen.getByText("Household: The Smiths")).toBeInTheDocument();
    expect(screen.getByText("items: 14")).toBeInTheDocument();
    expect(bodies[0]).toMatchObject({
      dryRun: true,
      passphrase: "pp",
      ownerPassword: "supersecret1",
      restoreOidcLinks: false,
    });
    expect(await violations(container)).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Restore now" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Sign in" }),
    ).toBeInTheDocument();
    expect(bodies[1]).toMatchObject({ dryRun: false });
  });

  it("renders the form accessibly", async () => {
    setup(() => json(200, SUMMARY));
    const user = userEvent.setup();
    const { container } = renderApp("/setup");
    await user.click(
      await screen.findByRole("button", {
        name: "Restore from a backup instead",
      }),
    );
    expect(await violations(container)).toEqual([]);
  });

  it("blocks mismatching owner passwords before calling the server", async () => {
    const bodies = setup(() => json(200, SUMMARY));
    const user = userEvent.setup();
    renderApp("/setup");
    await fill(user, "different-one");
    expect(await screen.findByRole("alert")).toHaveTextContent("do not match");
    expect(bodies).toHaveLength(0);
  });

  it.each([
    [409, "restore_requires_fresh_server", /already been set up/],
    [422, "backup_decrypt_failed", /passphrase is wrong/],
    [422, "backup_checksum_mismatch", /checksum mismatch/],
    [422, "backup_version_unsupported", /format version/],
    [422, "backup_schema_newer", /newer OpenTrolley/],
  ])("maps %i %s", async (status, code, text) => {
    setup(() => json(status, { error: { code, message: "x" } }));
    const user = userEvent.setup();
    renderApp("/setup");
    await fill(user);
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(text),
    );
  });

  it("shows Dutch error text", async () => {
    setup(() =>
      json(422, { error: { code: "backup_decrypt_failed", message: "x" } }),
    );
    const user = userEvent.setup();
    renderApp("/setup", "nl");
    await user.click(
      await screen.findByRole("button", {
        name: "Liever terugzetten vanuit een back-up",
      }),
    );
    await user.upload(
      screen.getByLabelText(/^Back-upbestand/),
      new File(["{}"], "b.json"),
    );
    await user.type(
      screen.getByLabelText(/^Wachtwoord van de eigenaar/),
      "supersecret1",
    );
    await user.type(
      screen.getByLabelText(/^Herhaal wachtwoord van de eigenaar/),
      "supersecret1",
    );
    await user.click(
      screen.getByRole("button", { name: "Back-up controleren" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("wachtwoordzin");
  });
});
