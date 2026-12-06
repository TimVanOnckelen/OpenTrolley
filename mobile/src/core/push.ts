import type { PushRegistrationStorage } from "./namespacing";
import type { ServerProfile } from "./profiles";
import { normalizeServerUrl } from "./url";

/**
 * Expo push registration state machine (NOTIFY-06). Pure logic: every platform
 * capability (permission prompt, token fetch, HTTP) is injected so it can be
 * tested without a device. One `PushRegistrar` exists per server profile and
 * only ever talks to that profile's API and storage namespace.
 */

export type PermissionState = "granted" | "denied" | "undetermined";

export interface PushPlatform {
  /** False on simulators/emulators without push support. */
  isPhysicalDevice: boolean;
  os: "ios" | "android" | "other";
  /** EAS project id from the app config; undefined when the build has none. */
  projectId: string | undefined;
  getPermission(): Promise<PermissionState>;
  /** Shows the OS permission prompt. */
  requestPermission(): Promise<PermissionState>;
  getExpoPushToken(projectId: string): Promise<string>;
  /** Stable per-install id (not a hardware identifier). */
  getDeviceId(): Promise<string>;
}

export interface PushServerApi {
  register(input: {
    token: string;
    deviceId: string;
    platform?: "ios" | "android";
  }): Promise<{ id: string }>;
  unregister(registrationId: string): Promise<void>;
}

export type PushBlocker =
  "no_project_id" | "unsupported_device" | "unsupported_platform";

export type PushStatus =
  | { kind: "unavailable"; reason: PushBlocker }
  | { kind: "off" }
  | { kind: "permission_denied" }
  | { kind: "enabled"; token: string }
  | { kind: "error"; code: "token" | "register" | "server_disabled" };

export interface StoredRegistration {
  v: 1;
  registrationId: string;
  token: string;
  deviceId: string;
  /** Server the registration was made against (defence against misrouted state). */
  serverUrl: string;
}

export function pushBlocker(p: PushPlatform): PushBlocker | null {
  if (p.os === "other") return "unsupported_platform";
  if (!p.projectId) return "no_project_id";
  if (!p.isPhysicalDevice) return "unsupported_device";
  return null;
}

export function parseStored(raw: string | null): StoredRegistration | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<StoredRegistration>;
    if (
      v.v === 1 &&
      typeof v.registrationId === "string" &&
      typeof v.token === "string" &&
      typeof v.deviceId === "string" &&
      typeof v.serverUrl === "string"
    )
      return v as StoredRegistration;
  } catch {
    /* corrupt: treated as not registered */
  }
  return null;
}

export class PushRegistrar {
  constructor(
    private readonly deps: {
      profile: Pick<ServerProfile, "id" | "url">;
      platform: PushPlatform;
      storage: PushRegistrationStorage;
      api: PushServerApi;
    },
  ) {}

  private async stored(): Promise<StoredRegistration | null> {
    const s = parseStored(await this.deps.storage.get());
    // A record that belongs to another server is never trusted.
    return s && s.serverUrl === this.deps.profile.url ? s : null;
  }

  async status(): Promise<PushStatus> {
    const blocker = pushBlocker(this.deps.platform);
    if (blocker) return { kind: "unavailable", reason: blocker };
    const stored = await this.stored();
    if (!stored) return { kind: "off" };
    if ((await this.deps.platform.getPermission()) !== "granted")
      return { kind: "permission_denied" };
    return { kind: "enabled", token: stored.token };
  }

  /**
   * User opted in. Asks for the OS permission when still undetermined, fetches
   * the token and registers it with this profile's server only.
   */
  async enable(): Promise<PushStatus> {
    const { platform } = this.deps;
    const blocker = pushBlocker(platform);
    if (blocker) return { kind: "unavailable", reason: blocker };
    let permission = await platform.getPermission();
    if (permission === "undetermined")
      permission = await platform.requestPermission();
    if (permission !== "granted") return { kind: "permission_denied" };
    let token: string;
    try {
      token = await platform.getExpoPushToken(platform.projectId as string);
    } catch {
      return { kind: "error", code: "token" };
    }
    return this.register(token);
  }

  /**
   * Re-registers after the OS rotated the token or on app start. Does nothing
   * unless the user enabled push for this profile and the token changed.
   */
  async sync(
    currentToken?: string,
    opts: { force?: boolean } = {},
  ): Promise<PushStatus> {
    const stored = await this.stored();
    if (!stored) return this.status();
    const blocker = pushBlocker(this.deps.platform);
    if (blocker) return { kind: "unavailable", reason: blocker };
    if ((await this.deps.platform.getPermission()) !== "granted")
      return { kind: "permission_denied" };
    let token = currentToken;
    if (!token) {
      try {
        token = await this.deps.platform.getExpoPushToken(
          this.deps.platform.projectId as string,
        );
      } catch {
        return { kind: "error", code: "token" };
      }
    }
    if (token === stored.token && !opts.force)
      return { kind: "enabled", token };
    return this.register(token);
  }

