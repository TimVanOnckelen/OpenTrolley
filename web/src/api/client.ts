import {
  createCsrfMiddleware,
  createOpenTrolleyApiClient,
  type OpenTrolleyApiClient,
} from "@opentrolley/api-client";

let csrfToken: string | undefined;

/** Called by the auth flows (session, login, setup) with the token from the server response. */
export function setCsrfToken(token: string | undefined): void {
  csrfToken = token;
}

export function hasCsrfToken(): boolean {
  return csrfToken !== undefined;
}

let client: OpenTrolleyApiClient | undefined;

/** Typed API client: cookie session + CSRF header on mutating requests. */
export function api(): OpenTrolleyApiClient {
  if (!client) {
    client = createOpenTrolleyApiClient({
      baseUrl: window.location.origin,
      credentials: "include",
      // Resolve fetch lazily so tests (and polyfills) can replace it.
      fetch: (request) => globalThis.fetch(request),
    });
    client.use(createCsrfMiddleware(() => csrfToken));
  }
  return client;
}

/** Drop the memoised client and token (tests, logout). */
export function resetApiClient(): void {
  client = undefined;
  csrfToken = undefined;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface Result<D> {
  data?: D | undefined;
  error?: unknown;
  response: Response;
}

/** Unwrap an openapi-fetch result: return `data` or throw an ApiError. */
export async function unwrap<D>(promise: Promise<Result<D>>): Promise<D> {
  let result: Result<D>;
  try {
    result = await promise;
  } catch (cause) {
    throw new ApiError(0, "network_error", "Network error", cause);
  }
  if (!result.response.ok) {
    const body = result.error as
      | { error?: { code?: string; message?: string; details?: unknown } }
      | undefined;
    throw new ApiError(
      result.response.status,
      body?.error?.code ?? "unknown_error",
      body?.error?.message ?? `HTTP ${result.response.status}`,
      body?.error?.details,
    );
  }
  return result.data as D;
}

/** Stable machine-readable code of an API error body, if any. */
export function errorCode(error: unknown): string {
  return (
    (error as { error?: { code?: string } } | undefined)?.error?.code ??
    "network_error"
  );
}
