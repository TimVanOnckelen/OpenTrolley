import { QueryClient } from "@tanstack/react-query";

import { ApiError } from "./client.js";

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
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
}
