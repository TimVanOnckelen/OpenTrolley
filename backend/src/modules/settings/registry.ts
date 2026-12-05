/**
 * Registry of runtime-editable settings (SPEC 5.12, ADMIN-02..04).
 *
 * Effective value precedence: environment variable (locks the setting) >
 * database row > built-in default. Secrets are write-only: the API reports only
 * whether one is set, never the value.
 */
export type SettingType = "int" | "string";
export type SettingGroup = "retention" | "push" | "oidc";

export type SettingDef = {
  key: string;
  group: SettingGroup;
  type: SettingType;
  /** Environment variable that overrides and locks the setting. */
  env: string;
  secret: boolean;
  default: number | string | null;
  min?: number;
  max?: number;
  /** Not writable at runtime at all (configured only through the environment). */
  envOnly?: boolean;
  /** Action required to change it. */
  action: "retention.configure" | "push.configure" | "oidc.configure";
};

/** Tombstones must outlive the longest offline period clients may resume from. */
export const MIN_TOMBSTONE_DAYS = 30;

export const settingDefs: readonly SettingDef[] = [
  {
    key: "retention.completedItemsDays",
    group: "retention",
    type: "int",
    env: "RETENTION_COMPLETED_ITEMS_DAYS",
    secret: false,
    default: 30,
    min: 1,
    max: 3650,
    action: "retention.configure",
  },
  {
    key: "retention.activityDays",
    group: "retention",
    type: "int",
    env: "RETENTION_ACTIVITY_DAYS",
    secret: false,
    default: 90,
    min: 1,
    max: 3650,
    action: "retention.configure",
  },
  {
    key: "retention.tombstoneDays",
    group: "retention",
    type: "int",
    env: "RETENTION_TOMBSTONE_DAYS",
    secret: false,
    default: MIN_TOMBSTONE_DAYS,
    min: MIN_TOMBSTONE_DAYS,
    max: 3650,
    action: "retention.configure",
  },
  {
    key: "push.vapidPublicKey",
    group: "push",
    type: "string",
    env: "VAPID_PUBLIC_KEY",
    secret: false,
    default: null,
    action: "push.configure",
  },
  {
    key: "push.vapidPrivateKey",
    group: "push",
    type: "string",
    env: "VAPID_PRIVATE_KEY",
    secret: true,
    default: null,
    action: "push.configure",
  },
  {
    key: "push.vapidSubject",
    group: "push",
    type: "string",
    env: "VAPID_SUBJECT",
    secret: false,
    default: null,
    action: "push.configure",
  },
  {
    key: "push.expoAccessToken",
    group: "push",
    type: "string",
    env: "EXPO_ACCESS_TOKEN",
    secret: true,
    default: null,
    action: "push.configure",
  },
  // OIDC is read at process start from the environment; shown here so the admin
  // UI can tell what is configured (and that the secret is never exposed).
  {
    key: "oidc.issuer",
    group: "oidc",
    type: "string",
    env: "OIDC_ISSUER",
    secret: false,
    default: null,
    envOnly: true,
    action: "oidc.configure",
  },
  {
    key: "oidc.clientId",
    group: "oidc",
    type: "string",
    env: "OIDC_CLIENT_ID",
    secret: false,
    default: null,
    envOnly: true,
    action: "oidc.configure",
  },
  {
    key: "oidc.clientSecret",
    group: "oidc",
    type: "string",
    env: "OIDC_CLIENT_SECRET",
    secret: true,
    default: null,
    envOnly: true,
    action: "oidc.configure",
  },
  {
    key: "oidc.buttonLabel",
    group: "oidc",
    type: "string",
    env: "OIDC_BUTTON_LABEL",
    secret: false,
    default: "Sign in with SSO",
    envOnly: true,
    action: "oidc.configure",
  },
];

export const settingEnvNames: readonly string[] = settingDefs.map((d) => d.env);

export function findSetting(key: string): SettingDef | undefined {
  return settingDefs.find((d) => d.key === key);
}

/** Copies only the registered override variables out of an environment. */
export function pickSettingEnv(
  env: Record<string, string | undefined>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of settingEnvNames) {
    const value = env[name];
    if (value !== undefined && value !== "") out[name] = value;
  }
  return out;
}
