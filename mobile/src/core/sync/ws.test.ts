import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WsClient, wsUrl, type WebSocketLike, type WsAuth } from "./ws";

class FakeSocket implements WebSocketLike {
  onopen: WebSocketLike["onopen"] = null;
  onmessage: WebSocketLike["onmessage"] = null;
  onclose: WebSocketLike["onclose"] = null;
  onerror: WebSocketLike["onerror"] = null;
  sent: string[] = [];
  closed = false;
  constructor(
    readonly url: string,
    readonly protocols: string[],
  ) {}
  send(d: string) {
    this.sent.push(d);
  }
  close() {
    this.closed = true;
  }
  open() {
    this.onopen?.({});
  }
  message(m: object) {
    this.onmessage?.({ data: JSON.stringify(m) });
  }
  drop(code: number) {
    this.onclose?.({ code });
  }
}

function setup(
  auth: () => Promise<WsAuth> = async () => ({ ok: true, token: "tok" }),
) {
  const sockets: FakeSocket[] = [];
  const events = {
    hints: 0,
    connected: [] as boolean[],
    blocked: [] as string[],
  };
  const getToken = vi.fn(auth);
  const client = new WsClient({
    baseUrl: "https://shop.example/base",
    create: (url, protocols) => {
      const s = new FakeSocket(url, protocols);
      sockets.push(s);
      return s;
    },
    getToken,
    onHint: () => events.hints++,
    onConnection: (c) => events.connected.push(c),
    onBlocked: (r) => events.blocked.push(r),
    random: () => 1,
    baseDelayMs: 1000,
    maxDelayMs: 8000,
  });
  return { client, sockets, events, getToken };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("WsClient", () => {
  it("does not reset the backoff for a connection that drops right after hello", async () => {
    const { client, sockets } = setup();
    client.start();
    await vi.advanceTimersByTimeAsync(0);
    sockets[0]!.open();
    sockets[0]!.message({ type: "hello", protocol: 1, heartbeatSeconds: 30 });
    sockets[0]!.drop(4409); // evicted right away
    await vi.advanceTimersByTimeAsync(1000);
    expect(sockets).toHaveLength(2);
    sockets[1]!.open();
    sockets[1]!.message({ type: "hello", protocol: 1, heartbeatSeconds: 30 });
    sockets[1]!.drop(4409);
    await vi.advanceTimersByTimeAsync(1999);
    expect(sockets).toHaveLength(2); // second delay is 2s, not 1s
    await vi.advanceTimersByTimeAsync(1);
    expect(sockets).toHaveLength(3);
    // A connection that stays up for a while starts over at the base delay.
    sockets[2]!.open();
    sockets[2]!.message({ type: "hello", protocol: 1, heartbeatSeconds: 30 });
    await vi.advanceTimersByTimeAsync(10_000);
    sockets[2]!.drop(1006);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sockets).toHaveLength(4);
  });

  it("builds the URL and sends the bearer token only in the subprotocol", async () => {
    expect(wsUrl("http://10.0.0.2:3000")).toBe("ws://10.0.0.2:3000/api/v1/ws");
    const { client, sockets } = setup();
    client.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(sockets[0]!.url).toBe("wss://shop.example/base/api/v1/ws");
    expect(sockets[0]!.url).not.toContain("tok");
    expect(sockets[0]!.protocols).toEqual(["opentrolley.v1", "bearer.tok"]);
  });

  it("pulls on hello and on every changed hint", async () => {
    const { client, sockets, events } = setup();
    client.start();
    await vi.advanceTimersByTimeAsync(0);
    sockets[0]!.open();
    sockets[0]!.message({ type: "hello", protocol: 1, heartbeatSeconds: 30 });
    sockets[0]!.message({ type: "changed", serverSeq: "5" });
    sockets[0]!.message({ type: "pong" });
    expect(events.hints).toBe(2);
    expect(events.connected).toEqual([true]);
  });

  it("reconnects with growing jittered delay and a fresh token each time", async () => {
    const { client, sockets, getToken, events } = setup();
    client.start();
    await vi.advanceTimersByTimeAsync(0);
    sockets[0]!.drop(1006);
    expect(events.connected).toEqual([]); // never connected
    await vi.advanceTimersByTimeAsync(999);
    expect(sockets).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(sockets).toHaveLength(2);
    sockets[1]!.drop(1006);
    await vi.advanceTimersByTimeAsync(1999);
    expect(sockets).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(sockets).toHaveLength(3);
    expect(getToken).toHaveBeenCalledTimes(3);
  });

  it("stops on 4403 (revoked) and on a dead session", async () => {
    const a = setup();
    a.client.start();
    await vi.advanceTimersByTimeAsync(0);
    a.sockets[0]!.open();
    a.sockets[0]!.message({ type: "hello", heartbeatSeconds: 30 });
    a.sockets[0]!.drop(4403);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(a.events.blocked).toEqual(["access_revoked"]);
    expect(a.sockets).toHaveLength(1);

    const b = setup(async () => ({ ok: false, reason: "signed_out" }));
    b.client.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(b.events.blocked).toEqual(["signed_out"]);
    expect(b.sockets).toHaveLength(0);
  });

  it("closes on stop (background) and reopens on start (foreground)", async () => {
    const { client, sockets, events } = setup();
    client.start();
    await vi.advanceTimersByTimeAsync(0);
    sockets[0]!.open();
    sockets[0]!.message({ type: "hello", heartbeatSeconds: 30 });
    client.stop();
    expect(sockets[0]!.closed).toBe(true);
    expect(events.connected).toEqual([true, false]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sockets).toHaveLength(1); // no reconnect while stopped
    client.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(sockets).toHaveLength(2);
  });

  it("drops a silent connection after missing heartbeats", async () => {
    const { client, sockets } = setup();
    client.start();
    await vi.advanceTimersByTimeAsync(0);
    sockets[0]!.open();
    sockets[0]!.message({ type: "hello", heartbeatSeconds: 10 });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sockets[0]!.sent).toContain(JSON.stringify({ type: "ping" }));
    await vi.advanceTimersByTimeAsync(40_000);
    expect(sockets[0]!.closed).toBe(true);
  });
});
