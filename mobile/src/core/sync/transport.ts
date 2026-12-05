import type { paths } from "@opentrolley/api-client";
import type {
  Mutation,
  PullResponse,
  PushResponse,
  SnapshotResponse,
} from "@opentrolley/sync";
import type { Client } from "openapi-fetch";

import { AuthError } from "../auth";
import { SyncError, type SyncTransport } from "./engine";
import type { ReplicaBinding } from "./replica";

interface Result<D> {
  data?: D | undefined;
  error?: unknown;
  response: Response;
}

function errorFor(response: Response): SyncError {
  const s = response.status;
  if (s === 401) return new SyncError("unauthorized", s);
  if (s === 403) return new SyncError("forbidden", s);
  if (s === 410) return new SyncError("resync_required", s);
  if (s === 429) {
    const secs = Number(response.headers.get("retry-after"));
    return new SyncError(
      "rate_limited",
      s,
      Number.isFinite(secs) && secs > 0 ? secs * 1000 : undefined,
    );
  }
  return new SyncError("server", s);
}

async function unwrap<D>(promise: Promise<Result<D>>): Promise<D> {
  let result: Result<D>;
  try {
    result = await promise;
  } catch (cause) {
    if (cause instanceof SyncError) throw cause;
    // No usable refresh token: the engine decides between renewing and "signed out".
    if (cause instanceof AuthError && cause.code === "signed_out")
      throw new SyncError("unauthorized", 401);
    throw new SyncError("network");
  }
  if (!result.response.ok || result.data === undefined)
    throw errorFor(result.response);
  return result.data;
}

/** Sync transport over the bearer-authenticated REST client of exactly one profile. */
export function createRestSyncTransport(
  binding: ReplicaBinding,
  client: Client<paths>,
): SyncTransport {
  return {
    binding,
    async push(mutations: Mutation[]): Promise<PushResponse> {
      const res = await unwrap(
        client.POST("/api/v1/sync/push", {
          body: { mutations: mutations as never },
        }),
      );
      return res as unknown as PushResponse;
    },
    async pull(cursor: string): Promise<PullResponse> {
      const res = await unwrap(
        client.GET("/api/v1/sync/pull", {
          params: { query: { cursor, limit: 200 } },
        }),
      );
      return res as unknown as PullResponse;
    },
    async snapshot(): Promise<SnapshotResponse> {
      const res = await unwrap(client.GET("/api/v1/sync/snapshot"));
      return res as unknown as SnapshotResponse;
    },
  };
}
