import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import type { ListQuery } from '../../../common/dto/list-query.schema.js';
import { CacheService } from '../../../shared/cache/cache.service.js';
import { CACHE } from '../../../shared/cache/cache-namespaces.js';
import { TenantService } from '../../../shared/tenant/tenant.service.js';
import { NotificationsService } from '../../communication/notifications/notifications.service.js';
import type { NewNotification } from '../../communication/notifications/repository/notifications.repository.js';
import { DriversRepository } from '../../fleet/drivers/repository/drivers.repository.js';
import {
  driverOf,
  toTimeOffResponse,
  type CreateTimeOffDto,
  type TimeOffDecisionDto,
} from './dto/time-off.dto.js';
import { TimeOffRepository } from './repository/time-off.repository.js';

const NOT_A_DRIVER =
  'This user is not linked to any driver account in your company';
const NOT_FOUND = 'TimeOff request not found in your company';
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_DAYS = 3;

const single = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

/** Driver time-off requests: drivers file and cancel their own, admins of the same company decide. */
@Injectable()
export class TimeOffService {
  private readonly logger = new Logger(TimeOffService.name);

  constructor(
    private readonly timeOffs: TimeOffRepository,
    private readonly drivers: DriversRepository,
    private readonly notifications: NotificationsService,
    private readonly cache: CacheService,
    private readonly tenant: TenantService,
  ) {}

  async create(body: CreateTimeOffDto) {
    const { id: userId } = this.tenant.user();
    const companyId = this.tenant.companyId();
    const driver = await this.drivers.findByUser(userId, companyId);
    if (!driver) throw new NotFoundException(NOT_A_DRIVER);

    if (body.from > body.to)
      throw new BadRequestException("'From' date cannot be after 'To' date");
    const days =
      Math.floor((body.to.getTime() - body.from.getTime()) / DAY_MS) + 1;
    if (days > MAX_DAYS)
      throw new BadRequestException(
        `TimeOff request cannot exceed ${MAX_DAYS} days`,
      );

    const timeOff = await this.timeOffs.create(body, driver._id, companyId);
    await this.cache.invalidate(companyId, CACHE.timeOff);
    this.logger.log(
      `TimeOff ${String(timeOff._id)} created by driver ${String(driver._id)} in company ${companyId}`,
    );
    await this.notify(companyId, {
      title: 'New TimeOff Request',
      refId: String(timeOff._id),
      message: `Driver ${driver.name} submitted a time off request.`,
      importance: 'medium',
      toRole: ['admin'],
    });
    return toTimeOffResponse(timeOff);
  }

  /** Every request in the company, with counts per status. */
  list(query: ListQuery) {
    const companyId = this.tenant.companyId();
    return this.cache.wrap(
      CACHE.timeOff,
      companyId,
      `all:${JSON.stringify(query)}`,
      async () => {
        const driver = single(query.driver);
        const [result, stats] = await Promise.all([
          this.timeOffs.list(companyId, query),
          this.timeOffs.statusStats(companyId, {
            status: single(query.status),
            driver:
              driver && Types.ObjectId.isValid(driver)
                ? new Types.ObjectId(driver)
                : undefined,
          }),
        ]);
        this.logger.log(
          `TimeOffs retrieved: ${result.results} in company ${companyId}`,
        );
        return {
          stats,
          results: result.results,
          data: result.data.map(toTimeOffResponse),
          paginationResult: result.paginationResult,
        };
      },
    );
  }

  /** The signed-in driver's own requests, cancelled ones left out. */
  listMine(query: ListQuery) {
    const { id: userId } = this.tenant.user();
    const companyId = this.tenant.companyId();
    return this.cache.wrap(
      CACHE.timeOff,
      companyId,
      `driver:${userId}:${JSON.stringify(query)}`,
      async () => {
        const driverId = await this.drivers.idOfUser(userId, companyId);
        if (!driverId) throw new NotFoundException(NOT_A_DRIVER);
        const result = await this.timeOffs.listForDriver(
          companyId,
          driverId,
          query,
        );
        return {
          results: result.results,
          data: result.data.map(toTimeOffResponse),
          paginationResult: result.paginationResult,
        };
      },
    );
  }

  async decide(id: string, body: TimeOffDecisionDto) {
    const { id: userId } = this.tenant.user();
    const companyId = this.tenant.companyId();
    const current = await this.timeOffs.ownerOf(id, companyId);
    if (!current) throw new NotFoundException(NOT_FOUND);
    const cancelled = new BadRequestException(
      'You cannot change the status of a cancelled TimeOff request',
    );
    if (current.status === 'cancelled') throw cancelled;

    const timeOff = await this.timeOffs.decide(
      id,
      companyId,
      body.status,
      body.adminNote,
      userId,
    );
    if (!timeOff) throw cancelled;

    await this.cache.invalidate(companyId, CACHE.timeOff);
    this.logger.log(`TimeOff ${id} ${body.status} in company ${companyId}`);
    const driver = driverOf(timeOff.driver);
    if (driver.user) {
      await this.notify(companyId, {
        title: `TimeOff ${body.status}`,
        refId: String(driver._id),
        message: `Your TimeOff request has been ${body.status}.`,
        importance: 'high',
        toUser: [String(driver.user)],
      });
    }
    return toTimeOffResponse(timeOff);
  }

  async cancel(id: string) {
    const { id: userId } = this.tenant.user();
    const companyId = this.tenant.companyId();
    const driver = await this.drivers.findByUser(userId, companyId);
    if (!driver) throw new NotFoundException(NOT_A_DRIVER);
    const current = await this.timeOffs.ownerOf(id, companyId);
    if (!current) throw new NotFoundException(NOT_FOUND);
    if (!current.driver.equals(driver._id))
      throw new ForbiddenException(
        'You can only cancel your own TimeOff requests',
      );
    const notPending = new BadRequestException(
      'Only pending TimeOff requests can be cancelled',
    );
    if (current.status !== 'pending') throw notPending;

    const timeOff = await this.timeOffs.cancel(id, companyId, driver._id);
    if (!timeOff) throw notPending;

    await this.cache.invalidate(companyId, CACHE.timeOff);
    this.logger.log(
      `Driver ${String(driver._id)} cancelled TimeOff ${id} in company ${companyId}`,
    );
    await this.notify(companyId, {
      title: 'TimeOff Cancelled',
      refId: String(timeOff._id),
      message: `Driver ${driver.name} cancelled their TimeOff request`,
      importance: 'high',
      toRole: ['admin'],
    });
    return toTimeOffResponse(timeOff);
  }

  /** A failure never undoes the stored change. */
  private async notify(
    companyId: string,
    note: Pick<
      NewNotification,
      'title' | 'message' | 'importance' | 'refId' | 'toRole' | 'toUser'
    >,
  ) {
    try {
      await this.notifications.notify(companyId, {
        ...note,
        module: 'drivers',
        from: this.tenant.user().id,
      });
    } catch (error) {
      this.logger.error(
        `TimeOff notification failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
