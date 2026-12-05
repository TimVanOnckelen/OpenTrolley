import { secretKey, type SecretStore } from "./namespacing";

/**
 * Mobile auth contract (bearer access token + rotating refresh token).
 * Mirrors the backend auth endpoints; see docs/mobile.md.
 */
export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  /** Access token lifetime in seconds. */
  expiresIn: number;
}

export interface AuthUser {
  id: string;
  email: string;
  displayName?: string;
}

export interface LoginResult extends TokenPair {
  user?: AuthUser;
}

export interface SessionInfo {
  id: string;
  deviceName: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  current: boolean;
}

export type AuthErrorCode =
  "invalid_credentials" | "rate_limited" | "network" | "server" | "signed_out";

export class AuthError extends Error {
  constructor(
    readonly code: AuthErrorCode,
    readonly status?: number,
  ) {
    super(code);
    this.name = "AuthError";
  }
}

/** Transport used by TokenManager; implemented over the API client in api.ts. */
export interface RefreshTransport {
  refresh(refreshToken: string): Promise<TokenPair>;
}

/** Secure persistence of one profile's tokens. */
export class TokenStore {
  constructor(
    private readonly secrets: SecretStore,
    private readonly profileId: string,
  ) {}

  async read(): Promise<{ access: string | null; refresh: string | null }> {
    const [access, refresh] = await Promise.all([
      this.secrets.getItemAsync(secretKey(this.profileId, "access")),
      this.secrets.getItemAsync(secretKey(this.profileId, "refresh")),
    ]);
    return { access, refresh };
  }

  async write(
    pair: Pick<TokenPair, "accessToken" | "refreshToken">,
  ): Promise<void> {
    // Refresh token first: it is the long-lived credential and must never be lost
    // if the process dies between the two writes.
    await this.secrets.setItemAsync(
      secretKey(this.profileId, "refresh"),
      pair.refreshToken,
    );
    await this.secrets.setItemAsync(
      secretKey(this.profileId, "access"),
      pair.accessToken,
    );
  }

  async clear(): Promise<void> {
    await Promise.all([
      this.secrets.deleteItemAsync(secretKey(this.profileId, "access")),
      this.secrets.deleteItemAsync(secretKey(this.profileId, "refresh")),
    ]);
  }
}

export interface TokenManagerOptions {
  store: TokenStore;
  transport: RefreshTransport;
  now?: () => number;
  /** Refresh this many ms before the access token expires. */
  skewMs?: number;
  onSignedOut?: () => void;
}

/**
 * Holds the access token in memory, refreshes it (single-flight) when expired or
 * rejected, and persists the rotated refresh token before using the new access token.
 * A refresh rejected by the server (401/403) signs the profile out.
 */
export class TokenManager {
  private access: string | null = null;
  private expiresAt = 0;
  private inflight: Promise<string> | null = null;
  private readonly now: () => number;
  private readonly skewMs: number;

  constructor(private readonly opts: TokenManagerOptions) {
    this.now = opts.now ?? Date.now;
    this.skewMs = opts.skewMs ?? 30_000;
  }

  /** Stores tokens right after login. */
  async setTokens(pair: TokenPair): Promise<void> {
    await this.opts.store.write(pair);
    this.access = pair.accessToken;
    this.expiresAt = this.now() + pair.expiresIn * 1000;
  }

  async readRefreshToken(): Promise<string | null> {
    return (await this.opts.store.read()).refresh;
  }

  async isSignedIn(): Promise<boolean> {
    return (await this.opts.store.read()).refresh !== null;
  }

  /** Returns a usable access token, refreshing if needed. Throws AuthError("signed_out"). */
  async getAccessToken(): Promise<string> {
    if (this.access && this.now() < this.expiresAt - this.skewMs)
      return this.access;
    return this.refresh();
  }

  /** Forces a refresh (e.g. after a 401). Concurrent callers share one request. */
  refresh(): Promise<string> {
    this.inflight ??= this.doRefresh().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  async signOutLocal(): Promise<void> {
    this.access = null;
    this.expiresAt = 0;
    await this.opts.store.clear();
    this.opts.onSignedOut?.();
  }

  private async doRefresh(): Promise<string> {
    const { refresh } = await this.opts.store.read();
    if (!refresh) throw new AuthError("signed_out");
    try {
      const pair = await this.opts.transport.refresh(refresh);
      await this.setTokens(pair);
      return pair.accessToken;
    } catch (err) {
      if (err instanceof AuthError && err.code === "invalid_credentials") {
        await this.signOutLocal();
        throw new AuthError("signed_out", err.status);
      }
      throw err; // transient: keep tokens, caller may retry later
    }
  }
}
