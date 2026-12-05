export type UrlErrorCode =
  | "empty"
  | "malformed"
  | "unsupported_scheme"
  | "credentials_in_url"
  | "insecure_not_allowed";

export type UrlWarning = "insecure_local";

export type UrlResult =
  | { ok: true; url: string; host: string; warnings: UrlWarning[] }
  | { ok: false; error: UrlErrorCode };

/** True for localhost, loopback, RFC1918 LAN ranges, link-local and `.local` mDNS names. */
export function isLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host.endsWith(".local") || host.endsWith(".lan")) return true;
  if (host === "::1") return true;
  if (/^f[cd][0-9a-f]{2}:/.test(host) || /^fe80:/.test(host)) return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return (
    a === 127 ||
    a === 10 ||
    (a === 192 && b === 168) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 169 && b === 254)
  );
}

/**
 * Normalises user-entered or QR-supplied server URLs.
 * - https is required, except http for localhost/LAN hosts (reported as a warning).
 * - A missing scheme defaults to https (http for local hosts).
 * - Query, fragment and trailing slashes are dropped; a path prefix is kept
 *   so servers behind a reverse-proxy sub-path keep working.
 */
export function normalizeServerUrl(input: string): UrlResult {
  const raw = input.trim();
  if (raw === "") return { ok: false, error: "empty" };

  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(raw);
  let candidate = raw;
  if (!hasScheme) {
    if (
      /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw) &&
      !/^[^/]*:\d+(\/|$)/.test(raw)
    ) {
      return { ok: false, error: "unsupported_scheme" };
    }
    const hostPart = raw.split(/[/?#]/)[0] ?? "";
    const hostname = hostPart.replace(/:\d+$/, "");
    candidate = `${isLocalHost(hostname) ? "http" : "https"}://${raw}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, error: "malformed" };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "unsupported_scheme" };
  }
  if (parsed.username !== "" || parsed.password !== "") {
    return { ok: false, error: "credentials_in_url" };
  }
  if (parsed.hostname === "" || /\s/.test(raw)) {
    return { ok: false, error: "malformed" };
  }

  const warnings: UrlWarning[] = [];
  if (parsed.protocol === "http:") {
    if (!isLocalHost(parsed.hostname)) {
      return { ok: false, error: "insecure_not_allowed" };
    }
    warnings.push("insecure_local");
  }

  const path = parsed.pathname.replace(/\/+$/, "");
  const url = `${parsed.protocol}//${parsed.host}${path}`;
  return { ok: true, url, host: parsed.hostname, warnings };
}
