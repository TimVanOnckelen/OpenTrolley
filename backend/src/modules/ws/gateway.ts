import type { Role } from "@prisma/client";
import websocket from "@fastify/websocket";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { WebSocket } from "ws";

import { errors } from "../../errors.js";
import {
  type AuthContext,
  authenticateToken,
  sessionTokenFromCookies,
} from "../auth/service.js";

export const WS_PROTOCOL = "opentrolley.v1";
const BEARER_PREFIX = "bearer.";
const COALESCE_MS = 50;

/** Application close codes (4000-4999). */
export const WsClose = {
  unauthorized: 4401,
  forbidden: 4403,
  authTimeout: 4408,
  replaced: 4409,
  rateLimited: 4429,
  reauthRequired: 4001,
} as const;

type Conn = {
  socket: WebSocket;
  userId: string;
  sessionId: string;
  householdId: string;
  role: Role;
  alive: boolean;
  pendingSeq: bigint | null;
  timer: NodeJS.Timeout | null;
  openedAt: number;
  windowStart: number;
  windowCount: number;
};

declare module "fastify" {
  interface FastifyInstance {
    wsGateway: WsGateway;
  }
  interface FastifyRequest {
    wsAuth?: AuthContext | undefined;
  }
}

export class WsGateway {
  private readonly conns = new Set<Conn>();
  private heartbeat: NodeJS.Timeout | undefined;
  private revalidate: NodeJS.Timeout | undefined;
  private unsubscribe: Array<() => void> = [];

  constructor(private readonly app: FastifyInstance) {}

  connectionCount(userId?: string): number {
    if (!userId) return this.conns.size;
    return [...this.conns].filter((c) => c.userId === userId).length;
  }

  start(): void {
    const { heartbeatMs, revalidateMs } = this.app.config.ws;
    this.unsubscribe.push(
      this.app.events.on("sync.changed", ({ householdId, serverSeq }) =>
        this.broadcast(householdId, BigInt(serverSeq)),
      ),
      this.app.events.on("access.changed", ({ userId, sessionId }) =>
        this.reauthenticate((c) =>
          sessionId ? c.sessionId === sessionId : c.userId === userId,
        ),
      ),
    );
    this.heartbeat = setInterval(() => this.beat(), heartbeatMs);
    this.revalidate = setInterval(
      () => void this.reauthenticate(() => true),
      revalidateMs,
    );
    this.heartbeat.unref();
    this.revalidate.unref();
  }

  stop(): void {
    for (const off of this.unsubscribe) off();
    this.unsubscribe = [];
    clearInterval(this.heartbeat);
    clearInterval(this.revalidate);
    for (const c of this.conns) {
      if (c.timer) clearTimeout(c.timer);
      c.socket.close(1001, "server_shutdown");
    }
    this.conns.clear();
  }

  private send(socket: WebSocket, message: unknown): void {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
  }

  private drop(conn: Conn, code: number, reason: string): void {
    if (conn.timer) clearTimeout(conn.timer);
    this.conns.delete(conn);
    this.send(conn.socket, { type: "closing", reason });
    conn.socket.close(code, reason);
  }

  /** Registers an authenticated connection, evicting the user's oldest ones over the cap. */
  attach(socket: WebSocket, auth: AuthContext, head: bigint): Conn {
    const membership = auth.membership!;
    const conn: Conn = {
      socket,
      userId: auth.user.id,
      sessionId: auth.session.id,
      householdId: membership.householdId,
      role: membership.role,
      alive: true,
      pendingSeq: null,
      timer: null,
      openedAt: Date.now(),
      windowStart: Date.now(),
      windowCount: 0,
    };
    const mine = [...this.conns]
      .filter((c) => c.userId === conn.userId)
      .sort((a, b) => a.openedAt - b.openedAt);
    const max = this.app.config.ws.maxConnectionsPerUser;
    while (mine.length >= max) {
      this.drop(mine.shift()!, WsClose.replaced, "too_many_connections");
    }
    this.conns.add(conn);
    this.app.metrics.wsOpened.inc();
    socket.on("pong", () => {
      conn.alive = true;
    });
    socket.on("close", () => {
      if (conn.timer) clearTimeout(conn.timer);
      this.conns.delete(conn);
    });
    socket.on("error", () => socket.terminate());
    this.send(socket, {
      type: "hello",
      protocol: 1,
      householdId: conn.householdId,
      serverSeq: head.toString(),
      heartbeatSeconds: this.app.config.ws.heartbeatMs / 1000,
    });
    return conn;
  }

