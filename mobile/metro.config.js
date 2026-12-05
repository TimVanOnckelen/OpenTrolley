const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// Workspace packages are TypeScript ESM sources that import siblings as "./x.js".
// Metro does not map ".js" onto ".ts", so retry relative ".js" specifiers as TypeScript.
const defaultResolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const resolve = defaultResolve ?? context.resolveRequest;
  if (moduleName.startsWith(".") && moduleName.endsWith(".js")) {
    try {
      return resolve(context, moduleName, platform);
    } catch {
      const base = moduleName.slice(0, -3);
      for (const ext of [".ts", ".tsx"]) {
        try {
          return resolve(context, base + ext, platform);
        } catch {
          /* try next */
        }
      }
    }
  }
  return resolve(context, moduleName, platform);
};

module.exports = config;
