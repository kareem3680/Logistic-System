import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { ValidationFailedException } from '../../../common/exceptions/validation-failed.exception.js';
import type { AuthUser } from '../../../common/interfaces/user.interface.js';
import { CacheService } from '../../../shared/cache/cache.service.js';
import { CACHE } from '../../../shared/cache/cache-namespaces.js';
import { TenantService } from '../../../shared/tenant/tenant.service.js';
import { NotificationsService } from '../../communication/notifications/notifications.service.js';
import type { NewNotification } from '../../communication/notifications/repository/notifications.repository.js';
import { DriversRepository } from '../../fleet/drivers/repository/drivers.repository.js';
import { toLoadResponse } from '../loads/dto/load.dto.js';
import { LoadsRepository } from '../loads/repository/loads.repository.js';
import {
  toCommentsResponse,
  type AddCommentDto,
  type UpdateCommentDto,
} from './dto/comment.dto.js';

type CommentContext = NonNullable<
  Awaited<ReturnType<LoadsRepository['commentContext']>>
>;

@Injectable()
export class CommentsService {
  private readonly logger = new Logger(CommentsService.name);

  constructor(
    private readonly loads: LoadsRepository,
    private readonly drivers: DriversRepository,
    private readonly notifications: NotificationsService,
    private readonly cache: CacheService,
    private readonly tenant: TenantService,
  ) {}

  async list(loadId: string) {
    const companyId = this.tenant.companyId();
    await this.loadFor(this.tenant.user(), loadId, companyId);
    const load = await this.loads.findComments(loadId, companyId);
    if (!load) throw new NotFoundException('🛑 Load not found in your company');
    return toCommentsResponse(loadId, load.comments);
  }

  async add(loadId: string, body: AddCommentDto) {
    const user = this.tenant.user();
    const companyId = this.tenant.companyId();
    const load = await this.loadFor(user, loadId, companyId);
    const type =
      user.role === 'driver' ? 'driver' : this.requireType(body.type);

    if (
      !(await this.loads.addComment(load._id, companyId, {
        text: body.text,
        type,
        addedBy: user.id,
      }))
    ) {
      throw new NotFoundException('🛑 Load not found in your company');
    }
    await this.cache.invalidate(companyId, CACHE.loads);
    this.logger.log(`Comment added on load ${load.loadId} by a ${user.role}`);
    await this.notifyAboutComment(user, companyId, load, type);
    return this.respond(load._id, companyId);
  }

  async update(loadId: string, commentId: string, body: UpdateCommentDto) {
    const user = this.tenant.user();
    const companyId = this.tenant.companyId();
    const load = await this.loadFor(user, loadId, companyId);
    this.commentFor(user, load, commentId);
    const type =
      user.role === 'driver' ? undefined : this.requireType(body.type);

    if (
      !(await this.loads.updateComment(
        load._id,
        companyId,
        commentId,
        { text: body.text, type },
        user.id,
      ))
    ) {
      throw new NotFoundException('🛑 Comment not found');
    }
    await this.cache.invalidate(companyId, CACHE.loads);
    this.logger.log(`Comment ${commentId} updated on load ${load.loadId}`);
    return this.respond(load._id, companyId);
  }

  async remove(loadId: string, commentId: string) {
    const user = this.tenant.user();
    const companyId = this.tenant.companyId();
    const load = await this.loadFor(user, loadId, companyId);
    this.commentFor(user, load, commentId);

    if (!(await this.loads.deleteComment(load._id, companyId, commentId))) {
      throw new NotFoundException('🛑 Comment not found');
    }
    await this.cache.invalidate(companyId, CACHE.loads);
    this.logger.log(`Comment ${commentId} deleted on load ${load.loadId}`);
    return this.respond(load._id, companyId);
  }

  /** The load in the caller's company; a driver only reaches the loads assigned to them. */
  private async loadFor(
    user: AuthUser,
    loadId: string,
    companyId: string,
  ): Promise<CommentContext> {
    const load = await this.loads.commentContext(loadId, companyId);
    if (!load) throw new NotFoundException('🛑 Load not found in your company');
    if (user.role === 'driver') {
      const driverId = await this.drivers.idOfUser(user.id, companyId);
      if (!driverId)
        throw new NotFoundException(
          '🛑 This user is not linked to any driver account in your company',
        );
      if (!load.driverId || !load.driverId.equals(driverId)) {
        throw new ForbiddenException('🛑 You are not assigned to this load');
      }
    }
    return load;
  }

  /** The comment exists; a driver may only change their own. */
  private commentFor(user: AuthUser, load: CommentContext, commentId: string) {
    const comment = load.comments.find((c) => String(c._id) === commentId);
    if (!comment) throw new NotFoundException('🛑 Comment not found');
    if (user.role === 'driver' && String(comment.addedBy) !== user.id) {
      throw new ForbiddenException('🛑 You can only change your own comments');
    }
  }

  private requireType(type: AddCommentDto['type']) {
    if (!type) {
      throw new ValidationFailedException([
        {
          type: 'field',
          msg: 'Comment type is required',
          path: 'type',
          location: 'body',
        },
      ]);
    }
    return type;
  }

  private async respond(id: Types.ObjectId, companyId: string) {
    const load = await this.loads.findInCompany(id, companyId);
    if (!load) throw new NotFoundException('🛑 Load not found in your company');
    return toLoadResponse(load);
  }

  /** Staff notes reach the dispatchers or the load's driver; driver comments reach the dispatchers. */
  private async notifyAboutComment(
    user: AuthUser,
    companyId: string,
    load: CommentContext,
    type: 'dispatcher' | 'driver',
  ) {
    const base = {
      refId: String(load._id),
      module: 'loads' as const,
      importance: 'medium' as const,
      from: user.id,
    };
    let note: NewNotification | undefined;
    if (user.role === 'driver') {
      note = {
        ...base,
        title: 'Driver Comment',
        message: `Driver added a comment on Load: ${load.loadId}.`,
        toRole: ['admin', 'employee'],
      };
    } else if (type === 'dispatcher') {
      note = {
        ...base,
        title: 'New Dispatcher Comment',
        message: `A dispatcher added a new comment on Load: ${load.loadId}.`,
        toRole: ['admin', 'employee'],
      };
    } else if (load.driverId) {
      const driverUser = await this.loads.driverUserOf(load._id, companyId);
      if (driverUser) {
        note = {
          ...base,
          title: 'New Load Note',
          message: `Dispatcher added a new comment on Load: ${load.loadId}.`,
          toUser: [driverUser],
        };
      }
    }
    if (!note) return;
    try {
      await this.notifications.notify(companyId, note);
    } catch (error) {
      this.logger.error(
        `Comment notification failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
