import createClient, { type Client, type ClientOptions } from "openapi-fetch";

import type { paths } from "./generated/schema.js";

export type OpenTrolleyApiClient = Client<paths>;

export function createOpenTrolleyApiClient(
  options: ClientOptions,
): OpenTrolleyApiClient {
  return createClient<paths>(options);
}
