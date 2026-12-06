/**
 * WebSocket hint channel (website/developers/sync-protocol.md, OT-016). Messages are only hints to pull:
 * missing or duplicated ones are harmless. The client reconnects with exponential backoff
 * and jitter, and renews the access token before every (re)connect.
 */
export interface WebSocketLike {
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code: number; reason?: string }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export type WebSocketFactory = (
  url: string,
  protocols: string[],
) => WebSocketLike;

export type WsAuth =
  | { ok: true; token: string }
  | { ok: false; reason: "signed_out" | "unavailable" };

export interface WsClientOptions {
  /** `http(s)://host[:port][/base]` of the profile; converted to `ws(s)`. */
  baseUrl: string;
  create: WebSocketFactory;
  /** A fresh access token (renewed if close to expiry). */
  getToken(): Promise<WsAuth>;
  onHint(): void;
  onConnection(connected: boolean): void;
  /** The server closed with 4403 (membership removed) or the token is dead. */
  onBlocked(reason: "signed_out" | "access_revoked"): void;
  random?: () => number;
  baseDelayMs?: number;
  maxDelayMs?: number;
}

export const WS_CLOSE = {
  sessionInvalid: 4401,
  membershipRemoved: 4403,
  roleChanged: 4001,
  evicted: 4409,
} as const;

export function wsUrl(baseUrl: string): string {
  const u = new URL(baseUrl);
  u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
  u.pathname = `${u.pathname.replace(/\/+$/, "")}/api/v1/ws`;
  u.search = "";
  u.hash = "";
  return u.toString();
}

export class WsClient {
  private socket: WebSocketLike | null = null;
  private wanted = false;
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private watchdog: ReturnType<typeof setTimeout> | undefined;
  private pinger: ReturnType<typeof setInterval> | undefined;
  private stable: ReturnType<typeof setTimeout> | undefined;
  private connected = false;
  /** Bumped on every close so late events of an old socket are ignored. */
  private epoch = 0;

  constructor(private readonly o: WsClientOptions) {}

  get isConnected(): boolean {
    return this.connected;
  }

  /** Opens the socket (idempotent). */
  start(): void {
    if (this.wanted) return;
    this.wanted = true;
    this.attempt = 0;
    void this.connect();
  }

  /** Closes the socket and stops reconnecting (app in background, profile switched). */
  stop(): void {
    this.wanted = false;
    this.teardown(1000, "client closing");
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  /** Reconnect right away, e.g. after the network came back. */
  reconnectNow(): void {
    if (!this.wanted) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.attempt = 0;
    if (!this.socket) void this.connect();
  }

  private teardown(code: number, reason: string): void {
    this.epoch++;
    clearTimeout(this.watchdog);
    clearInterval(this.pinger);
    clearTimeout(this.stable);
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
      try {
        socket.close(code, reason);
      } catch {
        /* already closed */
      }
    }
    this.setConnected(false);
  }

  private setConnected(value: boolean): void {
    if (this.connected === value) return;
    this.connected = value;
    this.o.onConnection(value);
  }

  private async connect(): Promise<void> {
    if (!this.wanted || this.socket) return;
    const epoch = ++this.epoch;
    let auth: WsAuth;
    try {
      auth = await this.o.getToken(); // renews an expiring token before connecting
    } catch {
      auth = { ok: false, reason: "unavailable" };
    }
    if (!this.wanted || epoch !== this.epoch) return;
    if (!auth.ok) {
      if (auth.reason === "signed_out") {
        this.wanted = false;
        this.o.onBlocked("signed_out");
      } else {
        this.scheduleReconnect();
      }
      return;
    }
    let socket: WebSocketLike;
    try {
      socket = this.o.create(wsUrl(this.o.baseUrl), [
        "opentrolley.v1",
        `bearer.${auth.token}`,
      ]);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;
    let heartbeatMs = 30_000;
    const arm = () => {
      clearTimeout(this.watchdog);
      // No message for 2.5 heartbeats: the connection is dead without the OS noticing.
      this.watchdog = setTimeout(
        () => this.lost(epoch, 4000),
        heartbeatMs * 2.5,
      );
    };
    socket.onopen = () => arm();
    socket.onmessage = (ev) => {
      arm();
      let msg: { type?: unknown; heartbeatSeconds?: unknown } | null;
      try {
        msg = JSON.parse(String(ev.data)) as typeof msg;
      } catch {
        return;
      }
      if (msg?.type === "hello") {
        // Only a connection that stays up resets the backoff: a server that accepts and then
        // immediately drops us must not be hammered at the base delay.
        clearTimeout(this.stable);
        this.stable = setTimeout(() => (this.attempt = 0), 10_000);
        if (
          typeof msg.heartbeatSeconds === "number" &&
          msg.heartbeatSeconds > 0
        )
          heartbeatMs = msg.heartbeatSeconds * 1000;
        arm();
        clearInterval(this.pinger);
        this.pinger = setInterval(() => {
          try {
            socket.send(JSON.stringify({ type: "ping" }));
          } catch {
            this.lost(epoch, 4000);
          }
        }, heartbeatMs);
        this.setConnected(true);
        this.o.onHint(); // hello: pull what was missed while disconnected
      } else if (msg?.type === "changed") {
        this.o.onHint();
      } else if (msg?.type === "closing") {
        /* the close frame follows */
      }
    };
    socket.onerror = () => undefined; // onclose always follows
    socket.onclose = (ev) => this.lost(epoch, ev.code);
  }

  private lost(epoch: number, code: number): void {
    if (epoch !== this.epoch) return;
    this.teardown(1000, "reconnecting");
    if (!this.wanted) return;
    if (code === WS_CLOSE.membershipRemoved) {
      this.wanted = false;
      this.o.onBlocked("access_revoked");
      return;
    }
    // 4401 (session invalid) and 4001 (role changed): the next connect renews the token first.
    this.scheduleReconnect(code === WS_CLOSE.roleChanged ? 0 : undefined);
  }

  private scheduleReconnect(forceDelay?: number): void {
    if (!this.wanted || this.timer) return;
    const base = this.o.baseDelayMs ?? 1_000;
    const max = this.o.maxDelayMs ?? 60_000;
    const exp = Math.min(max, base * 2 ** Math.min(this.attempt, 16));
    const rnd = this.o.random ?? Math.random;
    const delay = forceDelay ?? exp / 2 + (rnd() * exp) / 2;
    this.attempt++;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.connect();
    }, delay);
  }
}
