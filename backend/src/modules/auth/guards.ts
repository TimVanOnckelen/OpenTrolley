import type { Role } from "@prisma/client";
import type { FastifyRequest } from "fastify";

import { errors } from "../../errors.js";
import { can, type Action } from "./policy.js";
import { hasRole } from "./roles.js";
import { authenticate, type AuthContext } from "./service.js";

declare module "fastify" {
  interface FastifyRequest {
    /** Set by `requireAuth` / `requireRole`. */
    auth?: AuthContext;
  }
}

/**
 * preHandler: requires a valid, unrevoked, unexpired session (cookie or bearer),
 * an enabled account, and a valid CSRF header for mutating cookie requests.
 */
export async function requireAuth(request: FastifyRequest): Promise<void> {
  request.auth = await authenticate(request);
}

/**
 * Builds a preHandler requiring authentication and at least `minimum` role in the
 * caller's household. Role order: viewer < editor < admin < owner.
 */
export function requireRole(minimum: Role) {
  return async function requireRoleHandler(
    request: FastifyRequest,
  ): Promise<void> {
    await requireAuth(request);
    const auth = request.auth!;
    if (!auth.membership || !hasRole(auth.membership.role, minimum)) {
      throw errors.forbidden(
        "Your role does not allow this action.",
        "insufficient_role",
      );
    }
  };
}

/** preHandler enforcing the central policy (see policy.ts) for `action`. */
export function requireAction(action: Action) {
  return async function requireActionHandler(
    request: FastifyRequest,
  ): Promise<void> {
    await requireAuth(request);
    if (!can(request.auth!.membership?.role, action)) {
      throw errors.forbidden(
        "Your role does not allow this action.",
        "insufficient_role",
      );
    }
  };
}
