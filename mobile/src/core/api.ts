import createClient, { type Client, type Middleware } from "openapi-fetch";

import {
  AuthError,
  type LoginResult,
  type RefreshTransport,
  type SessionInfo,
  type TokenManager,
  type TokenPair,
} from "./auth";

/**
 * Auth endpoints used by the mobile app. Declared locally until the generated
 * `@opentrolley/api-client` schema covers them; the shapes are documented in docs/mobile.md.
 */
export interface MobileAuthPaths {
  "/api/v1/auth/login": {
    post: {
      requestBody: {
        content: {
          "application/json": {
            email: string;
            password: string;
            deviceName?: string;
            client: "mobile";
          };
        };
      };
      responses: { 200: { content: { "application/json": LoginResult } } };
    };
  };
  "/api/v1/auth/refresh": {
    post: {
      requestBody: {
        content: { "application/json": { refreshToken: string } };
      };
      responses: { 200: { content: { "application/json": TokenPair } } };
    };
  };
  "/api/v1/auth/logout": {
    post: {
      requestBody: {
        content: { "application/json": { refreshToken?: string } };
      };
      responses: { 204: { content: never } };
    };
  };
  "/api/v1/auth/sessions": {
    get: {
      responses: {
        200: { content: { "application/json": { sessions: SessionInfo[] } } };
      };
    };
  };
  "/api/v1/auth/sessions/{id}": {
    delete: {
      parameters: { path: { id: string } };
      responses: { 204: { content: never } };
    };
  };
}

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
  const pristine = new WeakMap<Request, Request>();
  return {
    async onRequest({ request }) {
      if (isPublic(request)) return undefined;
      pristine.set(request, request.clone());
      request.headers.set(
        "Authorization",
        `Bearer ${await tokens.getAccessToken()}`,
      );
      return request;
    },
    async onResponse({ request, response }) {
      if (response.status !== 401 || isPublic(request)) return undefined;
      const original = pristine.get(request);
      if (!original) return undefined;
      const token = await tokens.refresh();
      const retry = new Request(original, {
        headers: new Headers(original.headers),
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
  client: Client<MobileAuthPaths>;
  login(
    email: string,
    password: string,
    deviceName?: string,
  ): Promise<LoginResult>;
  logout(): Promise<void>;
  listSessions(): Promise<SessionInfo[]>;
  revokeSession(id: string): Promise<void>;
}

/** Builds an unauthenticated transport used by TokenManager to rotate refresh tokens. */
export function createRefreshTransport(
  baseUrl: string,
  doFetch: FetchLike = (r) => fetch(r),
): RefreshTransport {
  const client = createClient<MobileAuthPaths>({ baseUrl, fetch: doFetch });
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
      if (!res.response.ok || !res.data) throw toAuthError(res.response.status);
      return res.data;
    },
  };
}

export function createProfileApi(
  baseUrl: string,
  tokens: TokenManager,
  doFetch: FetchLike = (r) => fetch(r),
): ProfileApi {
  const client = createClient<MobileAuthPaths>({ baseUrl, fetch: doFetch });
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
      if (!data) throw new AuthError("server");
      await tokens.setTokens(data);
      return data;
    },
    async logout() {
      const refresh = await tokens.readRefreshToken();
      try {
        await call(() =>
          client.POST("/api/v1/auth/logout", {
            body: refresh ? { refreshToken: refresh } : {},
          }),
        );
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
