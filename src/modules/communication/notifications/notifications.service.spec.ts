import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PushService } from '../../../shared/push/push.service.js';
import { TenantService } from '../../../shared/tenant/tenant.service.js';
import { UsersRepository } from '../../identity/users/repository/users.repository.js';
import { NotificationsService } from './notifications.service.js';
import { NotificationsRepository } from './repository/notifications.repository.js';

describe('NotificationsService.notify', () => {
  const companyId = new Types.ObjectId().toHexString();
  const userA = new Types.ObjectId();
  const userB = new Types.ObjectId();
  const stored = {
    _id: new Types.ObjectId(),
    title: 'T',
    message: 'M',
    module: 'system',
    importance: 'low',
    status: 'unread',
    toRole: ['driver'],
    toUser: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const notifications = { create: vi.fn(), findPopulated: vi.fn() };
  const users = { recipients: vi.fn(), removeFcmTokens: vi.fn() };
  const push = { send: vi.fn() };
  const events = { emit: vi.fn() };
  let service: NotificationsService;

  beforeEach(async () => {
    vi.resetAllMocks();
    notifications.create.mockResolvedValue(stored);
    notifications.findPopulated.mockResolvedValue(stored);
    users.recipients.mockResolvedValue([
      { _id: userA, fcmTokens: ['t1', 'shared'] },
      { _id: userB, fcmTokens: ['shared', 't2'] },
    ]);
    const moduleRef = await Test.createTestingModule({
      providers: [
        NotificationsService,
        { provide: NotificationsRepository, useValue: notifications },
        { provide: UsersRepository, useValue: users },
        { provide: PushService, useValue: push },
        { provide: EventEmitter2, useValue: events },
        { provide: TenantService, useValue: {} },
      ],
    }).compile();
    service = moduleRef.get(NotificationsService);
  });

  it('pushes once per distinct token and forgets the tokens FCM reports as stale', async () => {
    push.send.mockResolvedValue({ sent: 2, failed: 1, staleTokens: ['t2'] });
    await service.notify(companyId, {
      title: 'T',
      message: 'M',
      toRole: ['driver'],
    });

    expect(push.send).toHaveBeenCalledWith(['t1', 'shared', 't2'], {
      title: 'T',
      body: 'M',
      data: { notificationId: String(stored._id) },
    });
    expect(users.removeFcmTokens).toHaveBeenCalledWith(['t2']);
    expect(events.emit).toHaveBeenCalledWith('notification.created', {
      companyId,
      recipientIds: [String(userA), String(userB)],
      notification: expect.objectContaining({ title: 'T' }),
    });
  });

  it('a push failure does not fail the request or drop the notification', async () => {
    push.send.mockRejectedValue(new Error('FCM down'));
    await expect(
      service.notify(companyId, { title: 'T', message: 'M' }),
    ).resolves.toMatchObject({ title: 'T' });
    expect(users.removeFcmTokens).not.toHaveBeenCalled();
  });
});
