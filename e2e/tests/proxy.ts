import http from "node:http";
import net from "node:net";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";

/**
 * Reverse proxy in front of the backend that can drop the network on demand
 * (HTTP and WebSocket). Browser-level offline emulation does not affect
 * requests that go through the service worker, so tests cut the connection
 * for real instead.
 */
export class TogglableProxy {
  offline = false;
  webSocketBlocked = false;
  private readonly server: http.Server;
  private readonly sockets = new Set<Duplex>();
  private readonly upgraded = new Set<Duplex>();

  constructor(private readonly targetPort: number) {
    this.server = http.createServer((req, res) => {
      if (this.offline) {
        req.socket.destroy();
        return;
      }
      const upstream = http.request(
        {
          host: "127.0.0.1",
          port: this.targetPort,
          path: req.url,
          method: req.method,
          headers: req.headers,
        },
        (response) => {
          res.writeHead(response.statusCode ?? 502, response.headers);
          response.pipe(res);
        },
      );
      upstream.on("error", () => res.destroy());
      req.pipe(upstream);
    });
    this.server.on("connection", (socket) => {
      this.sockets.add(socket);
      socket.on("close", () => this.sockets.delete(socket));
    });
    this.server.on("upgrade", (req, socket, head) => {
      this.sockets.add(socket);
      this.upgraded.add(socket);
      socket.on("close", () => {
        this.sockets.delete(socket);
        this.upgraded.delete(socket);
      });
      if (this.offline || this.webSocketBlocked) {
        socket.destroy();
        return;
      }
      const upstream = net.connect(this.targetPort, "127.0.0.1", () => {
        const headers = req.rawHeaders
          .map((value, i) => (i % 2 === 0 ? `${value}: ` : `${value}\r\n`))
          .join("");
        upstream.write(`${req.method} ${req.url} HTTP/1.1\r\n${headers}\r\n`);
        upstream.write(head);
        socket.pipe(upstream);
        upstream.pipe(socket);
      });
      this.sockets.add(upstream);
      upstream.on("close", () => this.sockets.delete(upstream));
      upstream.on("error", () => socket.destroy());
      socket.on("error", () => upstream.destroy());
      socket.on("close", () => upstream.destroy());
    });
  }

  async start(): Promise<string> {
    await new Promise<void>((resolve) =>
      this.server.listen(0, "127.0.0.1", resolve),
    );
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  /** Going offline also tears down every open connection (e.g. the WebSocket). */
  setOffline(offline: boolean): void {
    this.offline = offline;
    if (offline) for (const socket of [...this.sockets]) socket.destroy();
  }

  /** Refuses and tears down WebSockets only; plain HTTP keeps flowing. */
  setWebSocketBlocked(blocked: boolean): void {
    this.webSocketBlocked = blocked;
    if (blocked) for (const socket of [...this.upgraded]) socket.destroy();
  }

  async stop(): Promise<void> {
    for (const socket of [...this.sockets]) socket.destroy();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }
}
