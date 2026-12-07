import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { idParam } from '../../../common/dto/common.schemas.js';
import {
  listQuerySchema,
  type ListQuery,
} from '../../../common/dto/list-query.schema.js';
import { RolesPolicy } from '../../identity/auth/policies/roles.policy.js';
import {
  createNotificationSchema,
  type CreateNotificationDto,
} from './dto/notification.dto.js';
import { NotificationsService } from './notifications.service.js';

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @Can(RolesPolicy, 'member')
  async list(@Query({ schema: listQuerySchema }) query: ListQuery) {
    return {
      message: 'Your notifications fetched successfully',
      ...(await this.notifications.list(query)),
    };
  }

  @Post()
  @Can(RolesPolicy, 'admin')
  async create(
    @Body({ schema: createNotificationSchema }) body: CreateNotificationDto,
  ) {
    return {
      message: 'Notification created successfully',
      data: await this.notifications.create(body),
    };
  }

  @Post('send')
  @Can(RolesPolicy, 'admin')
  async send(
    @Body({ schema: createNotificationSchema }) body: CreateNotificationDto,
  ) {
    return {
      message: 'Notification sent successfully',
      data: await this.notifications.send(body),
    };
  }

  @Patch('mark-all')
  @Can(RolesPolicy, 'member')
  async markAllRead() {
    const data = await this.notifications.markAllRead();
    return {
      message: `${data.modifiedCount} notifications marked as read`,
      data,
    };
  }

  @Patch('mark/:id')
  @Can(RolesPolicy, 'member')
  async markRead(
    @Param('id', { schema: idParam('Invalid notification ID') }) id: string,
  ) {
    return {
      message: 'Notification marked as read',
      data: await this.notifications.markRead(id),
    };
  }
}
