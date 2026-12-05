import {
  createCsrfMiddleware,
  createOpenTrolleyApiClient,
  type ErrorResponse,
} from "@opentrolley/api-client";

let csrfToken: string | undefined;

/** Remember the CSRF token returned by setup/login/redeem for mutating calls. */
export function setCsrfToken(token: string | undefined): void {
  csrfToken = token;
}

export const api = createOpenTrolleyApiClient({
  baseUrl: typeof window === "undefined" ? "" : window.location.origin,
  credentials: "same-origin",
  // Resolved lazily so tests (and polyfills) can replace the global fetch.
  fetch: (request: Request) => globalThis.fetch(request),
});
api.use(createCsrfMiddleware(() => csrfToken));

/** Stable machine-readable code of an API error body, if any. */
export function errorCode(error: unknown): string {
  return (error as ErrorResponse | undefined)?.error?.code ?? "network_error";
}
