import {
  Catch,
  HttpException,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import { WsException } from '@nestjs/websockets';
import type { Socket } from 'socket.io';

export const SOCKET_ERROR = 'socketError';

const field = (value: unknown, key: string): unknown =>
  value && typeof value === 'object' ? Reflect.get(value, key) : undefined;

/** The error as the legacy clients read it: `socketError` with `{ message, statusCode, timestamp }`. */
export function emitSocketError(
  client: Socket,
  message: string,
  statusCode: number,
): void {
  client.emit(SOCKET_ERROR, {
    message,
    statusCode,
    timestamp: new Date().toISOString(),
  });
}

/**
 * Answers a failed socket message with `socketError` instead of Nest's `exception` event. A 401 (the token expired, the
 * user was deactivated, the password changed) also closes the connection, so a revoked user stops receiving.
 */
@Catch()
export class SocketErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(SocketErrorFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const client = host.switchToWs().getClient<Socket>();
    let statusCode = 500;
    let message = 'Internal server error';
    if (exception instanceof WsException) {
      const error = exception.getError();
      const code = field(error, 'statusCode');
      const text = typeof error === 'string' ? error : field(error, 'message');
      if (typeof code === 'number') statusCode = code;
      else statusCode = 400;
      if (typeof text === 'string') message = text;
    } else if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const text = field(exception.getResponse(), 'message');
      message = typeof text === 'string' ? text : exception.message;
    } else {
      this.logger.error(
        'Socket message failed',
        exception instanceof Error ? exception.stack : String(exception),
      );
    }
    emitSocketError(client, message, statusCode);
    if (statusCode === 401) client.disconnect(true);
  }
}
