export type ErrorBody = {
  error: { code: string; message: string; details?: unknown };
};

/** An error that is safe to show to API clients. */
export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
    readonly headers?: Record<string, string>,
  ) {
    super(message);
    this.name = "AppError";
  }

  toBody(): ErrorBody {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.details === undefined ? {} : { details: this.details }),
      },
    };
  }
}

export const errors = {
  validation: (message: string, details?: unknown) =>
    new AppError(400, "validation_error", message, details),
  unauthorized: (
    message = "Authentication is required.",
    code = "unauthorized",
  ) => new AppError(401, code, message),
  forbidden: (
    message = "You do not have permission to do this.",
    code = "forbidden",
  ) => new AppError(403, code, message),
  notFound: (message = "Not found.", code = "not_found") =>
    new AppError(404, code, message),
  unavailable: (message: string, code = "service_unavailable") =>
    new AppError(503, code, message),
  conflict: (code: string, message: string) => new AppError(409, code, message),
};
