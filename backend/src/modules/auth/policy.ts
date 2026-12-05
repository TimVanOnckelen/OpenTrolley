import type { Role } from "@prisma/client";

import { roleRank } from "./roles.js";

/**
 * Central authorization policy (SPEC 5.3). Every household route declares one
 * of these actions via `requireAction(...)`; nothing else decides who may do
 * what. Mapping: action -> minimum household role.
 */
export const actionPolicy = {
  // Everyone in the household
  "household.read": "viewer",
  "activity.read": "viewer",
  "list.read": "viewer",
  // Pulling is read-only; pushing is open to every member because each
  // mutation is authorized individually (viewers get per-mutation rejections).
  "sync.read": "viewer",
  "sync.push": "viewer",
  "category.read": "viewer",
  "favorite.write": "viewer",
  "profile.manage": "viewer",
  "session.manage-own": "viewer",
  // Editors and up
  "list.write": "editor",
  "item.write": "editor",
  // Admins and up
  "category.manage": "admin",
  "recents.clear": "admin",
  "invitation.manage": "admin",
  "member.manage": "admin",
  "recovery.manage": "admin",
  "oidc.configure": "admin",
  "push.configure": "admin",
  "retention.configure": "admin",
  "household.manage": "admin",
  "admin.status": "admin",
  "jobs.run": "admin",
  // Owner only
  "backup.export": "owner",
  "backup.restore": "owner",
  "ownership.transfer": "owner",
} as const satisfies Record<string, Role>;

export type Action = keyof typeof actionPolicy;

export function minimumRoleFor(action: Action): Role {
  return actionPolicy[action];
}

export function can(role: Role | null | undefined, action: Action): boolean {
  return !!role && roleRank[role] >= roleRank[actionPolicy[action]];
}

/** Roles an invitation/role change may grant, by the granting actor's role. */
export function grantableRoles(actor: Role): Role[] {
  if (actor === "owner") return ["admin", "editor", "viewer"];
  if (actor === "admin") return ["editor", "viewer"];
  return [];
}

export function canGrantRole(actor: Role, role: Role): boolean {
  return grantableRoles(actor).includes(role);
}

/**
 * Whether `actor` may administer (change role, disable, remove, recover) a
 * member holding `target`. Owners are never managed through these paths: they
 * must first transfer ownership. Admins manage only editors and viewers.
 */
export function canManageMember(actor: Role, target: Role): boolean {
  if (target === "owner") return false;
  if (actor === "owner") return true;
  if (actor === "admin") return target === "editor" || target === "viewer";
  return false;
}
