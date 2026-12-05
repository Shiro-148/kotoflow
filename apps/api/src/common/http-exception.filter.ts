import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

const GENERIC_SERVER_ERROR_MESSAGE =
  'Đã xảy ra lỗi hệ thống, vui lòng thử lại sau';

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
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_SERVER_ERROR';
    let message = GENERIC_SERVER_ERROR_MESSAGE;
    let details: unknown = undefined;

    if (exception instanceof ApiException) {
      status = exception.getStatus();
      code = exception.errorCode;
      const body = exception.getResponse() as Record<string, unknown>;
      message = String(body.message ?? exception.message);
      details = exception.details;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
        this.logger.error(
          `HTTP ${status} on ${req?.method ?? 'UNKNOWN'} ${req?.originalUrl ?? ''}: ${exception.message}`,
          exception.stack,
        );
        code = 'INTERNAL_SERVER_ERROR';
        message = GENERIC_SERVER_ERROR_MESSAGE;
        details = undefined;
      } else {
        const body = exception.getResponse();

        if (typeof body === 'string') {
          message = body;
          code = this.defaultCodeForStatus(status);
        } else if (body && typeof body === 'object') {
          const obj = body as Record<string, unknown>;
          if (typeof obj.code === 'string') {
            code = obj.code;
          } else if (
            obj.error &&
            typeof obj.error === 'object' &&
            typeof (obj.error as Record<string, unknown>).code === 'string'
          ) {
            code = String((obj.error as Record<string, unknown>).code);
          } else {
            code = this.defaultCodeForStatus(status);
          }

          if (Array.isArray(obj.message)) {
            message = obj.message.join('; ');
            details = obj.message;
          } else if (typeof obj.message === 'string') {
            message = obj.message;
          } else if (
            obj.error &&
            typeof obj.error === 'object' &&
            typeof (obj.error as Record<string, unknown>).message === 'string'
          ) {
            message = String((obj.error as Record<string, unknown>).message);
          } else {
            message = exception.message;
          }

          if (obj.details !== undefined) {
            details = obj.details;
          }
        }
      }
    } else if (this.isBodyParserError(exception)) {
      if (exception.status === HttpStatus.PAYLOAD_TOO_LARGE) {
        status = HttpStatus.PAYLOAD_TOO_LARGE;
        code = 'PAYLOAD_TOO_LARGE';
        message = 'Dữ liệu gửi lên vượt quá giới hạn cho phép';
      } else {
        status = HttpStatus.BAD_REQUEST;
        code = 'INVALID_JSON';
        message = 'Dữ liệu JSON gửi lên không hợp lệ';
      }
    } else {
      // Never expose raw Prisma, SQL, filesystem, or Node internal stack/messages
      const errMsg =
        exception instanceof Error ? exception.message : String(exception);
      const errStack = exception instanceof Error ? exception.stack : undefined;
      this.logger.error(
        `Unhandled exception on ${req?.method ?? 'UNKNOWN'} ${req?.originalUrl ?? ''}: ${errMsg}`,
        errStack,
      );
      status = HttpStatus.INTERNAL_SERVER_ERROR;
      code = 'INTERNAL_SERVER_ERROR';
      message = GENERIC_SERVER_ERROR_MESSAGE;
      details = undefined;
    }

    if (res.headersSent) {
      return;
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

  private isBodyParserError(
    exception: unknown,
  ): exception is Error & { status: number; type?: string } {
    if (!(exception instanceof Error)) return false;
    const maybe = exception as Error & { status?: unknown; type?: unknown };
    return (
      maybe.status === HttpStatus.PAYLOAD_TOO_LARGE ||
      (maybe.status === HttpStatus.BAD_REQUEST &&
        maybe.type === 'entity.parse.failed')
    );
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
      case HttpStatus.PAYLOAD_TOO_LARGE:
        return 'PAYLOAD_TOO_LARGE';
      case HttpStatus.LOCKED:
        return 'AUTH_004';
      case HttpStatus.TOO_MANY_REQUESTS:
        return 'RATE_LIMIT_EXCEEDED';
      default:
        return `HTTP_${status}`;
    }
  }
}
