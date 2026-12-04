import { HttpException, HttpStatus } from '@nestjs/common';
import type { ApiErrorBody, ErrorCode } from '@hajjly/shared';

/** Throw this from services: it renders as the standard error body (TRD 10.1). */
export class ApiError extends HttpException {
  constructor(
    readonly code: ErrorCode,
    message: string,
    status: HttpStatus,
    readonly details: Record<string, unknown> = {},
  ) {
    super({ error: { code, message, details } } satisfies ApiErrorBody, status);
  }

  static unauthenticated(message = 'Please sign in.') {
    return new ApiError('UNAUTHENTICATED', message, HttpStatus.UNAUTHORIZED);
  }

  static forbidden(message = 'You do not have access to this.') {
    return new ApiError('FORBIDDEN', message, HttpStatus.FORBIDDEN);
  }

  static notFound(message = 'Not found.') {
    return new ApiError('NOT_FOUND', message, HttpStatus.NOT_FOUND);
  }
}
