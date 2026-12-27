import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { Prisma } from '@prisma/client';
import type { ApiErrorBody, ErrorCode } from '@hajjly/shared';
import type { Response } from 'express';
import { ZodError } from 'zod';
import { captureServerException } from '../observability/error-reporter';

const body = (code: ErrorCode, message: string, details: Record<string, unknown> = {}): ApiErrorBody => ({
  error: { code, message, details },
});

const STATUS_CODES: Partial<Record<number, ErrorCode>> = {
  400: 'VALIDATION_FAILED',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  429: 'RATE_LIMITED',
};

/** Renders every error in the single shape from TRD 10.1. */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(ErrorFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    const [status, payload] = this.map(exception);
    if (status >= 500) {
      this.logger.error(exception);
      captureServerException(exception, { tags: { component: 'http' } });
    }
    res.status(status).json(payload);
  }

  private map(e: unknown): [number, ApiErrorBody] {
    if (e instanceof ZodError) {
      return [HttpStatus.BAD_REQUEST, body('VALIDATION_FAILED', 'Some fields need attention.', { fields: e.flatten().fieldErrors })];
    }
    if (e instanceof ThrottlerException) {
      return [HttpStatus.TOO_MANY_REQUESTS, body('RATE_LIMITED', 'Too many requests. Please wait a moment and try again.')];
    }
    if (e instanceof HttpException) {
      const status = e.getStatus();
      const response = e.getResponse();
      if (typeof response === 'object' && response !== null && 'error' in response && typeof (response as ApiErrorBody).error?.code === 'string') {
        return [status, response as ApiErrorBody];
      }
      return [status, body(STATUS_CODES[status] ?? 'INTERNAL_ERROR', e.message)];
    }
    if (e instanceof Prisma.PrismaClientKnownRequestError) {
      if (e.code === 'P2002') return [HttpStatus.CONFLICT, body('CONFLICT', 'This already exists.')];
      if (e.code === 'P2025') return [HttpStatus.NOT_FOUND, body('NOT_FOUND', 'The requested record was not found.')];
      if (e.code === 'P2003') return [HttpStatus.CONFLICT, body('CONFLICT', 'A referenced record does not exist or cannot be removed.')];
    }
    return [HttpStatus.INTERNAL_SERVER_ERROR, body('INTERNAL_ERROR', 'Something went wrong. Please try again.')];
  }
}
