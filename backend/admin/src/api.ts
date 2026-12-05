import {
  createCsrfMiddleware,
  createOpenTrolleyApiClient,
  type ErrorResponse,
} from "@opentrolley/api-client";

let csrfToken: string | undefined;

export function setCsrfToken(token: string | undefined): void {
  csrfToken = token;
}

/** Same-origin cookie session + CSRF header, as the main web app. */
export const api = createOpenTrolleyApiClient({
  baseUrl: typeof window === "undefined" ? "" : window.location.origin,
  credentials: "same-origin",
  // Resolved lazily so tests can replace the global fetch.
  fetch: (request: Request) => globalThis.fetch(request),
});
api.use(createCsrfMiddleware(() => csrfToken));

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type Result<T> = {
  data?: T;
  error?: unknown;
  response: Response;
};

/** Unwraps an openapi-fetch result, throwing an ApiError on failure. */
export async function unwrap<T>(promise: Promise<Result<T>>): Promise<T> {
  let result: Result<T>;
  try {
    result = await promise;
  } catch {
    throw new ApiError(0, "network_error", "Network error");
  }
  if (!result.response.ok) {
    const body = result.error as ErrorResponse | undefined;
    throw new ApiError(
      result.response.status,
      body?.error?.code ?? "error",
      body?.error?.message ?? "Request failed",
    );
  }
  return result.data as T;
}
