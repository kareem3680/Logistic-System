import { EventEmitter2 } from '@nestjs/event-emitter';
import type { Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  NOTIFICATION_CREATED,
  type NotificationCreatedEvent,
} from '../../src/modules/communication/notifications/notification.events.js';
import { RealtimeGateway } from '../../src/modules/communication/realtime/realtime.gateway.js';
import { createMember } from '../support/fixtures.js';
import {
  collect,
  connect,
  eventually,
  listen,
  next,
  pause,
} from '../support/sockets.js';
import {
  bearer,
  createTenant,
  createTestApp,
  logIn,
  seedSuperAdmin,
  SUPER_ADMIN,
  type Tenant,
  type TestApp,
} from '../support/test-app.js';

interface Member {
  id: string;
  token: string;
}
interface MessageBody {
  id: string;
  conversationId: string;
  text: string;
  sender: { id: string; name?: string };
  seen: boolean;
}
interface SocketError {
  message: string;
  statusCode: number;
}

/** The legacy chat (REST and Socket.IO) contract, and its company and membership isolation. */
describe('Chat and realtime gateway (e2e)', () => {
  let t: TestApp;
  let url: string;
  let superToken: string;
  let alpha: Tenant;
  let beta: Tenant;
  let driverA: Member;
  let driverB: Member;
  let employee: Member;
  let betaDriver: Member;
  let conversationId: string;
  const sockets: Socket[] = [];
  const notifications: NotificationCreatedEvent[] = [];

  const open = async (token: string, before?: (socket: Socket) => void) => {
    const socket = await connect(url, token, before);
    sockets.push(socket);
    return socket;
  };
  const chat = (method: 'get' | 'post' | 'put', path: string, token: string) =>
    t.http()[method](`/api/v1/chat${path}`).set(bearer(token));

  beforeAll(async () => {
    t = await createTestApp();
    t.app
      .get(EventEmitter2)
      .on(NOTIFICATION_CREATED, (event: NotificationCreatedEvent) =>
        notifications.push(event),
      );
    url = await listen(t);
    await seedSuperAdmin(t);
    superToken = await logIn(t, SUPER_ADMIN.email, SUPER_ADMIN.password);
    [alpha, beta] = await Promise.all([
      createTenant(t, superToken, 'Alpha'),
      createTenant(t, superToken, 'Beta'),
    ]);
    driverA = await createMember(t, alpha, 'driver', 'd1@alpha.test');
    driverB = await createMember(t, alpha, 'driver', 'd2@alpha.test');
    employee = await createMember(t, alpha, 'employee', 'e1@alpha.test');
    betaDriver = await createMember(t, beta, 'driver', 'd1@beta.test');
  });
  afterAll(async () => {
    for (const socket of sockets) socket.close();
    // Let the server record the disconnections before the database is dropped.
    await pause(300);
    await t.close();
  });

  describe('REST', () => {
    it('POST /conversations/start validates, refuses yourself and other companies, and is idempotent', async () => {
      await chat('post', '/conversations/start', driverA.token)
        .send({})
        .expect(400)
        .expect((res) =>
          expect(JSON.stringify(res.body)).toContain('userId is required'),
        );
      await chat('post', '/conversations/start', driverA.token)
        .send({ userId: 'nope' })
        .expect(400)
        .expect((res) =>
          expect(JSON.stringify(res.body)).toContain('Invalid userId format'),
        );
      await chat('post', '/conversations/start', driverA.token)
        .send({ userId: driverA.id })
        .expect(400)
        .expect((res) =>
          expect(res.body.message).toBe(
            'Cannot start conversation with yourself',
          ),
        );
      await chat('post', '/conversations/start', driverA.token)
        .send({ userId: betaDriver.id })
        .expect(404)
        .expect((res) =>
          expect(res.body.message).toBe(
            'One or both users not found in your company',
          ),
        );

      const first = await chat('post', '/conversations/start', driverA.token)
        .send({ userId: driverB.id })
        .expect(201);
      expect(first.body.message).toBe('Conversation started successfully');
      conversationId = (first.body.data as { id: string }).id;
      expect(first.body.data.members).toEqual(
        expect.arrayContaining([
          { id: driverA.id, name: 'User driver' },
          { id: driverB.id, name: 'User driver' },
        ]),
      );
      const again = await chat('post', '/conversations/start', driverB.token)
        .send({ userId: driverA.id })
        .expect(201);
      expect(again.body.data.id).toBe(conversationId);
    });

    it('super-admins have no company chat', async () => {
      await chat('get', '/conversations', superToken).expect(403);
    });

    it('POST /messages/:id stores for members only, with the legacy errors', async () => {
      await chat('post', '/messages/nope', driverA.token)
        .send({ text: 'x' })
        .expect(400)
        .expect((res) =>
          expect(JSON.stringify(res.body)).toContain(
            'Invalid conversationId format',
          ),
        );
      await chat('post', `/messages/${conversationId}`, driverA.token)
        .send({})
        .expect(400)
        .expect((res) =>
          expect(JSON.stringify(res.body)).toContain(
            'Message text is required',
          ),
        );
      await chat('post', `/messages/${conversationId}`, employee.token)
        .send({ text: 'let me in' })
        .expect(403)
        .expect((res) =>
          expect(res.body.message).toBe(
            'You are not a member of this conversation',
          ),
        );
      await chat('post', `/messages/${conversationId}`, betaDriver.token)
        .send({ text: 'let me in' })
        .expect(404)
        .expect((res) =>
          expect(res.body.message).toBe(
            'Conversation not found in your company',
          ),
        );

      const sent = await chat(
        'post',
        `/messages/${conversationId}`,
        driverA.token,
      )
        .send({ text: 'first' })
        .expect(201);
      expect(sent.body.message).toBe('Message sent successfully');
      expect(sent.body.data).toMatchObject({
        conversationId,
        text: 'first',
        sender: { id: driverA.id, name: 'User driver' },
        seen: false,
      });
      await chat('post', `/messages/${conversationId}`, driverA.token)
        .send({ text: 'second' })
        .expect(201);
    });

    it("GET /conversations lists the caller's conversations with the last message", async () => {
      const res = await chat('get', '/conversations', driverB.token).expect(
        200,
      );
      expect(res.body).toMatchObject({
        message: 'Conversations fetched successfully',
        results: 1,
      });
      expect(res.body.data[0]).toMatchObject({
        id: conversationId,
        lastMessage: { text: 'second', sender: { id: driverA.id } },
      });
      const other = await chat('get', '/conversations', employee.token).expect(
        200,
      );
      expect(other.body.results).toBe(0);
    });

    it("GET /messages/:id lists in order, and PUT /messages/seen/:id marks the other side's messages", async () => {
      await chat('get', `/messages/${conversationId}`, employee.token).expect(
        403,
      );
      const before = await chat(
        'get',
        `/messages/${conversationId}`,
        driverB.token,
      ).expect(200);
      expect(before.body).toMatchObject({
        message: 'Messages fetched successfully',
        results: 2,
      });
      const [first] = before.body.data as MessageBody[];
      expect((before.body.data as MessageBody[]).map((m) => m.text)).toEqual([
        'first',
        'second',
      ]);

      await chat('put', `/messages/seen/${conversationId}`, driverB.token)
        .send({ messageId: 'bad' })
        .expect(400);
      await chat('put', `/messages/seen/${conversationId}`, driverB.token)
        .send({ messageId: first?.id })
        .expect(200, { message: 'Messages marked as seen successfully' });
      const partly = await chat(
        'get',
        `/messages/${conversationId}`,
        driverA.token,
      ).expect(200);
      expect((partly.body.data as MessageBody[]).map((m) => m.seen)).toEqual([
        true,
        false,
      ]);
      await chat(
        'put',
        `/messages/seen/${conversationId}`,
        driverB.token,
      ).expect(200);
      const after = await chat(
        'get',
        `/messages/${conversationId}`,
        driverA.token,
      ).expect(200);
      expect((after.body.data as MessageBody[]).every((m) => m.seen)).toBe(
        true,
      );
    });
  });

  describe('Socket.IO', () => {
    it('refuses a handshake without a valid token of a company user', async () => {
      await expect(connect(url)).rejects.toThrow('Authentication required');
      await expect(connect(url, 'not-a-token')).rejects.toThrow(
        'Authentication failed',
      );
      await expect(connect(url, superToken)).rejects.toThrow(
        'Authentication failed',
      );
    });

    it('answers ping, sends the presence list, and announces presence to the company only', async () => {
      const watcher = await open(driverA.token);
      const outsider = await open(betaDriver.token);
      const outsiderSaw = collect(outsider, 'userOnline');
      const online = next<{ userId: string; companyId: string }>(
        watcher,
        'userOnline',
      );

      let presence: Promise<
        { userId: string; isOnline: boolean; lastSeen: string | null }[]
      > = Promise.resolve([]);
      const b = await open(driverB.token, (socket) => {
        presence = next(socket, 'presenceList');
      });
      expect(await online).toMatchObject({
        userId: driverB.id,
        companyId: alpha.companyId,
      });
      expect(await presence).toEqual([
        { userId: driverA.id, isOnline: true, lastSeen: null },
      ]);

      const pong = (await b.timeout(2000).emitWithAck('ping')) as {
        message: string;
        user: string;
        company: string;
      };
      expect(pong).toMatchObject({
        message: 'pong',
        user: driverB.id,
        company: alpha.companyId,
      });
      await pause(100);
      expect(outsiderSaw).toEqual([]);
      for (const socket of [watcher, outsider, b]) socket.close();
    });

    it('keeps strangers and other companies out of a conversation', async () => {
      const stranger = await open(employee.token);
      const denied = next<SocketError>(stranger, 'socketError');
      stranger.emit('joinConversation', { conversationId });
      expect(await denied).toMatchObject({
        message: 'Access denied',
        statusCode: 403,
      });

      const outsider = await open(betaDriver.token);
      const missing = next<SocketError>(outsider, 'socketError');
      outsider.emit('joinConversation', { conversationId });
      expect(await missing).toMatchObject({
        message: 'Conversation not found',
        statusCode: 404,
      });

      const invalid = next<SocketError>(outsider, 'socketError');
      outsider.emit('joinConversation', { conversationId: 'x' });
      expect(await invalid).toMatchObject({
        message: 'Invalid conversation ID',
        statusCode: 400,
      });

      const ack = (await stranger.timeout(2000).emitWithAck('sendMessage', {
        conversationId,
        text: 'hi',
        tempId: 't0',
      })) as { success: boolean; error: string; tempId: string };
      expect(ack).toEqual({
        success: false,
        error: 'Access denied',
        tempId: 't0',
      });
    });

    it('delivers a sent message to every member, acknowledges it, and limits the rate', async () => {
      const a = await open(driverA.token);
      const b = await open(driverB.token);
      const stranger = await open(employee.token);
      const strangerSaw = collect(stranger, 'newMessage');
      const delivered = next<MessageBody>(b, 'newMessage');

      // Sent together, so the second always falls inside the 400 ms gap, however slow the machine.
      const acks = (await Promise.all(
        ['t1', 't2'].map((tempId) =>
          a.timeout(5000).emitWithAck('sendMessage', {
            conversationId,
            text: '  over the socket  ',
            tempId,
          }),
        ),
      )) as { success: boolean; message?: MessageBody; error?: string }[];
      const ack = acks.find((each) => each.success);
      expect(ack).toMatchObject({
        message: { text: 'over the socket', sender: { id: driverA.id } },
      });
      expect(acks.filter((each) => !each.success)).toEqual([
        expect.objectContaining({
          error: 'Too many messages, please slow down',
        }),
      ]);
      expect(await delivered).toMatchObject({ id: ack?.message?.id });

      const empty = (await b.timeout(2000).emitWithAck('sendMessage', {
        conversationId,
        text: '   ',
      })) as { success: boolean; error: string };
      expect(empty).toMatchObject({
        success: false,
        error: 'Message text is required',
      });

      const viaRest = next<MessageBody>(a, 'newMessage');
      await chat('post', `/messages/${conversationId}`, driverB.token)
        .send({ text: 'from REST' })
        .expect(201);
      expect(await viaRest).toMatchObject({ text: 'from REST' });
      await pause(100);
      expect(strangerSaw).toEqual([]);
      for (const socket of [a, b, stranger]) socket.close();
    });

    it('notifies the members with no socket open', async () => {
      await pause(100);
      notifications.length = 0;
      const a = await open(driverA.token);
      const ack = (await a.timeout(2000).emitWithAck('sendMessage', {
        conversationId,
        text: 'x'.repeat(60),
      })) as { success: boolean };
      expect(ack.success).toBe(true);
      const chatNotice = await eventually(() =>
        notifications.find(
          (event) => event.notification.title === 'Message From User driver',
        ),
      );
      expect(chatNotice?.recipientIds).toEqual([driverB.id]);
      expect(chatNotice?.notification.message).toBe(`${'x'.repeat(50)}...`);
      a.close();
    });

    it('sends typing and seen updates only inside a joined conversation', async () => {
      const a = await open(driverA.token);
      const b = await open(driverB.token);
      const stranger = await open(employee.token);
      const strangerTyping = collect(stranger, 'typing');

      // Typing before joining goes nowhere.
      const early = collect(b, 'typing');
      a.emit('typing', { conversationId });
      stranger.emit('typing', { conversationId });
      await pause(150);
      expect(early).toEqual([]);

      for (const socket of [a, b]) {
        const joined = next<{ conversationId: string }>(
          socket,
          'conversationJoined',
        );
        socket.emit('joinConversation', { conversationId });
        expect(await joined).toMatchObject({ conversationId });
      }
      // A stranger cannot reach the room even once its members are in it.
      const bTyping = collect<{ userId: string }>(b, 'typing');
      stranger.emit('typing', { conversationId });
      const typing = next<{ userId: string }>(b, 'typing');
      a.emit('typing', { conversationId });
      expect(await typing).toMatchObject({
        userId: driverA.id,
        conversationId,
      });
      await pause(100);
      expect(bTyping.map((event) => event.userId)).toEqual([driverA.id]);
      const stopped = next<{ auto: boolean }>(b, 'stopTyping');
      a.emit('stopTyping', { conversationId });
      expect(await stopped).toMatchObject({ userId: driverA.id, auto: false });

      await chat('post', `/messages/${conversationId}`, driverA.token)
        .send({ text: 'read me' })
        .expect(201);
      const update = next<{ userId: string; count: number }>(a, 'seenUpdate');
      const acknowledged = next<{ count: number }>(b, 'seenAcknowledged');
      const seen = (await b
        .timeout(2000)
        .emitWithAck('markSeen', { conversationId })) as {
        success: boolean;
        count: number;
      };
      expect(seen.success).toBe(true);
      expect(seen.count).toBeGreaterThan(0);
      expect(await update).toMatchObject({
        userId: driverB.id,
        count: seen.count,
      });
      expect(await acknowledged).toMatchObject({ count: seen.count });

      const left = next<{ conversationId: string }>(a, 'conversationLeft');
      a.emit('leaveConversation', { conversationId });
      expect(await left).toMatchObject({ conversationId });
      expect(strangerTyping).toEqual([]);
      for (const socket of [a, b, stranger]) socket.close();
    });

    it('delivers notifications to their recipients only', async () => {
      const a = await open(driverA.token);
      const b = await open(driverB.token);
      const outsider = await open(betaDriver.token);
      const bSaw = collect(b, 'newNotification');
      const outsiderSaw = collect(outsider, 'newNotification');
      const delivered = next<{ title: string }>(a, 'newNotification');
      await t
        .http()
        .post('/api/v1/notifications/send')
        .set(bearer(alpha.adminToken))
        .send({ title: 'For A', message: 'Only A', toUser: driverA.id })
        .expect(201);
      expect(await delivered).toMatchObject({ title: 'For A' });
      await pause(100);
      expect(bSaw).toEqual([]);
      expect(outsiderSaw).toEqual([]);
      for (const socket of [a, b, outsider]) socket.close();
    });

    it('closes the socket of a user who loses access', async () => {
      const active = await open(employee.token);
      const passive = await open(employee.token);
      await t
        .http()
        .patch(`/api/v1/adminDashboard/deactivate/${employee.id}`)
        .set(bearer(alpha.adminToken))
        .expect(202);

      const refused = next<SocketError>(active, 'socketError');
      const closed = next(active, 'disconnect');
      active.emit('ping');
      expect(await refused).toMatchObject({ statusCode: 401 });
      await closed;

      const passiveClosed = next(passive, 'disconnect');
      await t.app.get(RealtimeGateway).reauthenticateAll();
      await passiveClosed;
      await expect(connect(url, employee.token)).rejects.toThrow(
        'Authentication failed',
      );
    });
  });
});
