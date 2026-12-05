import type { Middleware } from "openapi-fetch";

/**
 * openapi-fetch middleware for web clients: adds the CSRF header to mutating
 * requests. `getToken` returns the token from the login/setup/session response.
 */
export function createCsrfMiddleware(
  getToken: () => string | undefined,
): Middleware {
  return {
    onRequest({ request }) {
      const token = getToken();
      if (token && !["GET", "HEAD", "OPTIONS"].includes(request.method)) {
        request.headers.set("X-CSRF-Token", token);
      }
      return request;
    },
  };
}