  private async register(token: string): Promise<PushStatus> {
    const { platform, api, storage, profile } = this.deps;
    const deviceId = await platform.getDeviceId();
    try {
      const { id } = await api.register({
        token,
        deviceId,
        ...(platform.os === "other" ? {} : { platform: platform.os }),
      });
      const record: StoredRegistration = {
        v: 1,
        registrationId: id,
        token,
        deviceId,
        serverUrl: profile.url,
      };
      await storage.set(JSON.stringify(record));
      return { kind: "enabled", token };
    } catch (e) {
      const status = (e as { status?: number }).status;
      return {
        kind: "error",
        code: status === 503 ? "server_disabled" : "register",
      };
    }
  }

  /**
   * Removes the registration (opt-out, sign-out, profile removal). The local
   * record is always cleared; a failed server call is reported so the caller
   * can decide, but never blocks signing out (the server also deletes
   * registrations when the session ends).
   */
  async disable(): Promise<{ serverNotified: boolean }> {
    const stored = await this.stored();
    await this.deps.storage.clear();
    if (!stored) return { serverNotified: true };
    try {
      await this.deps.api.unregister(stored.registrationId);
      return { serverNotified: true };
    } catch {
      return { serverNotified: false };
    }
  }
}

/** Keeps one registrar per profile; token rotation fans out to all opted-in profiles. */
export class PushManager {
  private readonly registrars = new Map<string, PushRegistrar>();

  constructor(
    private readonly make: (profile: ServerProfile) => PushRegistrar,
    private readonly isSignedIn: (profileId: string) => boolean,
  ) {}

  for(profile: ServerProfile): PushRegistrar {
    let r = this.registrars.get(profile.id);
    if (!r) {
      r = this.make(profile);
      this.registrars.set(profile.id, r);
    }
    return r;
  }

  forget(profileId: string): void {
    this.registrars.delete(profileId);
  }

  /** App start or OS token rotation: re-register every signed-in, opted-in profile. */
  async syncAll(
    profiles: readonly ServerProfile[],
    token?: string,
  ): Promise<Record<string, PushStatus>> {
    const out: Record<string, PushStatus> = {};
    // In parallel so one unreachable server does not delay the others.
    await Promise.all(
      profiles
        .filter((p) => this.isSignedIn(p.id))
        .map(async (p) => {
          out[p.id] = await this.for(p).sync(token);
        }),
    );
    return out;
  }
}

// ---------------------------------------------------------------------------
// Notification tap handling
// ---------------------------------------------------------------------------

export type NotificationTarget =
  | { kind: "list"; profileId: string; listId: string }
  | { kind: "lists"; profileId: string }
  | { kind: "ignore"; reason: "malformed" | "unknown_server" | "ambiguous" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Resolves the opaque `data` of a tapped notification to a stored profile.
 * Payload shape: `{ v, kind: "list" | "household", listId, counts, server? }`.
 * The server adds the origin of its PUBLIC_URL as `server`; it must then match a stored
 * profile. Without it the target is only unambiguous when exactly one signed-in
 * profile exists. Never trusts the payload to pick a profile that is not stored
 * and never produces a URL, only ids.
 */
export function resolveNotificationTarget(
  data: unknown,
  profiles: readonly ServerProfile[],
  signedIn: Readonly<Record<string, boolean>>,
): NotificationTarget {
  if (typeof data !== "object" || data === null)
    return { kind: "ignore", reason: "malformed" };
  const d = data as Record<string, unknown>;
  const kind = d["kind"];
  if (kind !== "list" && kind !== "household")
    return { kind: "ignore", reason: "malformed" };
  const listId = d["listId"];
  const validList = typeof listId === "string" && UUID.test(listId);
  if (kind === "list" && !validList)
    return { kind: "ignore", reason: "malformed" };

  let profile: ServerProfile | undefined;
  if (d["server"] !== undefined) {
    // The server sends its PUBLIC_URL origin; stored profile urls may carry a
    // sub-path, so compare origins (both normalised). Several profiles on one
    // origin are only unambiguous when exactly one of them is signed in.
    const n =
      typeof d["server"] === "string"
        ? normalizeServerUrl(d["server"])
        : undefined;
    if (!n?.ok) return { kind: "ignore", reason: "malformed" };
    const origin = new URL(n.url).origin;
    const matches = profiles.filter((p) => {
      try {
        return new URL(p.url).origin === origin;
      } catch {
        return false;
      }
    });
    if (matches.length > 1) {
      const live = matches.filter((p) => signedIn[p.id] === true);
      if (live.length !== 1) return { kind: "ignore", reason: "ambiguous" };
      profile = live[0];
    } else profile = matches[0];
  } else {
    const candidates = profiles.filter((p) => signedIn[p.id] === true);
    if (candidates.length > 1) return { kind: "ignore", reason: "ambiguous" };
    profile = candidates[0];
  }
  if (!profile) return { kind: "ignore", reason: "unknown_server" };
  return kind === "list" && typeof listId === "string"
    ? { kind: "list", profileId: profile.id, listId }
    : { kind: "lists", profileId: profile.id };
}
