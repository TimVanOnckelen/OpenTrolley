import type { FastifyInstance } from "fastify";

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  // Liveness: the process is up and the event loop is responsive.
  app.get("/healthz", async () => ({ status: "ok" as const }));
  app.get("/api/v1/health", async () => ({
    status: "ok" as const,
    apiVersion: "1" as const,
  }));

  // Readiness: the database is reachable. Never leaks connection details.
  app.get("/readyz", async (request, reply) => {
    try {
      await app.prisma.$queryRaw`SELECT 1`;
      return { status: "ready" as const };
    } catch (error) {
      request.log.error({ err: error }, "readiness check failed");
      return reply.code(503).send({ status: "unavailable" as const });
    }
  });
}
