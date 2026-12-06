/**
 * SSRF guard for Web Push subscription endpoints. The server POSTs to whatever
 * URL a user registers, so only the browser vendors' push services are allowed
 * by default (an allowlist is stronger than IP filtering: no DNS rebinding).
 * Override with PUSH_ENDPOINT_ALLOWLIST (e.g. for a self-hosted UnifiedPush gateway).
 */
export const DEFAULT_ENDPOINT_ALLOWLIST = [
  "fcm.googleapis.com",
  "updates.push.services.mozilla.com",
  "*.push.services.mozilla.com",
  "*.notify.windows.com",
  "web.push.apple.com",
];

export function parseEndpointAllowlist(raw: string): string[] {
  const entries = raw
    .split(",")
    .map((v) => v.trim().toLowerCase())
    .filter((v) => v !== "");
  return entries.length > 0 ? entries : DEFAULT_ENDPOINT_ALLOWLIST;
}

/** True for an https URL without credentials whose host (and port) is allowlisted. */
export function isAllowedPushEndpoint(
  value: string,
  allowlist: readonly string[],
): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password) return false;
  const host = url.hostname;
  // Never a bare IP (v4 dotted, v6 bracketed) or single-label name.
  if (host.includes(":") || !host.includes(".") || /^[\d.]+$/.test(host))
    return false;
  const port = url.port || "443";
  return allowlist.some((entry) => {
    const [pattern = "", entryPort = "443"] = entry.split(":");
    if (entryPort !== port) return false;
    if (pattern.startsWith("*.")) {
      const suffix = pattern.slice(1); // ".example.com"
      return host.length > suffix.length && host.endsWith(suffix);
    }
    return host === pattern;
  });
}
