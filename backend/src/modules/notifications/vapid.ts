import type { PrismaClient } from "@prisma/client";
import { webpush } from "./webpush-lib.js";

import type { Config } from "../../config.js";
import { effective, loadStored } from "../settings/service.js";
import { findSetting } from "../settings/registry.js";

export type VapidKeys = {
  publicKey: string;
  privateKey: string;
  subject: string;
};

const FALLBACK_SUBJECT = "mailto:admin@opentrolley.invalid";

function str(
  config: Config,
  stored: Map<string, string>,
  key: string,
): string | null {
  const value = effective(findSetting(key)!, config, stored).value;
  return typeof value === "string" && value !== "" ? value : null;
}

/**
 * Effective VAPID keys: environment > settings table. With `generate`, a key
 * pair is created once and stored in the settings table when none is
 * configured (the private key is a write-only secret, never returned by the
 * API). Returns null when not configured and not generating.
 */
export async function resolveVapid(
  prisma: PrismaClient,
  config: Config,
  options: { generate: boolean },
): Promise<VapidKeys | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const stored = await loadStored(prisma);
    const publicKey = str(config, stored, "push.vapidPublicKey");
    const privateKey = str(config, stored, "push.vapidPrivateKey");
    if (publicKey && privateKey) {
      return {
        publicKey,
        privateKey,
        subject:
          str(config, stored, "push.vapidSubject") ??
          (config.publicUrl?.startsWith("https://")
            ? config.publicUrl
            : FALLBACK_SUBJECT),
      };
    }
    if (publicKey || privateKey || !options.generate) return null;
    const keys = webpush.generateVAPIDKeys();
    // skipDuplicates: a concurrent replica's keys win and are re-read next loop.
    await prisma.setting.createMany({
      data: [
        { key: "push.vapidPublicKey", value: keys.publicKey },
        { key: "push.vapidPrivateKey", value: keys.privateKey },
      ],
      skipDuplicates: true,
    });
  }
  return null;
}
