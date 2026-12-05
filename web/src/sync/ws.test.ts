import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RealtimeClient, wsUrl } from "./ws.js";

class FakeSocket {
  static instances: FakeSocket[] = [];
  readyState = 1;
  sent: string[] = [];
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(
    readonly url: string,
    readonly protocol: string,
  ) {
    FakeSocket.instances.push(this);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
    this.onclose?.({ code: 1000 });
  }
  receive(message: unknown) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

function make(
  overrides: Partial<ConstructorParameters<typeof RealtimeClient>[0]> = {},
) {
  const calls = { hints: 0, connected: [] as boolean[], auth: 0 };
  const client = new RealtimeClient({
    url: "ws://localhost/api/v1/ws",
    onHint: () => calls.hints++,
    onConnected: (c) => calls.connected.push(c),
    onAuthLost: () => calls.auth++,
    random: () => 0.5,
    WebSocketImpl: FakeSocket as unknown as typeof WebSocket,
    ...overrides,
  });
  return { client, calls };
}

beforeEach(() => {
  FakeSocket.instances = [];
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe("realtime hints", () => {
  it("derives the ws url from the page origin and uses the subprotocol", () => {
    expect(wsUrl("https://shop.example.test")).toBe(
      "wss://shop.example.test/api/v1/ws",
    );
    const { client } = make();
    client.start();
    expect(FakeSocket.instances[0]?.protocol).toBe("opentrolley.v1");
    client.stop();
  });

  it("pulls on hello and on every changed hint", () => {
    const { client, calls } = make();
    client.start();
    const socket = FakeSocket.instances[0]!;
    socket.receive({ type: "hello", heartbeatSeconds: 30 });
    socket.receive({ type: "changed", serverSeq: "5" });
    socket.receive({ type: "pong" });
    expect(calls.hints).toBe(2);
    expect(calls.connected).toEqual([true]);
    client.stop();
  });

  it("reconnects with growing, jittered delays and resets after hello", () => {
    const { client } = make();
    client.start();
    FakeSocket.instances[0]!.close();
    expect(FakeSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(749);
    expect(FakeSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeSocket.instances).toHaveLength(2); // 1s ceiling, 0.5 jitter => 750ms
    FakeSocket.instances[1]!.close();
    vi.advanceTimersByTime(1499);
    expect(FakeSocket.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeSocket.instances).toHaveLength(3);
    FakeSocket.instances[2]!.receive({ type: "hello" });
    vi.advanceTimersByTime(10_000); // stayed up: backoff resets
    FakeSocket.instances[2]!.close();
    vi.advanceTimersByTime(750);
    expect(FakeSocket.instances).toHaveLength(4);
    client.stop();
  });

  it("keeps backing off when the server accepts and immediately closes (no storm)", () => {
    const { client } = make();
    client.start();
    for (let i = 0; i < 6; i++) {
      const socket = FakeSocket.instances.at(-1)!;
      socket.receive({ type: "hello" });
      socket.close();
      vi.advanceTimersByTime(1000 * 2 ** i); // just enough for the ceiling
    }
    // Without the stability rule this would be ~6 more sockets in under 5s.
    expect(FakeSocket.instances.length).toBeLessThanOrEqual(7);
    const before = FakeSocket.instances.length;
    vi.advanceTimersByTime(1000);
    expect(FakeSocket.instances.length).toBeLessThanOrEqual(before + 1);
    client.stop();
  });

  it("caps the reconnect delay", () => {
    for (let attempt = 0; attempt < 20; attempt++)
      expect(RealtimeClient.delay(attempt, () => 1)).toBeLessThanOrEqual(
        30_000,
      );
    expect(RealtimeClient.delay(0, () => 0)).toBeGreaterThanOrEqual(500);
  });

  it("sends heartbeats and drops a connection that stops answering", () => {
    const { client } = make();
    client.start();
    const socket = FakeSocket.instances[0]!;
    socket.receive({ type: "hello", heartbeatSeconds: 10 });
    vi.advanceTimersByTime(10_000);
    expect(socket.sent).toEqual([JSON.stringify({ type: "ping" })]);
    vi.advanceTimersByTime(10_000); // no pong within the timeout
    expect(socket.readyState).toBe(3);
    client.stop();
  });

  it("stops reconnecting when the server revokes the session", () => {
    const { client, calls } = make();
    client.start();
    FakeSocket.instances[0]!.onclose?.({ code: 4401 });
    vi.advanceTimersByTime(120_000);
    expect(calls.auth).toBe(1);
    expect(FakeSocket.instances).toHaveLength(1);
  });
});
