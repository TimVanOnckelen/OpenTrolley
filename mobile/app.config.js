/**
 * Dynamic Expo config layered on app.json (mirrors Famlin's approach).
 *
 * - `APP_VARIANT=development` installs next to the store app (own bundle id,
 *   name) so a dev build never replaces or shares data with the real app.
 * - The Android versionCode is derived from the semver version and the Expo SDK
 *   major, so it increases with every release without manual bookkeeping; the
 *   iOS buildNumber is the plain semver.
 * - Push needs an EAS project (Expo push tokens are issued per project) and, on
 *   Android, a Firebase `google-services.json`. Both come from the environment
 *   so forks and self-hosters bring their own; without them the app builds and
 *   runs, with push disabled and an explanation in Settings.
 */
const { existsSync, readFileSync } = require("fs");
const { join } = require("path");

function expoMajor() {
  for (const rel of ["node_modules/expo", "../node_modules/expo"]) {
    try {
      const pkg = JSON.parse(
        readFileSync(join(__dirname, rel, "package.json"), "utf8"),
      );
      return parseInt(pkg.version.split(".")[0], 10);
    } catch {
      /* try the next location (workspace hoisting) */
    }
  }
  // Never fall back to 0: that would make versionCode drop below earlier releases.
  throw new Error("[app.config] cannot determine the installed Expo SDK major");
}

function versionCodeFromVersion(version) {
  // Pre-release/build suffixes ("1.2.3-beta.1") do not change the code.
  const [major, minor, patch] = version
    .split(/[-+]/)[0]
    .split(".")
    .map((n) => parseInt(n, 10) || 0);
  if (minor > 99 || patch > 99 || major > 999)
    throw new Error(
      `[app.config] version ${version} exceeds versionCode range`,
    );
  return expoMajor() * 10000000 + major * 10000 + minor * 100 + patch;
}

const IS_DEV_VARIANT = process.env.APP_VARIANT === "development";
const BASE_ID = "org.opentrolley.app";
const APP_ID = IS_DEV_VARIANT ? `${BASE_ID}.dev` : BASE_ID;

/** Optional: path to the Firebase config (EAS file variable or local path). */
function googleServicesFile() {
  const file = process.env.GOOGLE_SERVICES_JSON;
  if (!file) return undefined;
  if (!existsSync(file) && !existsSync(join(__dirname, file))) {
    console.warn(
      `[app.config] GOOGLE_SERVICES_JSON=${file} not found; building without Android push.`,
    );
    return undefined;
  }
  return file;
}

module.exports = ({ config }) => {
  const version = config.version ?? "0.0.0";
  const projectId = (process.env.EAS_PROJECT_ID ?? "").trim();
  const gsf = googleServicesFile();
  return {
    ...config,
    name: IS_DEV_VARIANT ? "OpenTrolley (dev)" : config.name,
    version,
    ios: {
      ...config.ios,
      bundleIdentifier: APP_ID,
      buildNumber: version.split(/[-+]/)[0],
    },
    android: {
      ...config.android,
      package: APP_ID,
      versionCode: versionCodeFromVersion(version),
      ...(gsf ? { googleServicesFile: gsf } : {}),
    },
    extra: {
      ...config.extra,
      // Read at runtime by src/platform/push.ts. Absent = push disabled.
      ...(projectId ? { eas: { projectId } } : {}),
    },
    plugins: [
      ...(config.plugins ?? []),
      "expo-dev-client",
      ["expo-notifications", { color: "#2e7d32" }],
    ],
  };
};
