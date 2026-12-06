import { Expo, type ExpoPushMessage } from "expo-server-sdk";
import { webpush } from "./webpush-lib.js";

import type { VapidKeys } from "./vapid.js";

/** Error shape both providers throw/return so the service can classify them. */
export type WebPushTarget = { endpoint: string; p256dh: string; auth: string };

export type WebPushSender = {
  /** Resolves when the push service accepted the message; rejects with `statusCode` otherwise. */
  send(
    target: WebPushTarget,
    body: string,
    options: {
      ttl: number;
      urgency: "very-low" | "low" | "normal" | "high";
      topic?: string;
    },
    vapid: VapidKeys,
  ): Promise<void>;
};

export type ExpoTicket =
  | { status: "ok"; id: string }
  | { status: "error"; message: string; error?: string };

export type ExpoReceipt = {
  status: "ok" | "error";
  message?: string;
  error?: string;
};

export type ExpoSender = {
  /** One ticket per message, in order. Implementations chunk internally. */
  send(
    messages: ExpoPushMessage[],
    accessToken: string | null,
  ): Promise<ExpoTicket[]>;
  receipts(
    ids: string[],
    accessToken: string | null,
  ): Promise<Record<string, ExpoReceipt>>;
};

export type PushProviders = { web: WebPushSender; expo: ExpoSender };

export const defaultWebPushSender: WebPushSender = {
  async send(target, body, options, vapid) {
    await webpush.sendNotification(
      {
        endpoint: target.endpoint,
        keys: { p256dh: target.p256dh, auth: target.auth },
      },
      body,
      {
        TTL: options.ttl,
        urgency: options.urgency,
        ...(options.topic ? { topic: options.topic } : {}),
        vapidDetails: {
          subject: vapid.subject,
          publicKey: vapid.publicKey,
          privateKey: vapid.privateKey,
        },
        timeout: 10_000,
      },
    );
  },
};

export const defaultExpoSender: ExpoSender = {
  async send(messages, accessToken) {
    const expo = new Expo(accessToken ? { accessToken } : {});
    const tickets: ExpoTicket[] = [];
    for (const chunk of expo.chunkPushNotifications(messages)) {
      try {
        const result = await expo.sendPushNotificationsAsync(chunk);
        for (const t of result) {
          tickets.push(
            t.status === "ok"
              ? { status: "ok", id: t.id }
              : {
                  status: "error",
                  message: t.message,
                  ...(t.details?.error ? { error: t.details.error } : {}),
                },
          );
        }
      } catch (error) {
        // A failed chunk yields an error ticket per message so order is kept.
        for (let i = 0; i < chunk.length; i++) {
          tickets.push({
            status: "error",
            message: error instanceof Error ? error.message : "send failed",
          });
        }
      }
    }
    return tickets;
  },
  async receipts(ids, accessToken) {
    const expo = new Expo(accessToken ? { accessToken } : {});
    const out: Record<string, ExpoReceipt> = {};
    for (const chunk of expo.chunkPushNotificationReceiptIds(ids)) {
      const result = await expo.getPushNotificationReceiptsAsync(chunk);
      for (const [id, r] of Object.entries(result)) {
        out[id] =
          r.status === "ok"
            ? { status: "ok" }
            : {
                status: "error",
                message: r.message,
                ...(r.details?.error ? { error: r.details.error } : {}),
              };
      }
    }
    return out;
  },
};

export const defaultProviders: PushProviders = {
  web: defaultWebPushSender,
  expo: defaultExpoSender,
};
