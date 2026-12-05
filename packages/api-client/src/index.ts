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

export type ShoppingList = Schemas["ShoppingList"];
export type Placement = Schemas["Placement"];
export type Item = Schemas["Item"];
export type CreateItemRequest = Schemas["CreateItemRequest"];
export type CreateItemResponse = Schemas["CreateItemResponse"];
export type QuickAddRequest = Schemas["QuickAddRequest"];
export type QuickAddResponse = Schemas["QuickAddResponse"];
export type Suggestion = Schemas["Suggestion"];
export type Favorite = Schemas["Favorite"];
export type Category = Schemas["Category"];
export type ListCategoryOrder = Schemas["ListCategoryOrder"];
export type ActivityEvent = Schemas["ActivityEvent"];
export type ActivityPage = Schemas["ActivityPage"];

export type AdminSettings = Schemas["AdminSettings"];
export type AdminSetting = Schemas["AdminSetting"];
export type AdminStatus = Schemas["AdminStatus"];
export type JobRun = Schemas["JobRun"];
export type Invitation = Schemas["Invitation"];
export type CreatedInvitation = Schemas["CreatedInvitation"];
export type Member = Schemas["Member"];
export type RecoveryLink = Schemas["RecoveryLink"];
