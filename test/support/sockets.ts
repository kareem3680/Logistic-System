import type { AddressInfo } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import type { TestApp } from './test-app.js';

/** Starts the test app on a free port (once) and returns its address. */
export async function listen(t: TestApp): Promise<string> {
  const server = t.app.getHttpServer() as { address(): AddressInfo | null };
  if (!server.address()) await t.app.listen(0, '127.0.0.1');
  const address = server.address();
  if (!address) throw new Error('The test app is not listening');
  return `http://127.0.0.1:${address.port}`;
}

const options = (auth: Record<string, string>) => ({
  auth,
  transports: ['websocket'],
  reconnection: false,
  forceNew: true,
});

/**
 * A connected client; rejects with the server's reason when the handshake is refused. `before` runs before the
 * connection opens, to listen for what the server sends on connect.
 */
export function connect(
  url: string,
  token?: string,
  before?: (socket: Socket) => void,
): Promise<Socket> {
  const socket = io(url, options(token ? { token } : {}));
  before?.(socket);
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', (error: Error) => {
      socket.close();
      reject(error);
    });
  });
}

/** The next payload of `event`, or a rejection after `ms`. */
export function next<T = unknown>(
  socket: Socket,
  event: string,
  ms = 2000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`No ${event} within ${ms} ms`));
    }, ms);
    const handler = (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    };
    socket.once(event, handler);
  });
}

/** Everything `event` delivers to the socket from now on. */
export function collect<T = unknown>(socket: Socket, event: string): T[] {
  const seen: T[] = [];
  socket.on(event, (payload: T) => seen.push(payload));
  return seen;
}

export const pause = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The first truthy value `read` returns, polled every 25 ms; fails after `ms`. */
export async function eventually<T>(
  read: () => T | undefined,
  ms = 5000,
): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Nothing within ${ms} ms`);
    await pause(25);
  }
}
