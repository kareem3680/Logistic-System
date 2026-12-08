import type { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { Server, ServerOptions } from 'socket.io';

/**
 * Socket.IO with the legacy server options: the same allowed origins as HTTP, its ping timings, and connection state
 * recovery that still runs the authentication middleware. Emits reach the sockets of this instance only.
 */
export class SocketIoAdapter extends IoAdapter {
  constructor(
    app: INestApplicationContext,
    private readonly origins: string[],
  ) {
    super(app);
  }

  override createIOServer(
    port: number | undefined,
    options?: Partial<ServerOptions>,
  ): Server {
    // socket.io types every option as required, while Nest passes only the ones a gateway sets.
    const merged = {
      ...options,
      cors: {
        origin: this.origins,
        methods: ['GET', 'POST'],
        credentials: true,
      },
      pingTimeout: 60_000,
      pingInterval: 25_000,
      connectionStateRecovery: {
        maxDisconnectionDuration: 120_000,
        skipMiddlewares: false,
      },
    } as ServerOptions;
    return super.createIOServer(port, merged);
  }
}
