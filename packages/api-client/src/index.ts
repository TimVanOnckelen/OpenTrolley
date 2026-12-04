import type { components } from "./generated/schema.js";

export { createOpenTrolleyApiClient } from "./client.js";
export type { OpenTrolleyApiClient } from "./client.js";
export type { components, paths } from "./generated/schema.js";

export type HealthResponse = components["schemas"]["HealthResponse"];
