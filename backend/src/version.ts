import { readFileSync } from "node:fs";

/** The server version from backend/package.json ("unknown" when unreadable). */
export const serverVersion: string = (() => {
  try {
    const pkg = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ) as { version?: string };
    return pkg.version ?? "unknown";
  } catch {
    return "unknown";
  }
})();
