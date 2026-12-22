import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

type ExceptionPayload = {
  error?: unknown;
  message?: unknown;
};

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const request = context.getRequest<Request>();
    const response = context.getResponse<Response>();
    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      const stack = exception instanceof Error ? exception.stack : undefined;
      this.logger.error('Unhandled request exception', stack);
    }

    const payload =
      exception instanceof HttpException ? exception.getResponse() : undefined;
    const details =
      isExceptionPayload(payload) && Array.isArray(payload.message)
        ? payload.message.map(String)
        : undefined;
    const message =
      status >= HttpStatus.INTERNAL_SERVER_ERROR
        ? status === HttpStatus.SERVICE_UNAVAILABLE
          ? 'This service is temporarily unavailable. Please try again later.'
          : 'Internal server error'
        : details
          ? 'Validation failed'
          : isExceptionPayload(payload) && typeof payload.message === 'string'
            ? payload.message
            : typeof payload === 'string'
              ? payload
              : 'Request failed';
    const errorCode =
      isExceptionPayload(payload) && typeof payload.error === 'string'
        ? payload.error.toUpperCase().replace(/\s+/g, '_')
        : (HttpStatus[status] ?? 'HTTP_ERROR');

    response.status(status).json({
      success: false,
      error: {
        code: errorCode,
        message,
        ...(details ? { details } : {}),
      },
      timestamp: new Date().toISOString(),
      path: request.originalUrl,
    });
  }
}

function isExceptionPayload(value: unknown): value is ExceptionPayload {
  return typeof value === 'object' && value !== null;
}
