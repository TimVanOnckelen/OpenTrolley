import { QueryCache, QueryClient } from "@tanstack/react-query";

import { ApiError } from "./client.js";

export function createQueryClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    // An expired or revoked session: re-read it so RequireSession redirects to /login.
    queryCache: new QueryCache({
      onError: (error, query) => {
        if (
          error instanceof ApiError &&
          error.status === 401 &&
          query.queryKey[0] !== "session"
        ) {
          void client.invalidateQueries({ queryKey: ["session"] });
        }
      },
    }),
    defaultOptions: {
      queries: {
        // Offline-first: never pause queries just because navigator reports offline.
        networkMode: "always",
        staleTime: 5_000,
        // Do not hammer the server for client errors; retry transient ones once.
        retry: (count, error) =>
          count < 1 &&
          !(
            error instanceof ApiError &&
            error.status < 500 &&
            error.status !== 0
          ),
      },
    },
  });
  return client;
}
