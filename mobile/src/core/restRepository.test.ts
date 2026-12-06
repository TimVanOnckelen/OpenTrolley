import { describe, expect, it } from "vitest";

import { AuthError } from "./auth";
import { RepoError } from "./repository";
import { unwrap } from "./restRepository";

const res = (status: number, error?: unknown, data?: unknown) =>
  Promise.resolve({ response: new Response(null, { status }), error, data });

describe("unwrap", () => {
  it("returns data for successful responses", async () => {
    await expect(unwrap(res(200, undefined, { ok: 1 }))).resolves.toEqual({
      ok: 1,
    });
  });

  it("maps API error bodies, keeping details for the 409 equivalent-item flow", async () => {
    const err = await unwrap(
      res(409, {
        error: {
          code: "equivalent_item_exists",
          message: "dup",
          details: { options: ["merge"] },
        },
      }),
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RepoError);
    expect(err).toMatchObject({
      status: 409,
      code: "equivalent_item_exists",
      details: { options: ["merge"] },
    });
  });

  it("falls back to a generic code when the body is not an API error", async () => {
    await expect(unwrap(res(500))).rejects.toMatchObject({
      status: 500,
      code: "unknown_error",
    });
  });

  it("reports unreachable servers as status 0 and revoked sessions as 401", async () => {
    await expect(
      unwrap(Promise.reject(new TypeError("fetch failed"))),
    ).rejects.toMatchObject({ status: 0, code: "network_error" });
    await expect(
      unwrap(Promise.reject(new AuthError("signed_out"))),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      unwrap(Promise.reject(new AuthError("network"))),
    ).rejects.toMatchObject({ status: 0 });
  });
});
