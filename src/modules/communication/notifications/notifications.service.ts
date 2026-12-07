import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { ListQuery } from '../../../common/dto/list-query.schema.js';
import { PushService } from '../../../shared/push/push.service.js';
import { TenantService } from '../../../shared/tenant/tenant.service.js';
import { UsersRepository } from '../../identity/users/repository/users.repository.js';
import type { Notification } from '../entities/notification.schema.js';
import {
  toNotificationResponse,
  type CreateNotificationDto,
} from './dto/notification.dto.js';
import {
  NOTIFICATION_CREATED,
  type NotificationCreatedEvent,
} from './notification.events.js';
import {
  NotificationsRepository,
  type NewNotification,
  type Reader,
} from './repository/notifications.repository.js';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly notifications: NotificationsRepository,
    private readonly users: UsersRepository,
    private readonly push: PushService,
    private readonly events: EventEmitter2,
    private readonly tenant: TenantService,
  ) {}

  /** Stores a notification from the caller without delivering it (`POST /notifications`). */
  async create(body: CreateNotificationDto) {
    const companyId = this.tenant.companyId();
    await this.checkRecipients(body.toUser, companyId);
    const notification = await this.notifications.create(
      { ...body, from: this.tenant.user().id },
      companyId,
    );
    this.logger.log(
      `Notification ${String(notification._id)} created in company ${companyId}`,
    );
    return this.respond(notification);
  }

  /** Stores a notification from the caller and delivers it by socket and push (`POST /notifications/send`). */
  async send(body: CreateNotificationDto) {
    const companyId = this.tenant.companyId();
    await this.checkRecipients(body.toUser, companyId);
    return this.notify(companyId, { ...body, from: this.tenant.user().id });
  }

  /** Stores and delivers a notification within one company; for other modules as well as `send`. */
  async notify(companyId: string, data: NewNotification) {
    const notification = await this.notifications.create(data, companyId);
    const response = await this.respond(notification);
    await this.deliver(companyId, data, response);
    return response;
  }

  async list(query: ListQuery) {
    const reader = this.reader();
    const result = await this.notifications.list(reader, query);
    return {
      results: result.results,
      data: result.data.map((n) => toNotificationResponse(n, reader.id)),
      paginationResult: result.paginationResult,
    };
  }

  async markRead(id: string) {
    const reader = this.reader();
    const notification = await this.notifications.markRead(id, reader);
    if (!notification)
      throw new NotFoundException(
        "🛑 Notification not found or you don't have permission",
      );
    return toNotificationResponse(notification, reader.id);
  }

  async markAllRead() {
    const modifiedCount = await this.notifications.markAllRead(this.reader());
    return { success: true, modifiedCount };
  }

  private reader(): Reader {
    const { id, role } = this.tenant.user();
    return { id, role, companyId: this.tenant.companyId() };
  }

  private async checkRecipients(
    ids: readonly string[] | undefined,
    companyId: string,
  ) {
    const unique = [...new Set(ids ?? [])];
    if (
      unique.length &&
      (await this.users.countInCompanyByIds(unique, companyId)) !==
        unique.length
    ) {
      throw new NotFoundException(
        '🛑 One or more users not found or not in your company',
      );
    }
  }

  private async respond(notification: Notification) {
    const populated = await this.notifications.findPopulated(notification._id);
    return toNotificationResponse(populated ?? notification);
  }

  /** Socket and push delivery; a failure here never undoes the stored notification. */
  private async deliver(
    companyId: string,
    data: NewNotification,
    notification: ReturnType<typeof toNotificationResponse>,
  ) {
    try {
      const recipients = await this.users.recipients(
        companyId,
        data.toUser ?? [],
        data.toRole ?? [],
      );
      const event: NotificationCreatedEvent = {
        companyId,
        recipientIds: recipients.map((user) => String(user._id)),
        notification,
      };
      this.events.emit(NOTIFICATION_CREATED, event);

      const tokens = [
        ...new Set(recipients.flatMap((user) => user.fcmTokens ?? [])),
      ];
      const pushed = await this.push.send(tokens, {
        title: data.title,
        body: data.message,
        data: { notificationId: String(notification.id) },
      });
      await this.users.removeFcmTokens(pushed.staleTokens);
      this.logger.log(
        `Notification ${String(notification.id)} delivered: ${event.recipientIds.length} recipients, ` +
          `${pushed.sent} pushes sent, ${pushed.failed} failed, ${pushed.staleTokens.length} stale tokens removed`,
      );
    } catch (error) {
      this.logger.error(
        `Delivery of notification ${String(notification.id)} failed`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }
}
