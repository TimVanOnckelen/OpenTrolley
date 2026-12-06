import { createHash } from "node:crypto";

import type { Prisma, PrismaClient } from "@prisma/client";
import type { FastifyBaseLogger } from "fastify";

import type { Config } from "../../config.js";
import type { EventBus } from "../../events.js";
import { effective, loadStored } from "../settings/service.js";
import { findSetting } from "../settings/registry.js";
import {
  addToSummary,
  buildPayload,
  notificationTypeOf,
  type DeliverySummary,
  type NotificationEventType,
  type PushPayload,
} from "./payload.js";
import { isAllowedPushEndpoint } from "./endpoint.js";
import { resolvePreferences } from "./preferences.js";
import { defaultProviders, type PushProviders } from "./providers.js";
import { resolveVapid } from "./vapid.js";

const STALE_SENDING_MS = 5 * 60_000;
const RECEIPT_DELAY_MS = 15 * 60_000;
const RECEIPT_GIVE_UP_MS = 24 * 3_600_000;
const DELIVERY_RETENTION_MS = 7 * 24 * 3_600_000;
const BASE_BACKOFF_MS = 30_000;
/** Web push messages are useless after a day; the push service may drop them sooner. */
const WEB_TTL_SECONDS = 24 * 3600;
/** First run for a household only looks back this far, never at old history. */
const FIRST_RUN_LOOKBACK_MS = 5 * 60_000;

/** Short opaque Web Push `Topic` (<=32 base64url chars) so a newer message replaces an older one per list. */
export function topicFor(listId: string | null): string {
  return createHash("sha256")
    .update(listId ?? "household")
    .digest("base64url")
    .slice(0, 32);
}

function errorStatus(error: unknown): number | undefined {
  const status = (error as { statusCode?: unknown })?.statusCode;
  return typeof status === "number" ? status : undefined;
}

type SessionLiveness = {
  kind: string;
  revokedAt: Date | null;
  expiresAt: Date;
  refreshExpiresAt: Date | null;
};

function sessionIsLive(session: SessionLiveness, now: Date): boolean {
  if (session.revokedAt) return false;
  return session.kind === "mobile"
    ? !!session.refreshExpiresAt && session.refreshExpiresAt > now
    : session.expiresAt > now;
}

type Row = Prisma.NotificationDeliveryGetPayload<object>;

