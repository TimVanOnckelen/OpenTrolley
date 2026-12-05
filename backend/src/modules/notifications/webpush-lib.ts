import { createRequire } from "node:module";

import type * as WebPush from "web-push";

/** web-push is CommonJS; load it the same way under Node and the test runner. */
export const webpush: typeof WebPush = createRequire(import.meta.url)(
  "web-push",
) as typeof WebPush;
