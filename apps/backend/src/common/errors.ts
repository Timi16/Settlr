import { Catch, HttpException, HttpStatus, Logger, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';
import { ChainUnavailable } from '../chain/types.js';
import { NetworkReset } from '../sync/epoch.service.js';

/** An expected failure with a stable code the dashboard can act on. */
export class ApiError extends HttpException {
  constructor(status: HttpStatus, code: string, message: string) {
    super({ code, message }, status);
  }
  static notFound = (what: string) => new ApiError(HttpStatus.NOT_FOUND, 'not_found', `${what} was not found.`);
  static invalid = (code: string, message: string) => new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, code, message);
  static conflict = (code: string, message: string) => new ApiError(HttpStatus.CONFLICT, code, message);
}

const DEFAULT_CODES: Record<number, string> = {
  400: 'invalid_request',
  401: 'not_signed_in',
  404: 'not_found',
  413: 'too_large',
  429: 'too_many_requests',
};

/** Gives every error the same shape and hides internal details. */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('Http');

  catch(error: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const send = (status: number, code: string, message: string) =>
      response.status(status).json({ error: { code, message } });

    if (error instanceof HttpException) {
      const body = error.getResponse() as string | { code?: string; message?: string };
      const details = typeof body === 'string' ? { message: body } : body;
      const code = ('code' in details && details.code) || DEFAULT_CODES[error.getStatus()] || 'request_failed';
      return void send(error.getStatus(), code, details.message ?? error.message);
    }
    if (error instanceof ChainUnavailable) {
      this.logger.warn(error.message);
      return void send(503, 'network_unavailable', 'Stellar Testnet is not answering. Try again shortly.');
    }
    if (error instanceof NetworkReset) {
      return void send(503, 'network_reset', 'Stellar Testnet was reset. Syncing is paused.');
    }
    // Body parser errors carry a status of their own.
    const status = (error as { status?: unknown } | null)?.status;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      return void send(status, DEFAULT_CODES[status] ?? 'invalid_request', 'The request could not be read.');
    }
    this.logger.error(error instanceof Error ? error.stack : String(error));
    send(500, 'internal', 'Something went wrong. Try again.');
  }
}

/** Postgres unique violation, possibly wrapped by Drizzle. Returns the constraint name. */
export function uniqueViolation(error: unknown): string | null {
  for (let e = error as { code?: string; constraint?: string; cause?: unknown } | undefined; e; e = e.cause as typeof e) {
    if (e.code === '23505') return e.constraint ?? '';
  }
  return null;
}