  /** Per-connection inbound rate limit; returns false when exceeded. */
  allow(conn: Conn): boolean {
    const now = Date.now();
    if (now - conn.windowStart > 10_000) {
      conn.windowStart = now;
      conn.windowCount = 0;
    }
    return ++conn.windowCount <= this.app.config.ws.messageLimit;
  }

  handleMessage(conn: Conn, data: string): void {
    if (!this.allow(conn)) {
      this.drop(conn, WsClose.rateLimited, "rate_limited");
      return;
    }
    let message: { type?: unknown };
    try {
      message = JSON.parse(data) as { type?: unknown };
    } catch {
      return; // ignore garbage; it is rate limited above
    }
    if (message.type === "ping") {
      conn.alive = true;
      this.send(conn.socket, { type: "pong" });
    }
  }

  private broadcast(householdId: string, seq: bigint): void {
    for (const conn of this.conns) {
      if (conn.householdId !== householdId) continue;
      if (conn.pendingSeq === null || seq > conn.pendingSeq)
        conn.pendingSeq = seq;
      conn.timer ??= setTimeout(() => {
        conn.timer = null;
        const serverSeq = conn.pendingSeq;
        conn.pendingSeq = null;
        // A hint only: carries no entity data (clients pull over REST).
        if (serverSeq !== null)
          this.send(conn.socket, {
            type: "changed",
            householdId: conn.householdId,
            serverSeq: serverSeq.toString(),
          });
      }, COALESCE_MS);
    }
  }

  private beat(): void {
    for (const conn of this.conns) {
      if (!conn.alive) {
        conn.socket.terminate();
        this.conns.delete(conn);
        continue;
      }
      conn.alive = false;
      conn.socket.ping();
    }
  }

  /** Re-checks session, account and role of matching connections. */
  async reauthenticate(match: (c: Conn) => boolean): Promise<void> {
    for (const conn of [...this.conns].filter(match)) {
      try {
        const session = await this.app.prisma.session.findUnique({
          where: { id: conn.sessionId },
          include: { user: { include: { memberships: true } } },
        });
        const membership = session?.user.memberships[0];
        if (
          !session ||
          session.revokedAt ||
          session.expiresAt.getTime() <= Date.now() ||
          session.user.disabledAt
        ) {
          this.drop(conn, WsClose.unauthorized, "session_invalid");
        } else if (!membership || membership.householdId !== conn.householdId) {
          this.drop(conn, WsClose.forbidden, "membership_removed");
        } else if (membership.role !== conn.role) {
          // Role changed: close so the client reconnects and re-authenticates.
          this.drop(conn, WsClose.reauthRequired, "role_changed");
        }
      } catch (error) {
        this.app.log.warn({ err: error }, "websocket re-authentication failed");
      }
    }
  }
}

// --- handshake ----------------------------------------------------------------

function originAllowed(request: FastifyRequest, origin: string): boolean {
  const allowed = request.server.config.ws.allowedOrigins;
  if (allowed.length > 0) return allowed.includes(origin.replace(/\/+$/, ""));
  // No PUBLIC_URL configured: same-origin only.
  try {
    return new URL(origin).host === request.headers.host;
  } catch {
    return false;
  }
}

function subprotocols(request: FastifyRequest): string[] {
  const header = request.headers["sec-websocket-protocol"];
  const value = Array.isArray(header) ? header.join(",") : (header ?? "");
  return value
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
}