export class NotificationService {
  private chains = new Map<string, Promise<void>>();
  private timer: NodeJS.Timeout | undefined;
  private ticking = false;
  private lastCleanup = 0;
  /** Optional observers (metrics); never receive identifiers or content. */
  observers: {
    delivery: (result: "sent" | "skipped" | "retry" | "failed") => void;
    provider: (
      provider: "web" | "expo",
      result: "ok" | "gone" | "rejected" | "error",
    ) => void;
  } = { delivery: () => undefined, provider: () => undefined };

  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: Config,
    private readonly log: FastifyBaseLogger,
    public providers: PushProviders = defaultProviders,
  ) {}

  /** Wires the pipeline to the event bus (done in buildApp; no timers). */
  subscribe(events: EventBus): void {
    if (!this.config.notifications.enabled) return;
    events.on("sync.changed", ({ householdId }) =>
      this.enqueue(householdId, () => this.deriveFromActivity(householdId)),
    );
    events.on("member.joined", (payload) =>
      this.enqueue(payload.householdId, () => this.deriveMemberJoined(payload)),
    );
  }

  /** Starts the delivery worker (server bootstrap only) and prepares VAPID keys. */
  async start(): Promise<void> {
    if (!this.config.notifications.enabled) return;
    await resolveVapid(this.prisma, this.config, { generate: true }).catch(
      (error: unknown) => this.log.warn({ err: error }, "VAPID setup failed"),
    );
    this.timer = setInterval(
      () => void this.tick(),
      this.config.notifications.workerIntervalMs,
    );
    this.timer.unref();
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    await this.drain();
  }

  /** Resolves when all event-derived work queued so far has finished (tests, shutdown). */
  async drain(): Promise<void> {
    await Promise.all([...this.chains.values()]);
  }

  private enqueue(householdId: string, job: () => Promise<void>): void {
    const previous = this.chains.get(householdId) ?? Promise.resolve();
    const next = previous
      .then(job)
      .catch((error: unknown) =>
        this.log.warn({ err: error }, "notification derivation failed"),
      )
      .finally(() => {
        if (this.chains.get(householdId) === next)
          this.chains.delete(householdId);
      });
    this.chains.set(householdId, next);
  }

  // --- derivation: activity log -> debounced deliveries ---------------------

  /** Users of a household that can receive anything at all (have a registration). */
  private async candidates(householdId: string) {
    const members = await this.prisma.membership.findMany({
      where: {
        householdId,
        user: {
          disabledAt: null,
          OR: [
            { webPushSubscriptions: { some: {} } },
            { expoRegistrations: { some: {} } },
          ],
        },
      },
      select: {
        userId: true,
        role: true,
        user: { select: { notificationPreference: true } },
      },
    });
    return members.map((m) => ({
      userId: m.userId,
      role: m.role,
      prefs: resolvePreferences(m.user.notificationPreference),
    }));
  }

  async deriveFromActivity(householdId: string): Promise<void> {
    const cursor = await this.prisma.notificationCursor.findUnique({
      where: { householdId },
    });
    const events = await this.prisma.activityEvent.findMany({
      where: {
        householdId,
        serverSeq: { gt: cursor?.lastSeq ?? 0n },
        ...(cursor
          ? {}
          : {
              createdAt: { gte: new Date(Date.now() - FIRST_RUN_LOOKBACK_MS) },
            }),
      },
      orderBy: { serverSeq: "asc" },
      take: 500,
    });
    if (events.length === 0) return;
    const lastSeq = events[events.length - 1]!.serverSeq;

    const relevant = events.filter((e) => notificationTypeOf(e.action));
    if (relevant.length > 0) {
      const people = await this.candidates(householdId);
      if (people.length > 0) {
        const listIds = [
          ...new Set(relevant.map((e) => e.listId).filter((v) => v !== null)),
        ];
        const lists = await this.prisma.shoppingList.findMany({
          where: { householdId, id: { in: listIds } },
          select: { id: true, name: true },
        });
        const listNames = new Map(lists.map((l) => [l.id, l.name]));
        for (const e of relevant) {
          const type = notificationTypeOf(e.action)!;
          const summary = (e.summary ?? {}) as { name?: unknown };
          const itemName =
            e.targetType === "item" && typeof summary.name === "string"
              ? summary.name
              : undefined;
          const listName =
            (e.listId ? listNames.get(e.listId) : undefined) ??
            (e.targetType === "list" && typeof summary.name === "string"
              ? summary.name
              : "");
          for (const p of people) {
            if (p.userId === e.actorId) continue; // NOTIFY-02
            if (!p.prefs.enabled || !p.prefs.events[type]) continue;
            await this.collapse({
              userId: p.userId,
              householdId,
              listId: e.listId,
              listName,
              type,
              name: p.prefs.includeNames ? itemName : undefined,
            });
          }
        }
      }
    }
    await this.prisma.notificationCursor.upsert({
      where: { householdId },
      create: { householdId, lastSeq },
      update: { lastSeq },
    });
    if (events.length === 500) await this.deriveFromActivity(householdId);
  }

  async deriveMemberJoined(input: {
    householdId: string;
    userId: string;
  }): Promise<void> {
    const people = await this.candidates(input.householdId);
    for (const p of people) {
      if (p.userId === input.userId) continue;
      // Membership changes are only relevant to those who manage members.
      if (p.role !== "owner" && p.role !== "admin") continue;
      if (!p.prefs.enabled || !p.prefs.events.member_changes) continue;
      await this.collapse({
        userId: p.userId,
        householdId: input.householdId,
        listId: null,
        listName: "",
        type: "member_changes",
      });
    }
  }

  /** Adds an event to the user's pending delivery for the list, or opens one. */
  private async collapse(input: {
    userId: string;
    householdId: string;
    listId: string | null;
    listName: string;
    type: NotificationEventType;
    name?: string | undefined;
  }): Promise<void> {
    const pending = await this.prisma.notificationDelivery.findFirst({
      where: {
        userId: input.userId,
        listId: input.listId,
        status: "pending",
      },
      orderBy: { createdAt: "desc" },
    });
    if (pending) {
      const summary = pending.summary as unknown as DeliverySummary;
      addToSummary(summary, input.type, input.name);
      // Only while still pending: a worker may have claimed it meanwhile, in
      // which case this event opens a new delivery instead of being lost.
      const updated = await this.prisma.notificationDelivery.updateMany({
        where: { id: pending.id, status: "pending" },
        data: {
          summary: summary as unknown as Prisma.InputJsonObject,
          ...(input.listName ? { listName: input.listName } : {}),
        },
      });
      if (updated.count === 1) return;
    }
    const summary: DeliverySummary = { counts: {} };
    addToSummary(summary, input.type, input.name);
    await this.prisma.notificationDelivery.create({
      data: {
        userId: input.userId,
        householdId: input.householdId,
        listId: input.listId,
        listName: input.listName,
        summary: summary as unknown as Prisma.InputJsonObject,
        dueAt: new Date(Date.now() + this.config.notifications.debounceMs),
      },
    });
  }

  // --- delivery -------------------------------------------------------------

  private async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      await this.processDue();
      await this.processReceipts();
      if (Date.now() - this.lastCleanup > 3_600_000) {
        this.lastCleanup = Date.now();
        await this.cleanup();
      }
    } catch (error) {
      this.log.warn({ err: error }, "notification worker tick failed");
    } finally {
      this.ticking = false;
    }
  }

  private async expoToken(): Promise<string | null> {
    const stored = await loadStored(this.prisma);
    const value = effective(
      findSetting("push.expoAccessToken")!,
      this.config,
      stored,
    ).value;
    return typeof value === "string" && value !== "" ? value : null;
  }

  /** Sends every delivery whose window has elapsed. Never throws. */
  async processDue(now: Date = new Date()): Promise<number> {
    let processed = 0;
    try {
      await this.prisma.notificationDelivery.updateMany({
        where: {
          status: "sending",
          dueAt: { lt: new Date(now.getTime() - STALE_SENDING_MS) },
        },
        data: { status: "pending" },
      });
      const due = await this.prisma.notificationDelivery.findMany({
        where: { status: "pending", dueAt: { lte: now } },
        orderBy: { dueAt: "asc" },
        take: 100,
      });
      for (const row of due) {
        const claimed = await this.prisma.notificationDelivery.updateMany({
          where: { id: row.id, status: "pending" },
          // dueAt doubles as the claim time: a row is only "stale" when its
          // claimer has been silent for STALE_SENDING_MS (crash recovery).
          data: {
            status: "sending",
            attempts: { increment: 1 },
            dueAt: now,
          },
        });
        if (claimed.count !== 1) continue;
        processed++;
        const claimedRow = { ...row, attempts: row.attempts + 1 };
        try {
          await this.deliver(claimedRow, now);
        } catch (error) {
          this.log.warn({ err: error }, "delivery failed unexpectedly");
          await this.finish(claimedRow, now, false, "delivery failed");
        }
      }
    } catch (error) {
      this.log.warn({ err: error }, "processing deliveries failed");
    }
    return processed;
  }

  private async deliver(row: Row, now: Date): Promise<void> {
    const summary = row.summary as unknown as DeliverySummary;
    const user = await this.prisma.user.findUnique({
      where: { id: row.userId },
      include: {
        notificationPreference: true,
        webPushSubscriptions: { include: { session: true } },
        expoRegistrations: { include: { session: true } },
        memberships: { where: { householdId: row.householdId }, take: 1 },
      },
    });
    const prefs = resolvePreferences(user?.notificationPreference ?? null);
    // Removed members and disabled users get nothing, even for queued rows.
    if (
      !user ||
      user.disabledAt ||
      !prefs.enabled ||
      user.memberships.length === 0
    ) {
      await this.mark(row.id, "skipped");
      return;
    }
    const retry = summary.retryTargets ? new Set(summary.retryTargets) : null;
    const live = (s: { session: SessionLiveness }) =>
      sessionIsLive(s.session, now);
    const web = user.webPushSubscriptions.filter(
      (s) => live(s) && (!retry || retry.has(s.id)),
    );
    const expo = user.expoRegistrations.filter(
      (s) => live(s) && (!retry || retry.has(s.id)),
    );
    if (web.length === 0 && expo.length === 0) {
      await this.mark(row.id, "skipped");
      return;
    }
    const payload = buildPayload({
      listId: row.listId,
      listName: row.listName,
      summary: prefs.includeNames ? summary : { counts: summary.counts },
      publicUrl: this.config.publicUrl,
    });
    const failed: string[] = [];
    let lastError: string | null = null;

    if (web.length > 0) {
      const vapid = await resolveVapid(this.prisma, this.config, {
        generate: true,
      });
      if (!vapid) {
        // Not configured: nothing can be sent, nothing to retry.
        this.log.debug("web push not configured; skipping web targets");
      } else {
        const body = JSON.stringify(payload);
        for (const sub of web) {
          if (
            !isAllowedPushEndpoint(
              sub.endpoint,
              this.config.notifications.endpointAllowlist,
            )
          ) {
            // Never contact a host outside the allowlist (SSRF), even for old rows.
            await this.prisma.webPushSubscription.deleteMany({
              where: { id: sub.id },
            });
            continue;
          }
          try {
            await this.providers.web.send(
              { endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth },
              body,
              {
                ttl: WEB_TTL_SECONDS,
                urgency: "normal",
                topic: topicFor(row.listId),
              },
              vapid,
            );
            this.observers.provider("web", "ok");
            await this.prisma.webPushSubscription.update({
              where: { id: sub.id },
              data: { lastSuccessAt: now },
            });
          } catch (error) {
            const status = errorStatus(error);
            if (status === 404 || status === 410) {
              this.observers.provider("web", "gone");
              // The browser dropped the subscription: stop sending to it.
              await this.prisma.webPushSubscription.deleteMany({
                where: { id: sub.id },
              });
            } else if (
              status !== undefined &&
              status >= 400 &&
              status < 500 &&
              status !== 429
            ) {
              // Permanent rejection (e.g. bad VAPID): retrying cannot help.
              this.observers.provider("web", "rejected");
              lastError = `web push rejected (${status})`;
            } else {
              this.observers.provider("web", "error");
              failed.push(sub.id);
              lastError = `web push failed${status ? ` (${status})` : ""}`;
            }
          }
        }
      }
    }

    if (expo.length > 0) {
      const token = await this.expoToken();
      try {
        const tickets = await this.providers.expo.send(
          expo.map((r) => this.expoMessage(r.token, payload)),
          token,
        );
        for (let i = 0; i < expo.length; i++) {
          const reg = expo[i]!;
          const ticket = tickets[i];
          if (ticket?.status === "ok") {
            this.observers.provider("expo", "ok");
            await this.prisma.expoPushTicket.create({
              data: {
                ticketId: ticket.id,
                registrationId: reg.id,
                checkAfter: new Date(now.getTime() + RECEIPT_DELAY_MS),
              },
            });
          } else if (ticket?.error === "DeviceNotRegistered") {
            this.observers.provider("expo", "gone");
            await this.prisma.expoPushRegistration.deleteMany({
              where: { id: reg.id },
            });
          } else {
            this.observers.provider("expo", "error");
            failed.push(reg.id);
            lastError = `expo push failed${ticket?.error ? ` (${ticket.error})` : ""}`;
          }
        }
      } catch (error) {
        for (const reg of expo) {
          this.observers.provider("expo", "error");
          failed.push(reg.id);
        }
        lastError = "expo push request failed";
        this.log.warn({ err: error }, "expo push request failed");
      }
    }

    if (failed.length === 0) {
      await this.finish(row, now, true, null, lastError);
      return;
    }
    // Retry only the targets that failed transiently.
    await this.finish(row, now, false, lastError ?? "push failed", undefined, {
      ...summary,
      retryTargets: failed,
    });
  }

  private expoMessage(token: string, payload: PushPayload) {
    return {
      to: token,
      title: payload.title,
      body: payload.body,
      data: payload.data,
      sound: "default" as const,
      priority: "normal" as const,
      ttl: WEB_TTL_SECONDS,
    };
  }

  private async mark(id: string, status: string): Promise<void> {
    if (status === "sent" || status === "skipped") {
      this.observers.delivery(status);
    }
    await this.prisma.notificationDelivery.update({
      where: { id },
      data: { status, ...(status === "sent" ? { sentAt: new Date() } : {}) },
    });
  }

  /** Records the outcome; transient failures are rescheduled with exponential backoff. */
  private async finish(
    row: Row,
    now: Date,
    ok: boolean,
    error: string | null,
    note?: string | null,
    summary?: DeliverySummary,
  ): Promise<void> {
    if (ok) {
      this.observers.delivery("sent");
      await this.prisma.notificationDelivery.update({
        where: { id: row.id },
        data: { status: "sent", sentAt: now, lastError: note ?? null },
      });
      return;
    }
    const attempts = row.attempts;
    const message = error ?? "delivery failed";
    const exhausted = attempts >= this.config.notifications.maxAttempts;
    this.log.warn({ deliveryId: row.id, attempts }, message);
    this.observers.delivery(exhausted ? "failed" : "retry");
    await this.prisma.notificationDelivery.update({
      where: { id: row.id },
      data: {
        status: exhausted ? "failed" : "pending",
        lastError: message,
        dueAt: new Date(now.getTime() + BASE_BACKOFF_MS * 2 ** (attempts - 1)),
        ...(summary
          ? { summary: summary as unknown as Prisma.InputJsonObject }
          : {}),
      },
    });
  }

  /** Reads Expo receipts and removes registrations Expo reports as gone (idempotent). */
  async processReceipts(now: Date = new Date()): Promise<void> {
    try {
      const tickets = await this.prisma.expoPushTicket.findMany({
        where: { checkAfter: { lte: now } },
        take: 1000,
      });
      if (tickets.length === 0) return;
      const token = await this.expoToken();
      const receipts = await this.providers.expo.receipts(
        tickets.map((t) => t.ticketId),
        token,
      );
      for (const ticket of tickets) {
        const receipt = receipts[ticket.ticketId];
        if (receipt) {
          if (receipt.status === "error") {
            if (receipt.error === "DeviceNotRegistered") {
              await this.prisma.expoPushRegistration.deleteMany({
                where: { id: ticket.registrationId },
              });
            } else {
              this.log.warn(
                { error: receipt.error },
                "expo push receipt reported an error",
              );
            }
          }
          await this.prisma.expoPushTicket.deleteMany({
            where: { ticketId: ticket.ticketId },
          });
        } else if (
          now.getTime() - ticket.createdAt.getTime() >
          RECEIPT_GIVE_UP_MS
        ) {
          await this.prisma.expoPushTicket.deleteMany({
            where: { ticketId: ticket.ticketId },
          });
        }
      }
    } catch (error) {
      this.log.warn({ err: error }, "processing expo receipts failed");
    }
  }

  /** Housekeeping: finished deliveries, dead sessions' registrations. */
  async cleanup(now: Date = new Date()): Promise<void> {
    await this.prisma.notificationDelivery.deleteMany({
      where: {
        status: { in: ["sent", "failed", "skipped"] },
        createdAt: { lt: new Date(now.getTime() - DELIVERY_RETENTION_MS) },
      },
    });
    const deadSession = {
      session: {
        OR: [
          { revokedAt: { not: null } },
          { kind: "web" as const, expiresAt: { lt: now } },
          { kind: "mobile" as const, refreshExpiresAt: { lt: now } },
        ],
      },
    };
    await this.prisma.webPushSubscription.deleteMany({ where: deadSession });
    await this.prisma.expoPushRegistration.deleteMany({ where: deadSession });
  }
}

declare module "fastify" {
  interface FastifyInstance {
    notifications: NotificationService;
  }
}
