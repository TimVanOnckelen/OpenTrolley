import type {
  Mutation,
  PullResponse,
  PushResponse,
  SnapshotResponse,
} from "@opentrolley/sync";

import {
  api,
  ApiError,
  hasCsrfToken,
  setCsrfToken,
  unwrap,
} from "../api/client.js";
import { TransportError, type Transport } from "./engine.js";

function toTransportError(error: unknown): never {
  if (error instanceof ApiError) {
    if (error.status === 0)
      throw new TransportError("network", error.message, 0);
    if (error.status === 401)
      throw new TransportError("auth", error.message, 401);
    if (error.status === 410)
      throw new TransportError("gone", error.message, 410);
    throw new TransportError("server", error.message, error.status);
  }
  throw error;
}

/** After an offline start the CSRF token is unknown; read it from the session. */
async function ensureCsrf(): Promise<void> {
  if (hasCsrfToken()) return;
  const session = await unwrap(api().GET("/api/v1/auth/session"));
  setCsrfToken(session.csrfToken);
}

/** Transport over the typed REST client (cookie session, same origin). */
export function restTransport(): Transport {
  return {
    async snapshot() {
      try {
        return (await unwrap(
          api().GET("/api/v1/sync/snapshot"),
        )) as unknown as SnapshotResponse;
      } catch (error) {
        return toTransportError(error);
      }
    },
    async pull(cursor, limit) {
      try {
        return (await unwrap(
          api().GET("/api/v1/sync/pull", {
            params: { query: { cursor, limit } },
          }),
        )) as unknown as PullResponse;
      } catch (error) {
        return toTransportError(error);
      }
    },
    async push(mutations: Mutation[]) {
      try {
        await ensureCsrf();
        return (await unwrap(
          api().POST("/api/v1/sync/push", {
            body: { mutations } as never,
          }),
        )) as unknown as PushResponse;
      } catch (error) {
        return toTransportError(error);
      }
    },
  };
}
