import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { collectBackup } from "../modules/backup/export.js";
import { decryptBackup, encryptBackup } from "../modules/backup/crypto.js";
import {
  CURRENT_FORMAT_VERSION,
  canonicalJson,
  computeChecksum,
  upgradeData,
  verifyBackup,
} from "../modules/backup/format.js";
import { openBackup, restoreBackup } from "../modules/backup/restore.js";
import { addMember, call, loginAs, setupOwner, type Actor } from "./actors.js";
import {
  GOOD_PASSWORD,
  TEST_DATABASE_URL,
  createTestApp,
  json,
  migrateTestDatabase,
  assertTestDatabase,
  resetDatabase,
  setupBody,
} from "./helpers.js";

const NEW_PASSWORD = "a brand new passphrase 42";
const FIXED = new Date("2026-01-02T03:04:05.000Z");

describe("backup format (unit)", () => {
  const meta = {
    format: "opentrolley-backup" as const,
    formatVersion: 1,
    appVersion: "0.0.0",
    schemaMigration: "x",
    catalogVersion: "1.0.0",
    createdAt: FIXED.toISOString(),
    includesOidcLinks: false,
  };

  it("canonicalizes key order", () => {
    expect(
      canonicalJson({ b: 1, a: { d: [2, { z: 1, y: 2 }], c: null } }),
    ).toBe('{"a":{"c":null,"d":[2,{"y":2,"z":1}]},"b":1}');
    expect(computeChecksum(meta, { a: 1, b: 2 })).toBe(
      computeChecksum(meta, { b: 2, a: 1 }),
    );
  });

  it("rejects garbage, missing checksum and future versions", () => {
    expect(() => verifyBackup([])).toThrow(/not an OpenTrolley backup/);
    expect(() => verifyBackup({ ...meta, data: {} })).toThrow(
      /checksum|header/,
    );
    const future = { ...meta, formatVersion: CURRENT_FORMAT_VERSION + 1 };
    expect(() =>
      verifyBackup({
        ...future,
        checksum: { algorithm: "sha256", value: computeChecksum(future, {}) },
        data: {},
      }),
    ).toThrow(/newer than this server supports/);
  });

  it("runs the upgrade chain and refuses gaps", () => {
    const steps = {
      0: (data: unknown) => ({ ...(data as object), step0: true }),
      1: (data: unknown) => ({ ...(data as object), step1: true }),
    };
    expect(upgradeData({}, 0, steps, 2)).toEqual({ step0: true, step1: true });
    expect(() => upgradeData({}, 0, { 1: steps[1] }, 2)).toThrow(
      /No upgrade path/,
    );
  });

  it("refuses absurdly deep JSON instead of overflowing the stack", () => {
    let nested: unknown = 1;
    for (let i = 0; i < 5000; i++) nested = [nested];
    expect(() => canonicalJson(nested)).toThrow(/nested too deeply/);
  });

  it("only resets databases that look like test databases", () => {
    expect(() =>
      assertTestDatabase("postgresql://u:p@h:5432/ot_x"),
    ).not.toThrow();
    expect(() =>
      assertTestDatabase("postgresql://u:p@h:5432/opentrolley_test"),
    ).not.toThrow();
    expect(() =>
      assertTestDatabase("postgresql://u:p@h:5432/opentrolley"),
    ).toThrow(/Refusing/);
    expect(() => assertTestDatabase(undefined)).toThrow(/Refusing/);
  });

  it("encrypts with AES-256-GCM and rejects wrong passphrases and tampering", async () => {
    const envelope = await encryptBackup(
      '{"hello":"world"}',
      "correct passphrase",
    );
    expect(envelope.cipher).toBe("aes-256-gcm");
    expect(envelope.kdf).toBe("scrypt");
    await expect(decryptBackup(envelope, "correct passphrase")).resolves.toBe(
      '{"hello":"world"}',
    );
    await expect(decryptBackup(envelope, "wrong passphrase")).rejects.toThrow(
      /wrong passphrase/,
    );
    await expect(
      decryptBackup(
        { ...envelope, iv: "AAAAAAAAAAAAAAAA" },
        "correct passphrase",
      ),
    ).rejects.toThrow(/wrong passphrase/);
    // A truncated GCM tag must not be accepted (tag-length forgery).
    await expect(
      decryptBackup(
        { ...envelope, tag: envelope.tag.slice(0, 8) },
        "correct passphrase",
      ),
    ).rejects.toThrow(/invalid/);
    // Hostile KDF parameters are refused before any key derivation.
    await expect(
      decryptBackup(
        { ...envelope, kdfParams: { ...envelope.kdfParams, N: 2 ** 30 } },
        "x",
      ),
    ).rejects.toThrow(/invalid/);
  });
});

