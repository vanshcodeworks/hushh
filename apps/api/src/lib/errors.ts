export class ApiError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
  toJSON(requestId: string): { error: { code: string; message: string; requestId: string; details?: unknown } } {
    const body: { error: { code: string; message: string; requestId: string; details?: unknown } } = {
      error: { code: this.code, message: this.message, requestId },
    };
    if (this.details) body.error.details = this.details;
    return body;
  }
}

export const badRequest = (message: string, details?: unknown) => new ApiError(400, 'bad_request', message, details);
export const unauthorized = (message = 'authentication required') => new ApiError(401, 'unauthorized', message);
export const forbidden = (message = 'not allowed') => new ApiError(403, 'forbidden', message);
export const notFound = (message = 'not found') => new ApiError(404, 'not_found', message);
export const conflict = (message: string) => new ApiError(409, 'conflict', message);
export const rateLimited = (message = 'too many requests') => new ApiError(429, 'rate_limited', message);