/**
 * Handshake authentication. Cookie sessions require an allowed Origin
 * (CSWSH protection); bearer tokens travel in `Sec-WebSocket-Protocol`
 * (`bearer.<token>`), never in the URL. No credentials at all means the
 * client must authenticate with a first `{type:"auth"}` message.
 */
async function authenticateHandshake(request: FastifyRequest): Promise<void> {
  const app = request.server;
  const origin = request.headers.origin;
  if (origin !== undefined && !originAllowed(request, origin)) {
    throw errors.forbidden("Origin is not allowed.", "origin_not_allowed");
  }
  const bearer = subprotocols(request)
    .find((p) => p.startsWith(BEARER_PREFIX))
    ?.slice(BEARER_PREFIX.length);
  if (bearer) {
    request.wsAuth = await authenticateToken(app, bearer, "bearer");
  } else {
    const cookie = sessionTokenFromCookies(
      request.cookies as Record<string, string | undefined>,
      app.config,
    );
    if (cookie) {
      if (origin === undefined)
        throw errors.forbidden(
          "Cookie authentication requires an Origin header.",
          "origin_required",
        );
      request.wsAuth = await authenticateToken(app, cookie, "cookie");
    }
  }
  if (request.wsAuth && !request.wsAuth.membership)
    throw errors.forbidden("No household membership.", "no_membership");
}

export async function registerWebSocket(app: FastifyInstance): Promise<void> {
  const gateway = new WsGateway(app);
  app.decorate("wsGateway", gateway);
  await app.register(websocket, {
    options: {
      maxPayload: 4096,
      handleProtocols: (protocols: Set<string>) =>
        protocols.has(WS_PROTOCOL) ? WS_PROTOCOL : false,
    },
  });
  gateway.start();
  app.addHook("onClose", async () => gateway.stop());

  app.get(
    "/api/v1/ws",
    { websocket: true, preValidation: authenticateHandshake },
    (socket, request) => {
      // Messages that arrive while the connection is being registered are
      // buffered, never dropped.
      let conn: ReturnType<WsGateway["attach"]> | undefined;
      const buffered: string[] = [];
      const listen = (): void => {
        socket.on("message", (raw: Buffer) => {
          const text = raw.toString("utf8");
          if (conn) gateway.handleMessage(conn, text);
          else buffered.push(text);
        });
      };
      const open = async (auth: AuthContext): Promise<void> => {
        const head = await app.prisma.householdSeq.findUnique({
          where: { householdId: auth.membership!.householdId },
        });
        // The peer may have left while we looked up the head: never register
        // a socket whose close event has already fired.
        if (socket.readyState !== socket.OPEN) return;
        conn = gateway.attach(socket, auth, head?.lastSeq ?? 0n);
        for (const text of buffered.splice(0))
          gateway.handleMessage(conn, text);
      };
      if (request.wsAuth) {
        listen();
        void open(request.wsAuth).catch(() => socket.close(1011));
        return;
      }
      // First-message authentication.
      const timer = setTimeout(
        () => socket.close(WsClose.authTimeout, "auth_timeout"),
        app.config.ws.authTimeoutMs,
      );
      timer.unref();
      socket.once("close", () => clearTimeout(timer));
      socket.once("message", (raw: Buffer) => {
        clearTimeout(timer);
        let token: unknown;
        try {
          const message = JSON.parse(raw.toString("utf8")) as {
            type?: unknown;
            token?: unknown;
          };
          token = message.type === "auth" ? message.token : undefined;
        } catch {
          token = undefined;
        }
        if (typeof token !== "string") {
          socket.close(WsClose.unauthorized, "auth_required");
          return;
        }
        listen();
        authenticateToken(app, token, "bearer")
          .then((auth) => {
            if (!auth.membership) {
              socket.close(WsClose.forbidden, "no_membership");
              return undefined;
            }
            return open(auth);
          })
          .catch(() => socket.close(WsClose.unauthorized, "unauthorized"));
      });
    },
  );
}
