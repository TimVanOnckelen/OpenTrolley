import {
  assertProfileId,
  createProfileStorage,
  wipeProfileSecrets,
  type KeyValueStore,
  type SecretStore,
} from "./namespacing";
import { sanitizeName } from "./qr";
import { normalizeServerUrl, type UrlErrorCode } from "./url";

export interface ServerProfile {
  id: string;
  name: string;
  url: string;
  createdAt: string;
  /** True when the server is reached over plain http on a local/LAN address. */
  insecure: boolean;
}

interface PersistedProfiles {
  version: 1;
  activeId: string | null;
  profiles: ServerProfile[];
}

export const PROFILES_KEY = "ot.profiles.v1";

export type ProfileErrorCode =
  UrlErrorCode | "duplicate" | "not_found" | "name_empty";

export class ProfileError extends Error {
  constructor(
    readonly code: ProfileErrorCode,
    readonly existingId?: string,
  ) {
    super(code);
    this.name = "ProfileError";
  }
}

export interface ProfileStoreDeps {
  kv: KeyValueStore;
  secrets: SecretStore;
  newId: () => string;
  now?: () => Date;
}

function defaultName(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function cleanName(name: string): string {
  return sanitizeName(name);
}

function isValidProfile(p: unknown): p is ServerProfile {
  if (typeof p !== "object" || p === null) return false;
  const v = p as Record<string, unknown>;
  if (typeof v["id"] !== "string" || typeof v["url"] !== "string") return false;
  if (typeof v["name"] !== "string") return false;
  try {
    assertProfileId(v["id"]);
  } catch {
    return false;
  }
  return normalizeServerUrl(v["url"]).ok;
}

export class ProfileStore {
  private state: PersistedProfiles = {
    version: 1,
    activeId: null,
    profiles: [],
  };
  private loaded = false;

  constructor(private readonly deps: ProfileStoreDeps) {}

  async load(): Promise<void> {
    const raw = await this.deps.kv.getItem(PROFILES_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as PersistedProfiles;
        if (parsed.version === 1 && Array.isArray(parsed.profiles)) {
          // Never trust persisted data: drop malformed entries (ids become storage keys).
          const profiles = parsed.profiles.filter(isValidProfile);
          const activeId = profiles.some((p) => p.id === parsed.activeId)
            ? parsed.activeId
            : (profiles[0]?.id ?? null);
          this.state = { version: 1, activeId, profiles };
        }
      } catch {
        /* corrupt store: start empty rather than crash on launch */
      }
    }
    this.loaded = true;
  }

  private async persist(): Promise<void> {
    await this.deps.kv.setItem(PROFILES_KEY, JSON.stringify(this.state));
  }

  private assertLoaded(): void {
    if (!this.loaded)
      throw new Error("ProfileStore.load() must be called first");
  }

  list(): readonly ServerProfile[] {
    this.assertLoaded();
    return this.state.profiles;
  }

  get(id: string): ServerProfile | undefined {
    return this.list().find((p) => p.id === id);
  }

  getActive(): ServerProfile | undefined {
    this.assertLoaded();
    return this.state.activeId ? this.get(this.state.activeId) : undefined;
  }

  async add(input: { url: string; name?: string }): Promise<ServerProfile> {
    this.assertLoaded();
    const normalized = normalizeServerUrl(input.url);
    if (!normalized.ok) throw new ProfileError(normalized.error);
    const existing = this.state.profiles.find((p) => p.url === normalized.url);
    if (existing) throw new ProfileError("duplicate", existing.id);

    const profile: ServerProfile = {
      id: this.deps.newId(),
      name: cleanName(input.name ?? "") || defaultName(normalized.url),
      url: normalized.url,
      createdAt: (this.deps.now?.() ?? new Date()).toISOString(),
      insecure: normalized.warnings.includes("insecure_local"),
    };
    this.state = {
      ...this.state,
      profiles: [...this.state.profiles, profile],
      activeId: this.state.activeId ?? profile.id,
    };
    await this.persist();
    return profile;
  }

  async rename(id: string, name: string): Promise<ServerProfile> {
    this.assertLoaded();
    const cleaned = cleanName(name);
    if (!cleaned) throw new ProfileError("name_empty");
    const current = this.get(id);
    if (!current) throw new ProfileError("not_found");
    const updated = { ...current, name: cleaned };
    this.state = {
      ...this.state,
      profiles: this.state.profiles.map((p) => (p.id === id ? updated : p)),
    };
    await this.persist();
    return updated;
  }

  async setActive(id: string): Promise<void> {
    this.assertLoaded();
    if (!this.get(id)) throw new ProfileError("not_found");
    this.state = { ...this.state, activeId: id };
    await this.persist();
  }

  /** Removes the profile and wipes all of its secrets and namespaced data. */
  async remove(id: string): Promise<void> {
    this.assertLoaded();
    if (!this.get(id)) throw new ProfileError("not_found");
    const profiles = this.state.profiles.filter((p) => p.id !== id);
    const activeId =
      this.state.activeId === id
        ? (profiles[0]?.id ?? null)
        : this.state.activeId;
    this.state = { ...this.state, profiles, activeId };
    // Persist the removal first so a crash mid-wipe never resurrects the profile.
    await this.persist();
    await wipeProfileSecrets(this.deps.secrets, id);
    await createProfileStorage(this.deps.kv, id).wipe();
  }
}
