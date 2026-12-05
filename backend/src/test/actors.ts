import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { expect } from "vitest";

import { GOOD_PASSWORD, cookieFrom, json, setupBody } from "./helpers.js";

export type Actor = {
  id: string;
  email: string;
  role: string;
  cookie: string;
  csrf: string;
};

/** Sends a request authenticated as `actor` (cookie session + CSRF header). */
export function call(
  app: FastifyInstance,
  actor: Pick<Actor, "cookie" | "csrf"> | null,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  url: string,
  payload?: unknown,
): Promise<LightMyRequestResponse> {
  return app.inject({
    method,
    url,
    ...(payload === undefined ? {} : { payload: payload as object }),
    headers: actor
      ? { cookie: `ot_session=${actor.cookie}`, "x-csrf-token": actor.csrf }
      : {},
  });
}

function actorFrom(response: LightMyRequestResponse, role: string): Actor {
  const body = json(response);
  return {
    id: body.user.id,
    email: body.user.email,
    role,
    cookie: cookieFrom(response)!,
    csrf: body.csrfToken,
  };
}

export async function setupOwner(
  app: FastifyInstance,
  overrides: Record<string, unknown> = {},
): Promise<Actor> {
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/setup",
    payload: setupBody(overrides),
  });
  expect(response.statusCode).toBe(201);
  return actorFrom(response, "owner");
}

export async function createInvite(
  app: FastifyInstance,
  actor: Actor,
  body: Record<string, unknown> = { role: "viewer" },
) {
  const response = await call(app, actor, "POST", "/api/v1/invitations", body);
  expect(response.statusCode).toBe(201);
  return json(response) as {
    invitation: { id: string };
    token: string;
    url: string;
    qrPayload: string;
  };
}

/** Invites and redeems a new local member with the given role. */
export async function addMember(
  app: FastifyInstance,
  owner: Actor,
  role: "admin" | "editor" | "viewer",
  name = role,
): Promise<Actor> {
  const { token } = await createInvite(app, owner, { role });
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/invitations/redeem",
    payload: {
      token,
      email: `${name}@example.com`,
      password: GOOD_PASSWORD,
      displayName: `Test ${name}`,
    },
  });
  expect(response.statusCode).toBe(201);
  return actorFrom(response, role);
}

export async function loginAs(
  app: FastifyInstance,
  email: string,
  password = GOOD_PASSWORD,
): Promise<Actor> {
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/auth/login",
    payload: { email, password },
  });
  expect(response.statusCode).toBe(200);
  return actorFrom(response, json(response).user.role);
}
