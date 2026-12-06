import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { Config } from "./config.js";

/**
 * Resolves the application secrets. An explicit SESSION_SECRET wins; otherwise a
 * secret is generated once and persisted (mode 0600) in DATA_DIR/secrets.json so
 * it survives container recreation as long as the data volume does.
 */
export async function resolveSessionSecret(config: Config): Promise<string> {
  if (config.sessionSecret) return config.sessionSecret;

  const file = join(config.dataDir, "secrets.json");
  try {
    const parsed = JSON.parse(await readFile(file, "utf8")) as {
      sessionSecret?: string;
    };
    if (
      typeof parsed.sessionSecret === "string" &&
      parsed.sessionSecret.length >= 32
    ) {
      return parsed.sessionSecret;
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  await mkdir(config.dataDir, { recursive: true });
  const sessionSecret = randomBytes(48).toString("base64url");
  try {
    // "wx": never overwrite a secret another replica created in the meantime.
    await writeFile(file, JSON.stringify({ sessionSecret }, null, 2), {
      mode: 0o600,
      flag: "wx",
    });
    await chmod(file, 0o600);
    return sessionSecret;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    const parsed = JSON.parse(await readFile(file, "utf8")) as {
      sessionSecret?: string;
    };
    if (
      typeof parsed.sessionSecret !== "string" ||
      parsed.sessionSecret.length < 32
    ) {
      throw new Error(
        `${file} exists but holds no valid sessionSecret; fix or delete it.`,
        { cause: error },
      );
    }
    return parsed.sessionSecret;
  }
}
