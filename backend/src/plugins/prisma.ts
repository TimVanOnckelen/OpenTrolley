import { PrismaClient } from "@prisma/client";
import fp from "fastify-plugin";

declare module "fastify" {
  interface FastifyInstance {
    prisma: PrismaClient;
  }
}

export const prismaPlugin = fp<{ databaseUrl: string }>(
  async (app, options) => {
    const prisma = new PrismaClient({
      datasources: { db: { url: options.databaseUrl } },
    });
    await prisma.$connect();
    app.decorate("prisma", prisma);
    app.addHook("onClose", async () => {
      await prisma.$disconnect();
    });
  },
  { name: "prisma" },
);
