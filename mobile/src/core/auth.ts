import { secretKey, type SecretStore } from "./namespacing";
import type {
  AuthResponse,
  SessionInfo,
  TokenPair,
} from "@opentrolley/api-client";

/**
 * Mobile auth contract (bearer access token + rotating refresh token), taken from
 * the generated `@opentrolley/api-client` types. The refresh token is single-use:
 * replaying an already rotated token revokes the whole server session.
 */
export type { AuthResponse, SessionInfo, TokenPair };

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
  /** Bumped on sign-out so an in-flight refresh can never resurrect wiped tokens. */
  private epoch = 0;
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
    const expires = Date.parse(pair.accessTokenExpiresAt);
    // An unparseable expiry means "unknown": treat as already expired so we refresh next time.
    this.expiresAt = Number.isNaN(expires) ? 0 : expires;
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

  /**
   * Called after a 401 for a request sent with `usedToken`. If another caller already
   * rotated the tokens in the meantime, reuses the new access token instead of
   * rotating again.
   */
  async refreshAfterRejection(usedToken: string | null): Promise<string> {
    if (this.access && usedToken && this.access !== usedToken && !this.inflight)
      return this.access;
    return this.refresh();
  }

  /** Forces a refresh. Concurrent callers share one request. */
  refresh(): Promise<string> {
    this.inflight ??= this.doRefresh().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  async signOutLocal(): Promise<void> {
    this.epoch++;
    this.access = null;
    this.expiresAt = 0;
    await this.opts.store.clear();
    this.opts.onSignedOut?.();
  }

  private async doRefresh(): Promise<string> {
    const epoch = this.epoch;
    const { refresh } = await this.opts.store.read();
    if (!refresh) throw new AuthError("signed_out");
    try {
      const pair = await this.opts.transport.refresh(refresh);
      // Signed out (logout/remove profile) while the request was in flight: drop the result.
      if (epoch !== this.epoch) throw new AuthError("signed_out");
      await this.setTokens(pair);
      return pair.accessToken;
    } catch (err) {
      if (
        err instanceof AuthError &&
        err.code === "invalid_credentials" &&
        epoch === this.epoch
      ) {
        await this.signOutLocal();
        throw new AuthError("signed_out", err.status);
      }
      throw err; // transient: keep tokens, caller may retry later
    }
  }
}
