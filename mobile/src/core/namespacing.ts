/**
 * Per-profile storage isolation. Every persisted value that belongs to a server
 * profile lives under `ot.<profileId>.<scope>[.<name>]`; nothing profile-owned is
 * ever stored under a bare key. The key alphabet is restricted to what
 * expo-secure-store accepts ([A-Za-z0-9._-]).
 */

export const PROFILE_SCOPES = [
  "auth",
  "outbox",
  "syncCursor",
  "catalog",
  "push",
  "replica",
] as const;
export type ProfileScope = (typeof PROFILE_SCOPES)[number];

const PROFILE_ID = /^[A-Za-z0-9-]{8,64}$/;
const NAME = /^[A-Za-z0-9_-]{1,64}$/;

export function assertProfileId(id: string): void {
  if (!PROFILE_ID.test(id)) throw new Error(`Invalid profile id: ${id}`);
}

export function profilePrefix(profileId: string): string {
  assertProfileId(profileId);
  return `ot.${profileId}.`;
}

export function profileKey(
  profileId: string,
  scope: ProfileScope,
  name?: string,
): string {
  const base = `${profilePrefix(profileId)}${scope}`;
  if (name === undefined) return base;
  if (!NAME.test(name)) throw new Error(`Invalid key name: ${name}`);
  return `${base}.${name}`;
}

/** Async key/value store for non-secret data (backed by AsyncStorage/SQLite on device). */
export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
  getAllKeys(): Promise<readonly string[]>;
}

/** Subset of expo-secure-store used by the app (secrets only). */
export interface SecretStore {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export const SECRET_NAMES = ["access", "refresh"] as const;
export type SecretName = (typeof SECRET_NAMES)[number];

/** Persisted shapes are intentionally opaque here; later sync issues define them. */
export interface OutboxStorage {
  load(): Promise<string | null>;
  save(serialized: string): Promise<void>;
  clear(): Promise<void>;
}
export interface SyncCursorStorage {
  get(): Promise<string | null>;
  set(cursor: string): Promise<void>;
  clear(): Promise<void>;
}
export interface CatalogCacheStorage {
  load(): Promise<string | null>;
  save(serialized: string): Promise<void>;
  clear(): Promise<void>;
}
export interface PushRegistrationStorage {
  get(): Promise<string | null>;
  set(serialized: string): Promise<void>;
  clear(): Promise<void>;
}

export interface ProfileStorage {
  readonly profileId: string;
  readonly outbox: OutboxStorage;
  readonly syncCursor: SyncCursorStorage;
  readonly catalog: CatalogCacheStorage;
  readonly push: PushRegistrationStorage;
  /** Removes every non-secret value owned by this profile. */
  wipe(): Promise<void>;
}

export function createProfileStorage(
  kv: KeyValueStore,
  profileId: string,
): ProfileStorage {
  const key = (scope: ProfileScope) => profileKey(profileId, scope);
  const load = (scope: ProfileScope) => () => kv.getItem(key(scope));
  const save = (scope: ProfileScope) => (v: string) =>
    kv.setItem(key(scope), v);
  const clear = (scope: ProfileScope) => () => kv.removeItem(key(scope));
  return {
    profileId,
    outbox: {
      load: load("outbox"),
      save: save("outbox"),
      clear: clear("outbox"),
    },
    syncCursor: {
      get: load("syncCursor"),
      set: save("syncCursor"),
      clear: clear("syncCursor"),
    },
    catalog: {
      load: load("catalog"),
      save: save("catalog"),
      clear: clear("catalog"),
    },
    push: { get: load("push"), set: save("push"), clear: clear("push") },
    async wipe() {
      const prefix = profilePrefix(profileId);
      const keys = await kv.getAllKeys();
      await Promise.all(
        keys.filter((k) => k.startsWith(prefix)).map((k) => kv.removeItem(k)),
      );
    },
  };
}

export function secretKey(profileId: string, name: SecretName): string {
  return profileKey(profileId, "auth", name);
}

export async function wipeProfileSecrets(
  secrets: SecretStore,
  profileId: string,
): Promise<void> {
  await Promise.all(
    SECRET_NAMES.map((n) => secrets.deleteItemAsync(secretKey(profileId, n))),
  );
}
