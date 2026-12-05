import { normalizeServerUrl, type UrlResult, type UrlWarning } from "./url";

/**
 * Setup QR payload: `opentrolley://server?url=<server url>&name=<display name>`
 * Only non-secret metadata is allowed. Tokens, passwords, invite codes and
 * similar parameters are refused outright (INST-08).
 */
export const QR_SCHEME = "opentrolley:";
export const QR_HOST = "server";
export const MAX_NAME_LENGTH = 60;

const ALLOWED_PARAMS = new Set(["url", "name"]);
const SECRET_HINT =
  /token|secret|pass|pwd|key|code|invite|credential|session|auth|bearer|jwt/i;

/** Strips control and bidi-override characters, then trims and truncates a display name. */
export function sanitizeName(name: string): string {
  return name
    .replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, "")
    .trim()
    .slice(0, MAX_NAME_LENGTH);
}

export type QrErrorCode =
  | "not_opentrolley"
  | "malformed"
  | "missing_url"
  | "contains_secret"
  | "unexpected_params"
  | "invalid_url";

export type QrResult =
  | { ok: true; url: string; name?: string; warnings: UrlWarning[] }
  | {
      ok: false;
      error: QrErrorCode;
      urlError?: Extract<UrlResult, { ok: false }>["error"];
    };

export function parseSetupQr(data: string): QrResult {
  const text = data.trim();
  if (!text.toLowerCase().startsWith(`${QR_SCHEME}//`)) {
    return { ok: false, error: "not_opentrolley" };
  }
  let parsed: URL;
  try {
    parsed = new URL(text);
  } catch {
    return { ok: false, error: "malformed" };
  }
  if (parsed.hostname.toLowerCase() !== QR_HOST) {
    return { ok: false, error: "not_opentrolley" };
  }
  if (parsed.username !== "" || parsed.password !== "" || parsed.hash !== "") {
    return { ok: false, error: "contains_secret" };
  }

  const params = new Map<string, string>();
  for (const [key, value] of parsed.searchParams) {
    if (SECRET_HINT.test(key)) return { ok: false, error: "contains_secret" };
    if (!ALLOWED_PARAMS.has(key) || params.has(key)) {
      return { ok: false, error: "unexpected_params" };
    }
    params.set(key, value);
  }

  const rawUrl = params.get("url");
  if (rawUrl === undefined || rawUrl.trim() === "") {
    return { ok: false, error: "missing_url" };
  }
  const normalized = normalizeServerUrl(rawUrl);
  if (!normalized.ok) {
    return { ok: false, error: "invalid_url", urlError: normalized.error };
  }
  // The server URL itself must not smuggle credentials in its query either.
  try {
    const inner = new URL(
      rawUrl.includes("://") ? rawUrl : `https://${rawUrl}`,
    );
    for (const key of inner.searchParams.keys()) {
      if (SECRET_HINT.test(key)) return { ok: false, error: "contains_secret" };
    }
  } catch {
    /* normalizeServerUrl already validated */
  }

  const name = sanitizeName(params.get("name") ?? "");
  return {
    ok: true,
    url: normalized.url,
    ...(name ? { name } : {}),
    warnings: normalized.warnings,
  };
}

export function buildSetupQr(url: string, name?: string): string {
  const q = new URLSearchParams({ url });
  if (name) q.set("name", name);
  return `${QR_SCHEME}//${QR_HOST}?${q.toString()}`;
}
