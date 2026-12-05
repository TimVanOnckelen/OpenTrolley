import type { PrismaClient } from "@prisma/client";

import type { Config } from "../../config.js";
import { errors } from "../../errors.js";
import {
  MIN_TOMBSTONE_DAYS,
  findSetting,
  settingDefs,
  type SettingDef,
} from "./registry.js";

export type SettingSource = "env" | "database" | "default";

/** API representation. `value` is always null for secrets. */
export type SettingView = {
  key: string;
  group: string;
  type: "int" | "string";
  secret: boolean;
  /** Plain value; null for secrets and unset values. */
  value: string | number | null;
  /** True when a value (env or stored) exists; the only signal for secrets. */
  isSet: boolean;
  /** Environment variable overrides it; cannot be changed at runtime. */
  locked: boolean;
  source: SettingSource;
  default: string | number | null;
  min: number | null;
  max: number | null;
  /** Not editable at runtime (environment only). */
  envOnly: boolean;
  /** Name of the environment variable (never its value). */
  env: string;
};

function parse(def: SettingDef, raw: string): string | number | null {
  if (def.type === "int") {
    const n = Number(raw);
    return Number.isInteger(n) ? n : null;
  }
  return raw;
}

export type EffectiveSetting = {
  value: string | number | null;
  source: SettingSource;
};

export async function loadStored(
  prisma: PrismaClient,
): Promise<Map<string, string>> {
  const rows = await prisma.setting.findMany();
  return new Map(rows.map((r) => [r.key, r.value]));
}

export function effective(
  def: SettingDef,
  config: Config,
  stored: Map<string, string>,
): EffectiveSetting {
  const fromEnv = config.settingEnv[def.env];
  if (fromEnv !== undefined) {
    const value = parse(def, fromEnv);
    if (value !== null) return { value, source: "env" };
  }
  if (!def.envOnly) {
    const raw = stored.get(def.key);
    if (raw !== undefined) {
      const value = parse(def, raw);
      if (value !== null) return { value, source: "database" };
    }
  }
  return { value: def.default, source: "default" };
}

function isLocked(def: SettingDef, config: Config): boolean {
  return def.envOnly === true || config.settingEnv[def.env] !== undefined;
}

export async function listSettings(
  prisma: PrismaClient,
  config: Config,
): Promise<SettingView[]> {
  const stored = await loadStored(prisma);
  return settingDefs.map((def) => {
    const eff = effective(def, config, stored);
    return {
      key: def.key,
      group: def.group,
      type: def.type,
      secret: def.secret,
      value: def.secret ? null : eff.value,
      isSet: def.secret
        ? eff.source !== "default"
        : eff.source !== "default" || eff.value !== null,
      locked: isLocked(def, config),
      source: eff.source,
      default: def.secret ? null : def.default,
      min: def.min ?? null,
      max: def.max ?? null,
      envOnly: def.envOnly === true,
      env: def.env,
    };
  });
}

export type RetentionSettings = {
  completedItemsDays: number;
  activityDays: number;
  tombstoneDays: number;
};

/** Effective retention periods; the tombstone minimum is enforced even for env values. */
export async function getRetention(
  prisma: PrismaClient,
  config: Config,
): Promise<RetentionSettings> {
  const stored = await loadStored(prisma);
  const num = (key: string): number =>
    Number(effective(findSetting(key)!, config, stored).value);
  return {
    completedItemsDays: num("retention.completedItemsDays"),
    activityDays: num("retention.activityDays"),
    tombstoneDays: Math.max(MIN_TOMBSTONE_DAYS, num("retention.tombstoneDays")),
  };
}

export async function isConfigured(
  prisma: PrismaClient,
  config: Config,
  keys: string[],
): Promise<boolean> {
  const stored = await loadStored(prisma);
  return keys.every((key) => {
    const eff = effective(findSetting(key)!, config, stored);
    return eff.value !== null && eff.value !== "";
  });
}

/**
 * Applies a partial update. `null` resets to the default (clears a secret).
 * Rejects unknown, env-locked and out-of-range values.
 */
export async function updateSettings(
  prisma: PrismaClient,
  config: Config,
  userId: string,
  changes: Record<string, string | number | null>,
): Promise<void> {
  const upserts: ReturnType<PrismaClient["setting"]["upsert"]>[] = [];
  const deletes: string[] = [];
  const issues: { field: string; message: string }[] = [];
  for (const [key, input] of Object.entries(changes)) {
    const def = findSetting(key);
    if (!def) throw errors.validation(`Unknown setting "${key}".`);
    if (isLocked(def, config)) {
      throw errors.conflict(
        "setting_locked",
        `"${key}" is controlled by the ${def.env} environment variable and cannot be changed here.`,
      );
    }
    if (input === null) {
      deletes.push(key);
      continue;
    }
    if (def.type === "int") {
      if (typeof input !== "number" || !Number.isInteger(input)) {
        issues.push({ field: key, message: "Must be a whole number." });
        continue;
      }
      if (def.min !== undefined && input < def.min) {
        issues.push({
          field: key,
          message:
            key === "retention.tombstoneDays"
              ? `Deletion tombstones must be kept at least ${def.min} days so offline devices can resynchronize.`
              : `Must be at least ${def.min}.`,
        });
        continue;
      }
      if (def.max !== undefined && input > def.max) {
        issues.push({ field: key, message: `Must be at most ${def.max}.` });
        continue;
      }
    } else if (
      typeof input !== "string" ||
      input.trim() === "" ||
      input.length > 2048
    ) {
      issues.push({ field: key, message: "Must be a non-empty string." });
      continue;
    }
    const value = String(input).trim();
    upserts.push(
      prisma.setting.upsert({
        where: { key },
        create: { key, value, updatedBy: userId },
        update: { value, updatedBy: userId },
      }),
    );
  }
  if (issues.length > 0) {
    throw errors.validation("Setting validation failed.", issues);
  }
  await prisma.$transaction([
    ...upserts,
    prisma.setting.deleteMany({ where: { key: { in: deletes } } }),
  ]);
}
