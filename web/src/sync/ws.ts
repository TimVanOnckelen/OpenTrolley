/**
 * WebSocket hint client (website/developers/sync-protocol.md): authenticates with the
 * same-origin session cookie, reconnects with exponential backoff and jitter,
 * keeps the connection alive with application pings and only ever signals
 * "something changed"; the sync engine pulls over REST.
 */
export interface RealtimeOptions {
  url: string;
  onHint: () => void;
  onConnected: (connected: boolean) => void;
  /** Server closed with 4401/4403: the session or membership is gone. */
  onAuthLost?: () => void;
  random?: () => number;
  WebSocketImpl?: typeof WebSocket;
}

const PROTOCOL = "opentrolley.v1";
const MAX_DELAY_MS = 30_000;
const PONG_TIMEOUT_MS = 10_000;
/** A connection must survive this long before the backoff resets. */
const STABLE_MS = 10_000;

export function wsUrl(origin = window.location.origin): string {
  const u = new URL("/api/v1/ws", origin);
  u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
  return u.toString();
}

export class RealtimeClient {
  private socket: WebSocket | undefined;
  private attempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private pingTimer: ReturnType<typeof setInterval> | undefined;
  private pongTimer: ReturnType<typeof setTimeout> | undefined;
  private stopped = true;
  private awaitingPong = false;
  private stableTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly options: RealtimeOptions) {}

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.reconnectTimer);
    this.clearHeartbeat();
    const socket = this.socket;
    this.socket = undefined;
    if (socket) {
      socket.onclose = null;
      socket.close();
    }
    this.options.onConnected(false);
  }

  /** Delay before reconnect attempt `attempt` (0-based): jittered, capped. */
  static delay(attempt: number, random = Math.random): number {
    const ceiling = Math.min(MAX_DELAY_MS, 1000 * 2 ** attempt);
    return Math.round(ceiling / 2 + (random() * ceiling) / 2);
  }

  private clearHeartbeat(): void {
    clearTimeout(this.stableTimer);
    clearInterval(this.pingTimer);
    clearTimeout(this.pongTimer);
    this.awaitingPong = false;
  }

  private connect(): void {
    if (this.stopped) return;
    const Impl = this.options.WebSocketImpl ?? globalThis.WebSocket;
    if (!Impl) return;
    let socket: WebSocket;
    try {
      socket = new Impl(this.options.url, PROTOCOL);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;
    socket.onmessage = (event) => {
      let message: { type?: string; heartbeatSeconds?: number } | undefined;
      try {
        message = JSON.parse(String(event.data)) as typeof message;
      } catch {
        return;
      }
      clearTimeout(this.pongTimer);
      this.awaitingPong = false;
      switch (message?.type) {
        case "hello":
          // Reset the backoff only once the connection proved stable, so a
          // server that accepts and immediately closes cannot cause a storm.
          this.options.onConnected(true);
          this.startHeartbeat(message.heartbeatSeconds);
          this.stableTimer = setTimeout(() => (this.attempt = 0), STABLE_MS);
          this.options.onHint(); // always pull after (re)connecting
          break;
        case "changed":
          this.options.onHint();
          break;
        default:
          break;
      }
    };
    socket.onclose = (event) => {
      this.clearHeartbeat();
      this.socket = undefined;
      this.options.onConnected(false);
      if (event.code === 4401 || event.code === 4403) {
        this.options.onAuthLost?.();
        return;
      }
      this.scheduleReconnect();
    };
    socket.onerror = () => {
      // onclose follows; nothing else to do.
    };
  }

  private startHeartbeat(serverSeconds: number | undefined): void {
    this.clearHeartbeat();
    const every = Math.max(5, Math.min(serverSeconds ?? 25, 25)) * 1000;
    this.pingTimer = setInterval(() => {
      const socket = this.socket;
      if (!socket || socket.readyState !== 1) return;
      if (this.awaitingPong) return;
      socket.send(JSON.stringify({ type: "ping" }));
      this.awaitingPong = true;
      // No answer: the connection is half-open; drop it and reconnect.
      this.pongTimer = setTimeout(() => socket.close(), PONG_TIMEOUT_MS);
    }, every);
  }

  private scheduleReconnect(): void {
    if (this.stopped) return;
    clearTimeout(this.reconnectTimer);
    const delay = RealtimeClient.delay(this.attempt++, this.options.random);
    this.reconnectTimer = setTimeout(() => this.connect(), delay);
  }
}
