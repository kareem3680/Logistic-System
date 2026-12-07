import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import type { ListQuery } from '../../../common/dto/list-query.schema.js';
import { CacheService } from '../../../shared/cache/cache.service.js';
import { CACHE } from '../../../shared/cache/cache-namespaces.js';
import { TransactionService } from '../../../shared/database/transaction.service.js';
import {
  GoogleDriveService,
  type StoredDocument,
  type UploadedFile,
} from '../../../shared/storage/google-drive.service.js';
import { TenantService } from '../../../shared/tenant/tenant.service.js';
import { NotificationsService } from '../../communication/notifications/notifications.service.js';
import { DriversRepository } from '../../fleet/drivers/repository/drivers.repository.js';
import { TrucksRepository } from '../../fleet/trucks/repository/trucks.repository.js';
import type { Load } from '../entities/load.schema.js';
import {
  RESTRICTED_LOAD_FIELDS,
  toLoadResponse,
  type CreateLoadDto,
  type UpdateLoadDto,
  type UpdateLoadStatusDto,
} from './dto/load.dto.js';
import {
  LoadsRepository,
  type LoadFields,
} from './repository/loads.repository.js';

@Injectable()
export class LoadsService {
  private readonly logger = new Logger(LoadsService.name);

  constructor(
    private readonly loads: LoadsRepository,
    private readonly drivers: DriversRepository,
    private readonly trucks: TrucksRepository,
    private readonly transactions: TransactionService,
    private readonly drive: GoogleDriveService,
    private readonly notifications: NotificationsService,
    private readonly cache: CacheService,
    private readonly tenant: TenantService,
  ) {}

  list(query: ListQuery) {
    const companyId = this.tenant.companyId();
    return this.cache.wrap(
      CACHE.loads,
      companyId,
      `all:${JSON.stringify(query)}`,
      async () => {
        const result = await this.loads.list(companyId, query);
        return {
          stats: result.stats,
          data: result.data.map(toLoadResponse),
          results: result.results,
          paginationResult: result.paginationResult,
        };
      },
    );
  }

  /** Assigns an available driver and truck to a new load, all or nothing. */
  async create(body: CreateLoadDto, files: readonly UploadedFile[]) {
    const { id: actorId } = this.tenant.user();
    const companyId = this.tenant.companyId();
    const { driverId, truckId, ...fields } = body;
    const uploaded = await this.upload(files);

    let load: Load;
    let driverUser: string | undefined;
    try {
      ({ load, driverUser } = await this.transactions.run(async (session) => {
        if (await this.loads.loadIdTaken(body.loadId, companyId, session)) {
          throw new BadRequestException(
            '🛑 This Load ID already exists in your company.',
          );
        }
        const driver = await this.drivers.claim(
          driverId,
          companyId,
          truckId,
          actorId,
          session,
        );
        if (!driver)
          throw new BadRequestException(
            '🛑 Driver not available in your company.',
          );
        const truck = await this.trucks.claim(
          truckId,
          companyId,
          driverId,
          actorId,
          session,
        );
        if (!truck)
          throw new BadRequestException(
            '🛑 Truck not available in your company.',
          );
        const created = await this.loads.create(
          {
            ...fields,
            truckTemp: fields.truckType === 'reefer' ? fields.truckTemp : null,
            driverId: driver._id,
            truckId: truck._id,
            documents: uploaded,
          },
          companyId,
          actorId,
          session,
        );
        return {
          load: created,
          driverUser: driver.user ? String(driver.user) : undefined,
        };
      }));
    } catch (error) {
      await this.drive.removeQuietly(uploaded.map((doc) => doc.fileId));
      throw error;
    }

    await this.afterChange(companyId, true);
    this.logger.log(`Load ${load.loadId} created in company ${companyId}`);
    await this.notifyDriver(companyId, driverUser, {
      title: 'New Load Assigned',
      refId: load._id,
      message: `You have been assigned to a new load: ${load.loadId}.`,
      importance: 'high',
    });
    return this.respond(load._id, companyId);
  }

