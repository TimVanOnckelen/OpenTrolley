import { createOpenTrolleyApiClient } from "@opentrolley/api-client";

/** Major API versions this app build can talk to. */
export const SUPPORTED_API_MAJORS: readonly number[] = [1];

export type ProbeErrorCode =
  "unreachable" | "timeout" | "http_error" | "not_opentrolley" | "incompatible";

export type ProbeResult =
  | { ok: true; apiVersion: string | null; serverVersion: string | null }
  | {
      ok: false;
      error: ProbeErrorCode;
      status?: number;
      apiVersion?: string;
    };

type FetchLike = (input: Request) => Promise<Response>;

/** Parses "1", "v1", "1.4" or 1 into its major number. */
export function parseApiMajor(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value !== "string") return null;
  const m = /^v?(\d+)(?:\.\d+)*$/.exec(value.trim());
  return m ? Number(m[1]) : null;
}

/**
 * Probes `GET /api/v1/health`. The health body must be `{ status: "ok" }`.
 * Optional `apiVersion` (string/number) and `version` fields enable the
 * compatibility check; servers that omit `apiVersion` are assumed compatible
 * because the `/api/v1` prefix already pins the major version.
 */
export async function probeServer(
  baseUrl: string,
  options: { fetch?: FetchLike; timeoutMs?: number } = {},
): Promise<ProbeResult> {
  const { timeoutMs = 8000 } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const doFetch: FetchLike = options.fetch ?? ((req) => fetch(req));
  const client = createOpenTrolleyApiClient({
    baseUrl,
    // Race against the abort signal as well, so a fetch that ignores abort still times out.
    fetch: (req) =>
      Promise.race([
        doFetch(new Request(req, { signal: controller.signal })),
        new Promise<never>((_, reject) =>
          controller.signal.addEventListener("abort", () =>
            reject(new Error("aborted")),
          ),
        ),
      ]),
  });

  try {
    const { data, response } = await client.GET("/api/v1/health");
    if (!response.ok) {
      // A 404/HTML page from some unrelated site is "not OpenTrolley", 5xx is a server problem.
      return {
        ok: false,
        error: response.status >= 500 ? "http_error" : "not_opentrolley",
        status: response.status,
      };
    }
    if (!data || data.status !== "ok") {
      return { ok: false, error: "not_opentrolley", status: response.status };
    }
    const extra = data as Record<string, unknown>;
    const rawApi = extra["apiVersion"];
    if (rawApi !== undefined) {
      const major = parseApiMajor(rawApi);
      if (major === null || !SUPPORTED_API_MAJORS.includes(major)) {
        return { ok: false, error: "incompatible", apiVersion: String(rawApi) };
      }
    }
    return {
      ok: true,
      apiVersion: rawApi === undefined ? null : String(rawApi),
      serverVersion:
        typeof extra["version"] === "string"
          ? (extra["version"] as string)
          : null,
    };
  } catch (err) {
    if (controller.signal.aborted) return { ok: false, error: "timeout" };
    // Non-JSON bodies surface as SyntaxError from the typed client.
    if (err instanceof SyntaxError)
      return { ok: false, error: "not_opentrolley" };
    return { ok: false, error: "unreachable" };
  } finally {
    clearTimeout(timer);
  }
}
