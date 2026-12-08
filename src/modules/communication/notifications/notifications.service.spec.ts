import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PushService } from '../../../shared/push/push.service.js';
import { TenantService } from '../../../shared/tenant/tenant.service.js';
import { UsersRepository } from '../../identity/users/repository/users.repository.js';
import { NotificationsService } from './notifications.service.js';
import { NotificationsRepository } from './repository/notifications.repository.js';
import type { Notification } from '../entities/notification.schema.js';
import {
  double,
  hex,
  oid,
  record,
  tenantOf,
} from '../../../../test/support/unit.js';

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

describe('NotificationsService for the caller', () => {
  const stored = (over: Partial<Notification> = {}) =>
    record<Notification>({
      _id: oid(),
      title: 'T',
      message: 'M',
      readBy: [],
      ...over,
    });
  let notifications: ReturnType<typeof double<NotificationsRepository>>;
  let users: ReturnType<typeof double<UsersRepository>>;
  let tenant: ReturnType<typeof tenantOf>;
  let companyId: string;
  let service: NotificationsService;

  beforeEach(() => {
    notifications = double<NotificationsRepository>({
      findPopulated: vi.fn(async () => null),
    });
    users = double<UsersRepository>();
    tenant = tenantOf({ role: 'employee' });
    companyId = tenant.companyId();
    service = new NotificationsService(
      notifications,
      users,
      double<PushService>(),
      double<EventEmitter2>(),
      tenant,
    );
  });

  it('create refuses recipients outside the company and stores nothing', async () => {
    const a = hex();
    const b = hex();
    users.countInCompanyByIds = vi.fn(async () => 1);
    notifications.create = vi.fn();
    await expect(
      service.create({ title: 'T', message: 'M', toUser: [a, b, a] }),
    ).rejects.toThrow('One or more users not found or not in your company');
    expect(users.countInCompanyByIds).toHaveBeenCalledWith([a, b], companyId);
    expect(notifications.create).not.toHaveBeenCalled();
  });

  it('create stores the caller as sender in the caller company without delivering', async () => {
    notifications.create = vi.fn(async () => stored());
    await service.create({ title: 'T', message: 'M' });
    expect(notifications.create).toHaveBeenCalledWith(
      { title: 'T', message: 'M', from: tenant.user().id },
      companyId,
    );
  });

  it('list reads as the caller, with role and company', async () => {
    notifications.list = vi.fn(async () => ({
      results: 1,
      data: [stored()],
      paginationResult: {
        currentPage: 1,
        limit: 10,
        totalDocs: 1,
        totalPages: 1,
      },
      filter: {},
    }));
    const result = await service.list({});
    expect(notifications.list.mock.calls[0]?.[0]).toEqual({
      id: tenant.user().id,
      role: 'employee',
      companyId,
    });
    expect(result.data).toHaveLength(1);
  });

  it('markRead answers 404 for a notification not addressed to the caller', async () => {
    notifications.markRead = vi.fn(async () => null);
    await expect(service.markRead(hex())).rejects.toThrow(
      "Notification not found or you don't have permission",
    );
  });

  it('markAllRead reports how many changed', async () => {
    notifications.markAllRead = vi.fn(async () => 4);
    await expect(service.markAllRead()).resolves.toEqual({
      success: true,
      modifiedCount: 4,
    });
  });
});
