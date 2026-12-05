import { Expo } from "expo-server-sdk";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";

import { errors } from "../../errors.js";
import { parseInput } from "../../http.js";
import { requireAuth } from "../auth/guards.js";
import { idParams } from "../common/core.js";
import { isAllowedPushEndpoint } from "./endpoint.js";
import { eventTypes } from "./payload.js";
import {
  getPreferences,
  preferencesInput,
  updatePreferences,
} from "./preferences.js";
import { resolveVapid } from "./vapid.js";

const base64url = z
  .string()
  .min(8)
  .max(256)
  .regex(/^[A-Za-z0-9_\-+/=]+$/, "Not a valid key.");

/** Web Push keys: p256dh is an uncompressed P-256 point (65 bytes), auth 16 bytes. */
function keyOfLength(bytes: number, first?: number) {
  return base64url.refine((value) => {
    const buf = Buffer.from(value, "base64url");
    return buf.length === bytes && (first === undefined || buf[0] === first);
  }, "Not a valid key.");
}

const webSubscriptionInput = (allowlist: readonly string[]) =>
  z.object({
    endpoint: z
      .string()
      .max(2048)
      .refine(
        (value) => isAllowedPushEndpoint(value, allowlist),
        "Endpoint is not an allowed push service.",
      ),
    keys: z.object({ p256dh: keyOfLength(65, 4), auth: keyOfLength(16) }),
    userAgent: z.string().max(300).optional(),
  });

const expoRegistrationInput = z.object({
  token: z
    .string()
    .max(200)
    .refine((t) => Expo.isExpoPushToken(t), "Not an Expo push token."),
  deviceId: z.string().min(1).max(128),
  platform: z.enum(["ios", "android"]).optional(),
});

export async function notificationRoutes(app: FastifyInstance): Promise<void> {
  const cap = app.config.notifications.maxRegistrationsPerUser;
  const webInput = webSubscriptionInput(
    app.config.notifications.endpointAllowlist,
  );
  // Registration is cheap for clients but writes rows: keep it per-user bounded.
  const registrationLimit = {
    rateLimit: {
      max: 30,
      timeWindow: 60_000,
      keyGenerator: (request: FastifyRequest) =>
        `push-register:${request.auth?.user.id ?? request.ip}`,
    },
  };

  app.get(
    "/api/v1/notifications/preferences",
    { preHandler: requireAuth },
    async (request) => ({
      ...(await getPreferences(app.prisma, request.auth!.user.id)),
      eventTypes,
      serverEnabled: app.config.notifications.enabled,
    }),
  );

  app.put(
    "/api/v1/notifications/preferences",
    { preHandler: requireAuth },
    async (request) => {
      const input = parseInput(preferencesInput, request.body);
      return {
        ...(await updatePreferences(app.prisma, request.auth!.user.id, input)),
        eventTypes,
        serverEnabled: app.config.notifications.enabled,
      };
    },
  );

  app.get(
    "/api/v1/push/web/vapid-public-key",
    { preHandler: requireAuth },
    async () => {
      if (!app.config.notifications.enabled) throw notConfigured();
      const keys = await resolveVapid(app.prisma, app.config, {
        generate: true,
      });
      if (!keys) throw notConfigured();
      return { publicKey: keys.publicKey };
    },
  );

  app.post(
    "/api/v1/push/web/subscriptions",
    { preHandler: requireAuth, config: registrationLimit },
    async (request, reply) => {
      if (!app.config.notifications.enabled) throw notConfigured();
      const input = parseInput(webInput, request.body);
      const auth = request.auth!;
      const existing = await app.prisma.webPushSubscription.findUnique({
        where: { endpoint: input.endpoint },
      });
      if (!existing || existing.userId !== auth.user.id) {
        const count = await app.prisma.webPushSubscription.count({
          where: { userId: auth.user.id },
        });
        if (count >= cap) throw limitReached();
      }
      const data = {
        userId: auth.user.id,
        sessionId: auth.session.id,
        p256dh: input.keys.p256dh,
        auth: input.keys.auth,
        userAgent: input.userAgent ?? null,
      };
      // The same browser endpoint re-registering (even for another account on
      // a shared device) is rebound to the caller.
      const row = await app.prisma.webPushSubscription.upsert({
        where: { endpoint: input.endpoint },
        create: { endpoint: input.endpoint, ...data },
        update: data,
      });
      return reply.code(existing ? 200 : 201).send({ id: row.id });
    },
  );

  app.delete(
    "/api/v1/push/web/subscriptions/:id",
    { preHandler: requireAuth },
    async (request, reply) => {
      const { id } = parseInput(idParams, request.params);
      const result = await app.prisma.webPushSubscription.deleteMany({
        where: { id, userId: request.auth!.user.id },
      });
      if (result.count === 0)
        throw errors.notFound(
          "Subscription not found.",
          "subscription_not_found",
        );
      return reply.code(204).send();
    },
  );

  app.post(
    "/api/v1/push/expo/registrations",
    { preHandler: requireAuth, config: registrationLimit },
    async (request, reply) => {
      if (!app.config.notifications.enabled) throw notConfigured();
      const input = parseInput(expoRegistrationInput, request.body);
      const auth = request.auth!;
      const existing = await app.prisma.expoPushRegistration.findUnique({
        where: {
          userId_deviceId: { userId: auth.user.id, deviceId: input.deviceId },
        },
      });
      if (!existing) {
        const count = await app.prisma.expoPushRegistration.count({
          where: { userId: auth.user.id },
        });
        if (count >= cap) throw limitReached();
      }
      const row = await app.prisma.$transaction(async (tx) => {
        // A token identifies one app install: a different account/device row
        // holding it (shared device, reinstall) is replaced.
        await tx.expoPushRegistration.deleteMany({
          where: {
            token: input.token,
            NOT: { userId: auth.user.id, deviceId: input.deviceId },
          },
        });
        const data = {
          sessionId: auth.session.id,
          token: input.token,
          platform: input.platform ?? null,
        };
        return tx.expoPushRegistration.upsert({
          where: {
            userId_deviceId: { userId: auth.user.id, deviceId: input.deviceId },
          },
          create: { userId: auth.user.id, deviceId: input.deviceId, ...data },
          update: data,
        });
      });
      return reply.code(existing ? 200 : 201).send({ id: row.id });
    },
  );

  app.delete(
    "/api/v1/push/expo/registrations/:id",
    { preHandler: requireAuth },
    async (request, reply) => {
      const { id } = parseInput(idParams, request.params);
      const result = await app.prisma.expoPushRegistration.deleteMany({
        where: { id, userId: request.auth!.user.id },
      });
      if (result.count === 0)
        throw errors.notFound(
          "Registration not found.",
          "registration_not_found",
        );
      return reply.code(204).send();
    },
  );
}

function notConfigured() {
  return errors.unavailable(
    "Push notifications are disabled on this server.",
    "push_not_configured",
  );
}

function limitReached() {
  return errors.conflict(
    "push_registration_limit",
    "Too many push registrations for this account. Remove an old device first.",
  );
}
