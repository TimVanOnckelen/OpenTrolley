import type { z } from "zod";

import { errors } from "./errors.js";

/** Validates untrusted input against a zod schema, throwing a 400 AppError. */
export function parseInput<S extends z.ZodType>(
  schema: S,
  input: unknown,
): z.output<S> {
  const result = schema.safeParse(input ?? {});
  if (!result.success) {
    throw errors.validation(
      "Request validation failed.",
      result.error.issues.map((issue) => ({
        field: issue.path.join("."),
        code: issue.code,
        message: issue.message,
      })),
    );
  }
  return result.data;
}
