import type { components } from "./generated/schema.js";

export { createOpenTrolleyApiClient } from "./client.js";
export type { OpenTrolleyApiClient } from "./client.js";
export { createCsrfMiddleware } from "./csrf.js";
export type { components, paths } from "./generated/schema.js";

type Schemas = components["schemas"];

export type HealthResponse = Schemas["HealthResponse"];
export type ApiHealthResponse = Schemas["ApiHealthResponse"];
export type ErrorResponse = Schemas["ErrorResponse"];
export type Role = Schemas["Role"];
export type User = Schemas["User"];
export type SetupRequest = Schemas["SetupRequest"];
export type LoginRequest = Schemas["LoginRequest"];
export type AuthResponse = Schemas["AuthResponse"];
export type TokenPair = Schemas["TokenPair"];
export type SessionList = Schemas["SessionList"];
export type SessionInfo = Schemas["SessionInfo"];