describe.skipIf(!TEST_DATABASE_URL)(
  "backup and fresh-server restore (integration, PostgreSQL)",
  () => {
    let app: FastifyInstance;
    let owner: Actor;
    let editor: Actor;
    let householdId: string;

    beforeAll(async () => {
      migrateTestDatabase();
      app = await createTestApp({ BACKUP_MAX_BYTES: String(1024 * 1024) });
    });
    afterAll(async () => {
      await app.close();
    });

    async function seed(): Promise<void> {
      owner = await setupOwner(app);
      editor = await addMember(app, owner, "editor");
      householdId = (await app.prisma.household.findFirstOrThrow()).id;
      const list = json(
        await call(app, editor, "POST", "/api/v1/lists", { name: "Groceries" }),
      );
      const second = json(
        await call(app, editor, "POST", "/api/v1/lists", { name: "Hardware" }),
      );
      for (const name of ["Milk", "Bread", "Cheese"]) {
        const response = await call(
          app,
          editor,
          "POST",
          `/api/v1/lists/${list.id}/items`,
          { name, quantity: "2.5", note: "secret note" },
        );
        expect([200, 201]).toContain(response.statusCode);
      }
      await call(app, editor, "POST", `/api/v1/lists/${second.id}/items`, {
        name: "Hammer",
      });
      const item = await app.prisma.shoppingItem.findFirstOrThrow({
        where: { name: "Bread" },
      });
      await call(app, editor, "POST", `/api/v1/items/${item.id}/check`, {});
      await app.prisma.favorite.create({
        data: {
          householdId,
          userId: editor.id,
          key: "n:milk",
          name: "Milk",
          unit: "l",
        },
      });
      await app.prisma.notificationPreference.create({
        data: {
          userId: editor.id,
          enabled: true,
          events: { item_added: false },
          includeNames: true,
        },
      });
      await app.prisma.setting.create({
        data: { key: "retention.activityDays", value: "120" },
      });
      // Secrets that must never appear in a backup.
      await app.prisma.setting.createMany({
        data: [
          { key: "push.vapidPrivateKey", value: "VAPID-PRIVATE-SECRET" },
          { key: "push.vapidPublicKey", value: "VAPID-PUBLIC" },
          { key: "push.expoAccessToken", value: "EXPO-ACCESS-SECRET" },
        ],
      });
      const session = await app.prisma.session.findFirstOrThrow({
        where: { userId: editor.id },
      });
      await app.prisma.webPushSubscription.create({
        data: {
          userId: editor.id,
          sessionId: session.id,
          endpoint: "https://push.example/ENDPOINT-SECRET",
          p256dh: "P256DH-SECRET",
          auth: "AUTH-SECRET",
        },
      });
      await app.prisma.expoPushRegistration.create({
        data: {
          userId: editor.id,
          sessionId: session.id,
          deviceId: "dev",
          token: "ExponentPushToken[EXPO-TOKEN-SECRET]",
        },
      });
      await call(app, owner, "POST", "/api/v1/invitations", { role: "viewer" });
      await app.prisma.externalIdentity.create({
        data: {
          userId: editor.id,
          issuer: "https://idp.example",
          subject: "sub-123",
          email: "editor@example.com",
        },
      });
    }

    beforeEach(async () => {
      await resetDatabase();
      await seed();
    });

    const exportFile = async (body: Record<string, unknown> = {}) => {
      const response = await call(
        app,
        owner,
        "POST",
        "/api/v1/admin/backup/export",
        body,
      );
      expect(response.statusCode).toBe(200);
      return response;
    };

    it("exports an owner-only, no-store, attachment download", async () => {
      expect(
        (await call(app, null, "POST", "/api/v1/admin/backup/export", {}))
          .statusCode,
      ).toBe(401);
      const admin = await addMember(app, owner, "admin");
      expect(
        (await call(app, admin, "POST", "/api/v1/admin/backup/export", {}))
          .statusCode,
      ).toBe(403);
      expect(
        (await call(app, editor, "POST", "/api/v1/admin/backup/export", {}))
          .statusCode,
      ).toBe(403);
      const response = await exportFile();
      expect(response.headers["content-disposition"]).toMatch(
        /attachment; filename="opentrolley-backup-.*\.json"/,
      );
      expect(response.headers["cache-control"]).toBe("no-store");
      const doc = json(response);
      expect(doc.format).toBe("opentrolley-backup");
      expect(doc.formatVersion).toBe(CURRENT_FORMAT_VERSION);
      expect(doc.schemaMigration).toMatch(/^\d{14}_/);
      expect(doc.checksum.algorithm).toBe("sha256");
      expect(doc.data.items).toHaveLength(4);
      expect(doc.data.users).toHaveLength(3);
      expect(doc.data.settings).toEqual([
        { key: "retention.activityDays", value: "120" },
      ]);
    });

    it("never contains credentials, tokens, push data or OIDC links by default", async () => {
      const text = (await exportFile()).body;
      for (const secret of [
        "$argon2",
        "passwordHash",
        "tokenHash",
        "VAPID-PRIVATE-SECRET",
        "VAPID-PUBLIC",
        "EXPO-ACCESS-SECRET",
        "ENDPOINT-SECRET",
        "P256DH-SECRET",
        "AUTH-SECRET",
        "EXPO-TOKEN-SECRET",
        "sub-123",
        "idp.example",
        owner.cookie,
        GOOD_PASSWORD,
      ]) {
        expect(text).not.toContain(secret);
      }
      const withLinks = await exportFile({ includeOidcLinks: true });
      expect(json(withLinks).includesOidcLinks).toBe(true);
      expect(withLinks.body).toContain("sub-123");
      expect(withLinks.body).not.toContain("$argon2");
    });

    it("round-trips onto a fresh server with identical canonical data", async () => {
      const first = json(await exportFile());
      const before = await collectBackup(app.prisma, { now: FIXED });
      await resetDatabase();

      const summary = await restoreBackup(app.prisma, app.config, first, {
        ownerPassword: NEW_PASSWORD,
      });
      expect(summary.counts.items).toBe(4);
      expect(summary.counts.users).toBe(2);
      expect(summary.warnings.join(" ")).toMatch(/without a password/);

      const after = await collectBackup(app.prisma, { now: FIXED });
      const strip = (d: typeof before.data) => ({ ...d, sync: undefined });
      expect(canonicalJson(strip(after.data))).toBe(
        canonicalJson(strip(before.data)),
      );
      expect(after.meta).toEqual(before.meta);
      // The checksum of a second export differs only through the sync horizon.
      expect(BigInt(after.data.sync.purgedThroughSeq)).toBe(
        BigInt(after.data.sync.lastSeq),
      );
      expect(BigInt(after.data.sync.lastSeq)).toBeGreaterThan(
        BigInt(before.data.sync.lastSeq),
      );
    });

    it("restores accounts without passwords, sessions, push, invites or OIDC links", async () => {
      const doc = json(await exportFile({ includeOidcLinks: true }));
      const oldCookie = owner.cookie;
      await resetDatabase();
      await restoreBackup(app.prisma, app.config, doc, {
        ownerPassword: NEW_PASSWORD,
      });

      expect(
        json(await app.inject({ method: "GET", url: "/api/v1/setup/status" }))
          .setupRequired,
      ).toBe(false);
      expect(await app.prisma.session.count()).toBe(0);
      expect(await app.prisma.invitation.count()).toBe(0);
      expect(await app.prisma.recoveryGrant.count()).toBe(0);
      expect(await app.prisma.webPushSubscription.count()).toBe(0);
      expect(await app.prisma.expoPushRegistration.count()).toBe(0);
      expect(await app.prisma.externalIdentity.count()).toBe(0);
      expect(await app.prisma.setting.count()).toBe(1);
      // The old browser session no longer works.
      const stale = await app.inject({
        method: "GET",
        url: "/api/v1/auth/session",
        headers: { cookie: `ot_session=${oldCookie}` },
      });
      expect(stale.statusCode).toBe(401);
      // Old password does not work; the supplied owner password does.
      expect(
        (
          await app.inject({
            method: "POST",
            url: "/api/v1/auth/login",
            payload: { email: "owner@example.com", password: GOOD_PASSWORD },
          })
        ).statusCode,
      ).toBe(401);
      const restored = await loginAs(app, "owner@example.com", NEW_PASSWORD);
      expect(restored.role).toBe("owner");
      // Other members have no password until an admin issues recovery.
      expect(
        (
          await app.inject({
            method: "POST",
            url: "/api/v1/auth/login",
            payload: { email: "editor@example.com", password: GOOD_PASSWORD },
          })
        ).statusCode,
      ).toBe(401);
      expect(
        await app.prisma.user.count({ where: { passwordHash: null } }),
      ).toBe(1);
      const recovery = await call(
        app,
        restored,
        "POST",
        `/api/v1/members/${editor.id}/recovery-links`,
        {},
      );
      expect(recovery.statusCode).toBeLessThan(300);
    });

    it("can opt in to restoring OIDC links", async () => {
      const doc = json(await exportFile({ includeOidcLinks: true }));
      await resetDatabase();
      const summary = await restoreBackup(app.prisma, app.config, doc, {
        ownerPassword: NEW_PASSWORD,
        restoreOidcLinks: true,
      });
      expect(summary.counts.externalIdentities).toBe(1);
      expect(await app.prisma.externalIdentity.count()).toBe(1);
    });

    it("forces clients to resync and keeps issuing higher sequence numbers", async () => {
      const pull = await call(app, editor, "GET", "/api/v1/sync/pull?cursor=0");
      const cursor = json(pull).cursor as string;
      expect(BigInt(cursor)).toBeGreaterThan(0n);
      const doc = json(await exportFile());
      await resetDatabase();
      await restoreBackup(app.prisma, app.config, doc, {
        ownerPassword: NEW_PASSWORD,
      });
      const restoredOwner = await loginAs(
        app,
        "owner@example.com",
        NEW_PASSWORD,
      );
      const stale = await call(
        app,
        restoredOwner,
        "GET",
        `/api/v1/sync/pull?cursor=${cursor}`,
      );
      expect(stale.statusCode).toBe(410);
      expect(json(stale).error.code).toBe("resync_required");
      const fresh = await call(
        app,
        restoredOwner,
        "GET",
        "/api/v1/sync/pull?cursor=0",
      );
      expect(fresh.statusCode).toBe(200);
      expect(json(fresh).changes.length).toBeGreaterThan(0);
      // New writes continue above the horizon.
      const created = await call(app, restoredOwner, "POST", "/api/v1/lists", {
        name: "After restore",
      });
      expect(created.statusCode).toBe(201);
      const seq = await app.prisma.householdSeq.findFirstOrThrow();
      expect(seq.lastSeq).toBeGreaterThan(seq.purgedThroughSeq);
    });

    it("refuses a non-fresh server and keeps data untouched", async () => {
      const doc = json(await exportFile());
      await expect(
        restoreBackup(app.prisma, app.config, doc, {
          ownerPassword: NEW_PASSWORD,
        }),
      ).rejects.toMatchObject({ code: "restore_requires_fresh_server" });
      const response = await app.inject({
        method: "POST",
        url: "/api/v1/setup/restore",
        payload: { backup: doc, ownerPassword: NEW_PASSWORD },
      });
      expect(response.statusCode).toBe(409);
      expect(json(response).error.code).toBe("restore_requires_fresh_server");
      expect(await app.prisma.user.count()).toBe(2);
    });

    it("restores through the setup endpoint, with dry-run support", async () => {
      const doc = json(await exportFile());
      await resetDatabase();
      const url = "/api/v1/setup/restore";
      const dry = await app.inject({
        method: "POST",
        url,
        payload: { backup: doc, ownerPassword: NEW_PASSWORD, dryRun: true },
      });
      expect(dry.statusCode).toBe(200);
      expect(json(dry).dryRun).toBe(true);
      expect(await app.prisma.user.count()).toBe(0);
      const missingPassword = await app.inject({
        method: "POST",
        url,
        payload: { backup: doc },
      });
      expect(missingPassword.statusCode).toBe(400);
      const weak = await app.inject({
        method: "POST",
        url,
        payload: { backup: doc, ownerPassword: "short" },
      });
      expect(weak.statusCode).toBe(400);
      const done = await app.inject({
        method: "POST",
        url,
        payload: { backup: doc, ownerPassword: NEW_PASSWORD },
      });
      expect(done.statusCode).toBe(200);
      expect(json(done).counts.lists).toBe(2);
      expect(json(done).dryRun).toBe(false);
      const again = await app.inject({
        method: "POST",
        url,
        payload: { backup: doc, ownerPassword: NEW_PASSWORD },
      });
      expect(again.statusCode).toBe(409);
    });

    it("rejects corrupted or tampered backups before writing anything", async () => {
      const text = (await exportFile()).body;
      await resetDatabase();
      const tampered = JSON.parse(text.replace('"Milk"', '"Mi1k"'));
      await expect(
        restoreBackup(app.prisma, app.config, tampered, {
          ownerPassword: NEW_PASSWORD,
        }),
      ).rejects.toMatchObject({ code: "backup_checksum_mismatch" });
      const meta = JSON.parse(text);
      meta.appVersion = "9.9.9";
      await expect(
        restoreBackup(app.prisma, app.config, meta, {
          ownerPassword: NEW_PASSWORD,
        }),
      ).rejects.toMatchObject({ code: "backup_checksum_mismatch" });
      const noChecksum = JSON.parse(text);
      delete noChecksum.checksum;
      await expect(
        restoreBackup(app.prisma, app.config, noChecksum, {
          ownerPassword: NEW_PASSWORD,
        }),
      ).rejects.toMatchObject({ code: "backup_invalid" });
      expect(await app.prisma.user.count()).toBe(0);
      expect(await app.prisma.serverState.count()).toBe(0);
    });

    /** Re-signs a modified document so only the targeted check can fail. */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const resign = (mutate: (doc: Record<string, any>) => void) => {
      const doc = JSON.parse(lastText);
      mutate(doc);
      const { checksum: _c, data, ...meta } = doc;
      void _c;
      doc.checksum = {
        algorithm: "sha256",
        value: computeChecksum(meta as never, data),
      };
      return doc;
    };
    let lastText = "";

    it("rejects unknown future versions, newer schemas and inconsistent data", async () => {
      lastText = (await exportFile()).body;
      await resetDatabase();
      const opts = { ownerPassword: NEW_PASSWORD };

      const future = resign((d) => (d.formatVersion = 99));
      await expect(
        restoreBackup(app.prisma, app.config, future, opts),
      ).rejects.toMatchObject({ code: "backup_version_unsupported" });

      const olderUnknown = resign((d) => (d.formatVersion = 0));
      await expect(
        restoreBackup(app.prisma, app.config, olderUnknown, opts),
      ).rejects.toMatchObject({ code: "backup_version_unsupported" });
      // ...but an upgrade chain makes an older version restorable.
      await expect(
        openBackup(olderUnknown, { upgraders: { 0: (data) => data } }),
      ).resolves.toBeDefined();

      const newer = resign(
        (d) => (d.schemaMigration = "99999999999999_future"),
      );
      await expect(
        restoreBackup(app.prisma, app.config, newer, opts),
      ).rejects.toMatchObject({ code: "backup_schema_newer" });

      const dangling = resign(
        (d) => (d.data.items[0].listId = d.data.users[0].id),
      );
      await expect(
        restoreBackup(app.prisma, app.config, dangling, opts),
      ).rejects.toMatchObject({ code: "backup_invalid" });

      const noOwner = resign(
        (d) =>
          (d.data.users.find((u: { role: string }) => u.role === "owner").role =
            "viewer"),
      );
      await expect(
        restoreBackup(app.prisma, app.config, noOwner, opts),
      ).rejects.toMatchObject({ code: "backup_invalid" });

      const malformed = resign((d) => (d.data.items[0].id = "not-a-uuid"));
      const error = await restoreBackup(
        app.prisma,
        app.config,
        malformed,
        opts,
      ).then(
        () => {
          throw new Error("expected restore to fail");
        },
        (e: unknown) => e as { code: string; details: unknown },
      );
      expect(error.code).toBe("backup_invalid");
      expect(JSON.stringify(error.details)).not.toContain("not-a-uuid");
      expect(await app.prisma.user.count()).toBe(0);
    });

    it("is all-or-nothing when the database rejects a row mid-restore", async () => {
      lastText = (await exportFile()).body;
      await resetDatabase();
      // A NUL byte passes validation but PostgreSQL refuses it in text columns,
      // after users, lists and categories were already inserted.
      const poisoned = resign((d) => (d.data.items[1].name = "bad\u0000name"));
      await expect(
        restoreBackup(app.prisma, app.config, poisoned, {
          ownerPassword: NEW_PASSWORD,
        }),
      ).rejects.toBeDefined();
      for (const count of [
        app.prisma.user.count(),
        app.prisma.household.count(),
        app.prisma.shoppingList.count(),
        app.prisma.category.count(),
        app.prisma.serverState.count(),
        app.prisma.householdSeq.count(),
      ]) {
        expect(await count).toBe(0);
      }
      // The server is still fresh: setup works.
      await setupOwner(app);
    });

    it("supports passphrase-encrypted backups", async () => {
      const response = await exportFile({ passphrase: "hunter2 hunter2" });
      expect(response.headers["content-disposition"]).toMatch(/\.enc\.json/);
      const envelope = json(response);
      expect(envelope.format).toBe("opentrolley-backup-encrypted");
      expect(response.body).not.toContain("Milk");
      expect(response.body).not.toContain("owner@example.com");
      await resetDatabase();
      const opts = { ownerPassword: NEW_PASSWORD };
      await expect(
        restoreBackup(app.prisma, app.config, envelope, opts),
      ).rejects.toMatchObject({ code: "backup_encrypted" });
      await expect(
        restoreBackup(app.prisma, app.config, envelope, {
          ...opts,
          passphrase: "wrong passphrase",
        }),
      ).rejects.toMatchObject({ code: "backup_decrypt_failed" });
      expect(await app.prisma.user.count()).toBe(0);
      const summary = await restoreBackup(app.prisma, app.config, envelope, {
        ...opts,
        passphrase: "hunter2 hunter2",
      });
      expect(summary.counts.items).toBe(4);
    });

    it("lets exactly one of two concurrent restore/setup requests win", async () => {
      const doc = json(await exportFile());
      await resetDatabase();
      const [a, b] = await Promise.all([
        app.inject({
          method: "POST",
          url: "/api/v1/setup/restore",
          payload: { backup: doc, ownerPassword: NEW_PASSWORD },
        }),
        app.inject({
          method: "POST",
          url: "/api/v1/setup",
          payload: setupBody(),
        }),
      ]);
      const codes = [a.statusCode, b.statusCode].sort();
      expect(codes[0]).toBeLessThan(300);
      expect(codes[1]).toBe(409);
      expect(await app.prisma.household.count()).toBe(1);
      expect(
        await app.prisma.membership.count({ where: { role: "owner" } }),
      ).toBe(1);
    });

    it("bounds malformed and oversized uploads", async () => {
      await resetDatabase();
      const url = "/api/v1/setup/restore";
      const post = (payload: unknown) =>
        app.inject({
          method: "POST",
          url,
          payload: payload as object,
        });
      expect((await post({ backup: "text" })).statusCode).toBe(400);
      expect((await post({ backup: [1, 2] })).statusCode).toBe(400);
      expect((await post({ backup: {} })).statusCode).toBe(422);
      expect(
        (
          await app.inject({
            method: "POST",
            url,
            headers: { "content-type": "application/json" },
            payload: "{not json",
          })
        ).statusCode,
      ).toBe(400);
      const huge = await post({
        backup: { padding: "x".repeat(2 * 1024 * 1024) },
      });
      expect(huge.statusCode).toBe(413);
      // No URL in a backup is ever fetched or executed: strings stay strings.
      expect(await app.prisma.user.count()).toBe(0);
    });
  },
);
