import {
  ArgumentsHost,
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ExceptionFilter,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { mongo, Error as MongooseError } from 'mongoose';
import { MESSAGES } from '../constants/index.js';
import { ValidationFailedException } from '../exceptions/validation-failed.exception.js';

const ROUTE_NOT_FOUND = /^Cannot (GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD) /;

/** One error body for the whole API, as the Express app sent it: `{ status, message }` or `{ errors }`. */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('HttpExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost) {
    if (host.getType() !== 'http') throw exception;
    const response = host.switchToHttp().getResponse<Response>();
    const request = host.switchToHttp().getRequest<Request>();
    if (response.headersSent) return;

    if (exception instanceof ValidationFailedException) {
      response
        .status(HttpStatus.BAD_REQUEST)
        .json({ errors: exception.errors });
      return;
    }

    const { status, message } = this.describe(exception, request);
    if (status >= 500) {
      this.logger.error(
        `${request.method} ${request.route?.path ?? request.path} failed`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }
    response
      .status(status)
      .json({ status: status < 500 ? 'fail' : 'error', message });
  }

  private describe(
    exception: unknown,
    request: Request,
  ): { status: number; message: string } {
    if (exception instanceof ThrottlerException) {
      return {
        status: HttpStatus.TOO_MANY_REQUESTS,
        message: MESSAGES.tooManyRequests,
      };
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const message = this.messageOf(exception);
      if (status === HttpStatus.NOT_FOUND && ROUTE_NOT_FOUND.test(message)) {
        return {
          status,
          message: `🛑 Can not find this route: ${request.originalUrl}`,
        };
      }
      if (status === HttpStatus.FORBIDDEN && message === 'Forbidden')
        return { status, message: MESSAGES.forbidden };
      if (status === HttpStatus.UNAUTHORIZED && message === 'Unauthorized')
        return { status, message: MESSAGES.notLoggedIn };
      // HttpExceptions are thrown on purpose with a client-safe message; only unexpected errors are masked below.
      return { status, message };
    }
    if (
      exception instanceof mongo.MongoServerError &&
      exception.code === 11000
    ) {
      const field =
        Object.keys(
          (exception as { keyValue?: Record<string, unknown> }).keyValue ?? {},
        )[0] ?? 'value';
      return {
        status: HttpStatus.CONFLICT,
        message: `🛑 ${field} already exists`,
      };
    }
    if (exception instanceof MongooseError.CastError) {
      return {
        status: HttpStatus.BAD_REQUEST,
        message: `Invalid ${exception.path}`,
      };
    }
    if (exception instanceof MongooseError.ValidationError) {
      return {
        status: HttpStatus.BAD_REQUEST,
        message: Object.values(exception.errors)[0]?.message ?? 'Invalid input',
      };
    }
    if (
      exception instanceof SyntaxError &&
      (exception as { type?: string }).type === 'entity.parse.failed'
    ) {
      return { status: HttpStatus.BAD_REQUEST, message: 'Invalid JSON body' };
    }
    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      message: MESSAGES.internal,
    };
  }

  private messageOf(exception: HttpException): string {
    const body = exception.getResponse();
    if (typeof body === 'string') return body;
    const message = (body as { message?: unknown }).message;
    if (Array.isArray(message)) return String(message[0]);
    if (typeof message === 'string') return message;
    return exception.message;
  }
}
