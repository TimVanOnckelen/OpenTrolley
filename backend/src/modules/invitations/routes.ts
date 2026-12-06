import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { parseInput } from "../../http.js";
import { requireAction } from "../auth/guards.js";
import { authResponse, clientMeta, rateLimitFor } from "../auth/routes.js";
import {
  createInvitation,
  invitationDto,
  invitationLinks,
  listInvitations,
  previewInvitation,
  publicBaseUrl,
  redeemInvitationLocal,
  revokeInvitation,
} from "./service.js";
import { perUserLimit } from "../auth/limits.js";

const createBody = z.object({
  role: z.enum(["admin", "editor", "viewer"]),
  maxUses: z.number().int().min(1).max(1000).default(1),
  expiresInHours: z
    .number()
    .int()
    .min(1)
    .max(24 * 90)
    .default(24 * 7),
  label: z.string().trim().max(100).optional(),
});
const tokenBody = z.object({ token: z.string().min(8).max(256) });
const redeemBody = tokenBody.extend({
  email: z.string().trim().min(3).max(254).email(),
  password: z.string().min(1).max(1024),
  displayName: z.string().trim().min(1).max(100),
  client: z.enum(["web", "mobile"]).default("web"),
  deviceName: z.string().trim().max(100).optional(),
});
const idParams = z.object({ id: z.string().uuid() });

export async function invitationRoutes(app: FastifyInstance): Promise<void> {
  const guard = requireAction("invitation.manage");

  app.post(
    "/api/v1/invitations",
    { preHandler: [guard, perUserLimit(app, "invite-create", 60)] },
    async (request, reply) => {
      const body = parseInput(createBody, request.body);
      const auth = request.auth!;
      const { invitation, token } = await createInvitation(
        app,
        {
          userId: auth.user.id,
          householdId: auth.membership!.householdId,
          role: auth.membership!.role,
        },
        body,
      );
      reply.code(201);
      return {
        invitation: invitationDto(invitation),
        token,
        ...invitationLinks(publicBaseUrl(request), token),
      };
    },
  );

  app.get("/api/v1/invitations", { preHandler: guard }, async (request) => {
    const invitations = await listInvitations(
      app.prisma,
      request.auth!.membership!.householdId,
    );
    return { invitations: invitations.map(invitationDto) };
  });

  app.delete(
    "/api/v1/invitations/:id",
    { preHandler: guard },
    async (request, reply) => {
      const { id } = parseInput(idParams, request.params);
      await revokeInvitation(
        app.prisma,
        request.auth!.membership!.householdId,
        id,
      );
      return reply.code(204).send();
    },
  );

  // Public (token-authenticated) endpoints. The token travels in the body so it
  // never appears in request URLs or access logs.
  app.post(
    "/api/v1/invitations/preview",
    { config: rateLimitFor(app, "invite-preview") },
    async (request) => {
      const { token } = parseInput(tokenBody, request.body);
      const preview = await previewInvitation(app.prisma, token);
      return {
        ...preview,
        localLoginEnabled: app.config.localLoginEnabled,
        oidcEnabled: app.config.oidc !== undefined,
        oidcButtonLabel: app.config.oidc?.buttonLabel ?? null,
      };
    },
  );

  app.post(
    "/api/v1/invitations/redeem",
    { config: rateLimitFor(app, "invite-redeem") },
    async (request, reply) => {
      const body = parseInput(redeemBody, request.body);
      const result = await redeemInvitationLocal(
        app,
        body,
        clientMeta(request, body.deviceName),
      );
      reply.code(201);
      return authResponse(
        app,
        reply,
        result.user,
        result.membership,
        result.issued,
      );
    },
  );
}
