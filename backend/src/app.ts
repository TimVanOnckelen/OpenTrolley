import { randomUUID } from "node:crypto";

import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";

import type { Config } from "./config.js";
import { AppError } from "./errors.js";
import { createMetrics } from "./metrics.js";
import { EventBus } from "./events.js";
import { buildLoggerOptions } from "./logging.js";
import { backupRoutes } from "./modules/backup/routes.js";
import { adminRoutes } from "./modules/admin/routes.js";
import { activityRoutes } from "./modules/activity/routes.js";
import { authRoutes } from "./modules/auth/routes.js";
import { categoryRoutes } from "./modules/categories/routes.js";
import { invitationRoutes } from "./modules/invitations/routes.js";
import { memberRoutes } from "./modules/members/routes.js";
import { notificationRoutes } from "./modules/notifications/routes.js";
import { NotificationService } from "./modules/notifications/service.js";
import type { PushProviders } from "./modules/notifications/providers.js";
import { oidcRoutes } from "./modules/oidc/routes.js";
import { recoveryRoutes } from "./modules/recovery/routes.js";
import { healthRoutes } from "./modules/health/routes.js";
import { metricsRoute } from "./modules/health/metrics.js";
import { syncRoutes } from "./modules/sync/routes.js";
import { registerWebSocket } from "./modules/ws/gateway.js";
import { registerEventBus } from "./modules/common/core.js";
import { itemRoutes } from "./modules/items/routes.js";
import { listRoutes } from "./modules/lists/routes.js";
import { prismaPlugin } from "./plugins/prisma.js";
import { registerStatic } from "./plugins/static.js";
import { resolveSessionSecret } from "./secrets.js";

const PERMISSIONS_POLICY = [
  "accelerometer",
  "autoplay",
  "camera",
  "display-capture",
  "geolocation",
  "gyroscope",
  "magnetometer",
  "microphone",
  "midi",
  "payment",
  "usb",
]
  .map((feature) => `${feature}=()`)
  .join(", ");

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{8,64}$/;

export type BuildAppOptions = {
  config: Config;
  /** Defaults to the config's log level; tests pass `false`. */
  logger?: boolean;
  /** Tests capture structured logs here to assert secrets are redacted. */
  logStream?: NodeJS.WritableStream;
  /** Tests inject fake Web Push / Expo senders here. */
  pushProviders?: PushProviders;
  /** Tests enumerate every registered route (authorization matrix). */
  onRoute?: (route: { method: string; url: string }) => void;
};

