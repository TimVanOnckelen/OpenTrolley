import type { AuthResponse, paths } from "@opentrolley/api-client";
import createClient, { type Client, type Middleware } from "openapi-fetch";

import {
  AuthError,
  type RefreshTransport,
  type SessionInfo,
  type TokenManager,
} from "./auth";

type FetchLike = (input: Request) => Promise<Response>;

const PUBLIC_PATHS = ["/auth/login", "/auth/refresh"];

function isPublic(request: Request): boolean {
  const path = new URL(request.url).pathname;
  return PUBLIC_PATHS.some((p) => path.endsWith(p));
}

/**
 * Bearer middleware bound to one profile's TokenManager. Attaches the access
 * token and transparently refreshes + retries once on a 401.
 */
export function createBearerMiddleware(
  tokens: TokenManager,
  doFetch: FetchLike,
): Middleware {
  const pristine = new WeakMap<Request, { copy: Request; token: string }>();
  return {
    async onRequest({ request }) {
      if (isPublic(request)) return undefined;
      const token = await tokens.getAccessToken();
      pristine.set(request, { copy: request.clone(), token });
      request.headers.set("Authorization", `Bearer ${token}`);
      return request;
    },
    async onResponse({ request, response }) {
      if (response.status !== 401 || isPublic(request)) return undefined;
      const entry = pristine.get(request);
      if (!entry) return undefined;
      const token = await tokens.refreshAfterRejection(entry.token);
      const retry = new Request(entry.copy, {
        headers: new Headers(entry.copy.headers),
      });
      retry.headers.set("Authorization", `Bearer ${token}`);
      return doFetch(retry);
    },
  };
}

function toAuthError(status: number): AuthError {
  if (status === 401 || status === 403)
    return new AuthError("invalid_credentials", status);
  if (status === 429) return new AuthError("rate_limited", status);
  return new AuthError("server", status);
}

export interface ProfileApi {
  client: Client<paths>;
  login(
    email: string,
    password: string,
    deviceName?: string,
  ): Promise<AuthResponse>;
  logout(): Promise<void>;
  listSessions(): Promise<SessionInfo[]>;
  revokeSession(id: string): Promise<void>;
}

/** Builds an unauthenticated transport used by TokenManager to rotate refresh tokens. */
export function createRefreshTransport(
  baseUrl: string,
  doFetch: FetchLike = (r) => fetch(r),
): RefreshTransport {
  const client = createClient<paths>({
    baseUrl,
    fetch: doFetch,
    redirect: "error",
  });
  return {
    async refresh(refreshToken) {
      let res;
      try {
        res = await client.POST("/api/v1/auth/refresh", {
          body: { refreshToken },
        });
      } catch {
        throw new AuthError("network");
      }
      if (!res.response.ok) throw toAuthError(res.response.status);
      if (!res.data?.tokens) throw new AuthError("server", res.response.status);
      return res.data.tokens;
    },
  };
}

export function createProfileApi(
  baseUrl: string,
  tokens: TokenManager,
  doFetch: FetchLike = (r) => fetch(r),
): ProfileApi {
  const client = createClient<paths>({
    baseUrl,
    fetch: doFetch,
    redirect: "error",
  });
  client.use(createBearerMiddleware(tokens, doFetch));

  async function call<T>(
    fn: () => Promise<{ data?: T; response: Response }>,
  ): Promise<T | undefined> {
    let res;
    try {
      res = await fn();
    } catch (err) {
      if (err instanceof AuthError) throw err;
      throw new AuthError("network");
    }
    if (!res.response.ok) throw toAuthError(res.response.status);
    return res.data;
  }

  return {
    client,
    async login(email, password, deviceName) {
      const data = await call(() =>
        client.POST("/api/v1/auth/login", {
          body: {
            email,
            password,
            client: "mobile",
            ...(deviceName ? { deviceName } : {}),
          },
        }),
      );
      if (!data?.tokens) throw new AuthError("server");
      await tokens.setTokens(data.tokens);
      return data;
    },
    async logout() {
      try {
        // The server revokes the session identified by the bearer token (no body).
        await call(() => client.POST("/api/v1/auth/logout"));
      } catch {
        // Offline/expired: still sign out locally so the device never stays stuck.
      }
      await tokens.signOutLocal();
    },
    async listSessions() {
      const data = await call(() => client.GET("/api/v1/auth/sessions"));
      return data?.sessions ?? [];
    },
    async revokeSession(id) {
      await call(() =>
        client.DELETE("/api/v1/auth/sessions/{id}", {
          params: { path: { id } },
        }),
      );
    },
  };
}
