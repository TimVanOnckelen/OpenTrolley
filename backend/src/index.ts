export const packageName = "@opentrolley/backend";

export { buildApp, type BuildAppOptions } from "./app.js";
export { loadConfig, type Config } from "./config.js";
export { AppError, errors } from "./errors.js";
export { requireAuth, requireRole } from "./modules/auth/guards.js";
export { hasRole, roleRank } from "./modules/auth/roles.js";
export type { AuthContext } from "./modules/auth/service.js";