  async update(
    id: string,
    body: UpdateLoadDto,
    files: readonly UploadedFile[],
  ) {
    const restricted = RESTRICTED_LOAD_FIELDS.find(
      (field) => body[field] !== undefined,
    );
    if (restricted)
      throw new BadRequestException(
        `🛑 You cannot modify '${restricted}' field.`,
      );
    const { id: actorId } = this.tenant.user();
    const companyId = this.tenant.companyId();

    const uploaded = await this.upload(files);
    let load: Load | null;
    try {
      load = await this.loads.update(
        id,
        companyId,
        this.changesOf(body),
        uploaded,
        actorId,
      );
    } catch (error) {
      await this.drive.removeQuietly(uploaded.map((doc) => doc.fileId));
      throw error;
    }
    if (!load) {
      await this.drive.removeQuietly(uploaded.map((doc) => doc.fileId));
      throw new NotFoundException('🛑 Load not found in your company');
    }

    await this.afterChange(companyId, false);
    this.logger.log(`Load ${id} updated in company ${companyId}`);
    await this.notifyDriver(
      companyId,
      await this.loads.driverUserOf(load._id, companyId),
      {
        title: 'Load Updated',
        refId: load._id,
        message: `Your load ${load.loadId} has been updated.`,
        importance: 'medium',
      },
    );
    return this.respond(load._id, companyId);
  }

  /** Moves the load on; delivering or cancelling frees its driver and truck (a delivery adds the miles). */
  async updateStatus(id: string, { status, deliveredAt }: UpdateLoadStatusDto) {
    const { id: actorId } = this.tenant.user();
    const companyId = this.tenant.companyId();

    const load = await this.transactions.run(async (session) => {
      const current = await this.loads.findAssignment(id, companyId, session);
      if (!current)
        throw new NotFoundException('🛑 Load not found in your company');
      if (current.status === 'delivered' || current.status === 'cancelled') {
        throw new BadRequestException(
          '🚫 Cannot update status. Load is already delivered or cancelled.',
        );
      }
      const closing = status === 'delivered' || status === 'cancelled';
      if (closing) {
        await this.drivers.release(
          current.driverId,
          companyId,
          actorId,
          session,
        );
        await this.trucks.release(
          current.truckId,
          companyId,
          actorId,
          status === 'delivered' ? current.distanceMiles : 0,
          session,
        );
      }
      await this.loads.setStatus(
        current._id,
        companyId,
        {
          status,
          deliveredAt: status === 'delivered' ? (deliveredAt ?? null) : null,
          cancelledAt: status === 'cancelled' ? new Date() : null,
        },
        actorId,
        session,
      );
      return current;
    });

    await this.afterChange(companyId, true);
    this.logger.log(
      `Load ${load.loadId} set to ${status} in company ${companyId}`,
    );
    await this.notifyDriver(
      companyId,
      await this.loads.driverUserOf(load._id, companyId),
      {
        title: 'Load Status Updated',
        refId: load._id,
        message: `Your load ${load.loadId} status changed to: ${status}.`,
        importance: 'high',
      },
    );
    return this.respond(load._id, companyId);
  }

  private async respond(id: Types.ObjectId, companyId: string) {
    const load = await this.loads.findInCompany(id, companyId);
    if (!load) throw new NotFoundException('🛑 Load not found in your company');
    return toLoadResponse(load);
  }

  private upload(files: readonly UploadedFile[]): Promise<StoredDocument[]> {
    return files.length ? this.drive.upload(files) : Promise.resolve([]);
  }

  /** Assignments show on the drivers' and trucks' lists too. */
  private async afterChange(companyId: string, fleetChanged: boolean) {
    await this.cache.invalidate(companyId, CACHE.loads);
    if (fleetChanged) {
      await Promise.all([
        this.cache.invalidate(companyId, CACHE.drivers),
        this.cache.invalidate(companyId, CACHE.trucks),
      ]);
    }
  }

  /** Tells the load's driver and the company's admins; a failure here never undoes the change. */
  private async notifyDriver(
    companyId: string,
    driverUser: string | undefined,
    note: {
      title: string;
      refId: Types.ObjectId;
      message: string;
      importance: 'medium' | 'high';
    },
  ) {
    if (!driverUser) return;
    try {
      await this.notifications.notify(companyId, {
        ...note,
        refId: String(note.refId),
        module: 'loads',
        toUser: [driverUser],
        toRole: ['admin'],
        from: this.tenant.user().id,
      });
    } catch (error) {
      this.logger.error(
        `Load notification failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private changesOf(body: UpdateLoadDto): LoadFields {
    const {
      driverId: _d,
      truckId: _t,
      status: _s,
      deliveredAt: _da,
      cancelledAt: _ca,
      ...fields
    } = body;
    const changes: LoadFields = Object.fromEntries(
      Object.entries(fields).filter(([, value]) => value !== undefined),
    );
    if (fields.truckType && fields.truckType !== 'reefer')
      changes.truckTemp = null;
    return changes;
  }
}
