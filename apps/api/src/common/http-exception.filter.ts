import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Response } from 'express';

export class ApiException extends HttpException {
  constructor(
    public readonly errorCode: string,
    message: string,
    status: HttpStatus,
    public readonly details?: unknown,
  ) {
    super(
      {
        code: errorCode,
        message,
        ...(details !== undefined ? { details } : {}),
      },
      status,
    );
  }
}

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_SERVER_ERROR';
    let message = 'Đã xảy ra lỗi hệ thống';
    let details: unknown = undefined;

    if (exception instanceof ApiException) {
      status = exception.getStatus();
      code = exception.errorCode;
      const body = exception.getResponse() as Record<string, unknown>;
      message = String(body.message ?? exception.message);
      details = exception.details;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();

      if (typeof body === 'string') {
        message = body;
        code = this.defaultCodeForStatus(status);
      } else if (body && typeof body === 'object') {
        const obj = body as Record<string, unknown>;
        if (typeof obj.code === 'string') {
          code = obj.code;
        } else if (obj.error && typeof obj.error === 'object' && typeof (obj.error as Record<string, unknown>).code === 'string') {
          code = String((obj.error as Record<string, unknown>).code);
        } else {
          code = this.defaultCodeForStatus(status);
        }

        if (Array.isArray(obj.message)) {
          message = obj.message.join('; ');
          details = obj.message;
        } else if (typeof obj.message === 'string') {
          message = obj.message;
        } else if (obj.error && typeof obj.error === 'object' && typeof (obj.error as Record<string, unknown>).message === 'string') {
          message = String((obj.error as Record<string, unknown>).message);
        } else {
          message = exception.message;
        }

        if (obj.details !== undefined) {
          details = obj.details;
        }
      }
    } else if (exception instanceof Error) {
      message = exception.message;
    }

    res.status(status).json({
      success: false,
      data: null,
      meta: { timestamp: new Date().toISOString() },
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
      },
    });
  }

  private defaultCodeForStatus(status: number): string {
    switch (status) {
      case HttpStatus.BAD_REQUEST:
        return 'VALIDATION_ERROR';
      case HttpStatus.UNAUTHORIZED:
        return 'AUTH_001';
      case HttpStatus.FORBIDDEN:
        return 'FORBIDDEN';
      case HttpStatus.NOT_FOUND:
        return 'NOT_FOUND';
      case HttpStatus.CONFLICT:
        return 'CONFLICT';
      case HttpStatus.LOCKED:
        return 'AUTH_004';
      case HttpStatus.TOO_MANY_REQUESTS:
        return 'RATE_LIMITED';
      default:
        return `HTTP_${status}`;
    }
  }
}