export async function buildApp({
  config,
  logger,
  logStream,
  pushProviders,
  onRoute,
}: BuildAppOptions): Promise<FastifyInstance> {
  const hops = config.trustProxy;
  const loggerFlags = { clientIp: config.logClientIp };
  const app: FastifyInstance = Fastify({
    logger:
      logger === false
        ? false
        : logStream
          ? {
              ...buildLoggerOptions(config.logLevel, loggerFlags),
              stream: logStream,
            }
          : buildLoggerOptions(config.logLevel, loggerFlags),
    // Propagate a caller-supplied id (reverse proxy / client) when it is
    // well-formed, else generate one. Logged as `reqId`, echoed as x-request-id.
    genReqId: (request) => {
      const given = request.headers["x-request-id"];
      return typeof given === "string" && REQUEST_ID_PATTERN.test(given)
        ? given
        : randomUUID();
    },
    // A number means "trust this many proxy hops"; lists are IPs/CIDRs.
    trustProxy:
      typeof hops === "number"
        ? (_address: string, hop: number) => hop < hops
        : hops,
    bodyLimit: 1024 * 1024,
  });

  if (onRoute) {
    app.addHook("onRoute", (route) => {
      for (const method of [route.method].flat()) {
        onRoute({ method, url: route.url });
      }
    });
  }

  app.decorate("config", config);
  app.decorate(
    "metrics",
    createMetrics(() => app),
  );
  app.decorate("sessionSecret", await resolveSessionSecret(config));

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", "data:", "blob:"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        connectSrc: ["'self'"],
        workerSrc: ["'self'"],
        manifestSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        upgradeInsecureRequests: null,
      },
    },
    hsts: config.cookieSecure,
  });
  await app.register(cookie);
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: (_request, context) =>
      new AppError(
        429,
        "rate_limited",
        "Too many requests. Try again later.",
        { retryAfterSeconds: Math.ceil(context.ttl / 1000) },
        { "retry-after": String(Math.ceil(context.ttl / 1000)) },
      ),
  });
  await app.register(prismaPlugin, { databaseUrl: config.databaseUrl });
  const events = new EventBus((error, event) =>
    app.log.warn({ err: error, event }, "event handler failed"),
  );
  app.decorate("events", events);
  registerEventBus(app.prisma, events);
  const notifications = new NotificationService(
    app.prisma,
    config,
    app.log,
    pushProviders,
  );
  app.decorate("notifications", notifications);
  notifications.observers = {
    delivery: (result) => app.metrics.notificationDeliveries.inc({ result }),
    provider: (provider, result) =>
      app.metrics.pushProvider.inc({ provider, result }),
  };
  notifications.subscribe(events);
  app.addHook("onClose", async () => {
    await notifications.stop();
  });

  app.addHook("onRequest", async (request) => {
    request.metricsStart = process.hrtime.bigint();
  });
  app.addHook("onSend", async (request, reply) => {
    reply.header("x-request-id", request.id);
  });
  app.addHook("onResponse", async (request, reply) => {
    if (request.metricsStart === undefined) return;
    const seconds =
      Number(process.hrtime.bigint() - request.metricsStart) / 1e9;
    app.metrics.httpDuration.observe(
      {
        method: request.method,
        // Route pattern, never the raw URL (bounded cardinality, no ids).
        route: request.routeOptions?.url ?? "unmatched",
        status: String(reply.statusCode),
      },
      seconds,
    );
  });

  // Nothing in the PWA or admin UI needs powerful browser features; deny them
  // so an injected script or embedded frame cannot request them.
  app.addHook("onSend", async (_request, reply) => {
    reply.header("Permissions-Policy", PERMISSIONS_POLICY);
  });

  // API responses carry tokens and per-user data: never let browsers or
  // intermediaries cache them.
  app.addHook("onSend", async (request, reply) => {
    if (request.url.startsWith("/api/") && !reply.hasHeader("cache-control")) {
      reply.header("Cache-Control", "no-store");
    }
  });

  app.setErrorHandler((error: FastifyError | AppError, request, reply) => {
    if (error instanceof AppError) {
      for (const [name, value] of Object.entries(error.headers ?? {}))
        reply.header(name, value);
      return reply.code(error.statusCode).send(error.toBody());
    }
    // Unique-constraint race (e.g. two clients creating the same client id).
    if ((error as { code?: string }).code === "P2002") {
      return reply.code(409).send({
        error: {
          code: "id_exists",
          message: "An entity with this id already exists.",
        },
      });
    }
    const status = error.statusCode ?? 500;
    if (status >= 500) {
      request.log.error({ err: error }, "unhandled error");
      return reply.code(500).send({
        error: { code: "internal_error", message: "Internal server error." },
      });
    }
    // Fastify-level client errors (bad JSON, payload too large, ...).
    return reply.code(status).send({
      error: {
        code: error.code?.toLowerCase() ?? "bad_request",
        message: error.message,
      },
    });
  });

  await app.register(healthRoutes);
  await app.register(metricsRoute);
  await app.register(authRoutes);
  await app.register(listRoutes);
  await app.register(itemRoutes);
  await app.register(categoryRoutes);
  await app.register(activityRoutes);
  await app.register(invitationRoutes);
  await app.register(memberRoutes);
  await app.register(recoveryRoutes);
  await app.register(oidcRoutes);
  await app.register(notificationRoutes);
  await app.register(syncRoutes);
  await registerWebSocket(app);
  await app.register(adminRoutes);
  await app.register(backupRoutes);
  await registerStatic(app, config);

  return app;
}
