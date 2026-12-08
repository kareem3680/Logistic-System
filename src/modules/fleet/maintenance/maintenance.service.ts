import {
  ConflictException,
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
import type { Maintenance } from '../entities/maintenance.schema.js';
import { ServiceCentersRepository } from '../service-centers/repository/service-centers.repository.js';
import { TrucksRepository } from '../trucks/repository/trucks.repository.js';
import {
  toMaintenanceResponse,
  type CreateMaintenanceDto,
  type UpdateMaintenanceDto,
} from './dto/maintenance.dto.js';
import {
  MaintenancesRepository,
  type MaintenanceFields,
  type NewTruckEntry,
} from './repository/maintenances.repository.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOT_FOUND = 'Maintenance not found in your company';
const NO_CENTER = 'Service center not found in your company';

type Schedule = Pick<Maintenance, 'repeatBy' | 'intervalDays' | 'intervalMile'>;

export const nextDueDate = (
  lastDoneAt: Date | null | undefined,
  intervalDays: number | null | undefined,
) =>
  lastDoneAt && intervalDays
    ? new Date(new Date(lastDoneAt).getTime() + intervalDays * DAY_MS)
    : null;

export const nextDueMile = (
  lastDoneMile: number | null | undefined,
  intervalMile: number | null | undefined,
) =>
  lastDoneMile != null && intervalMile ? lastDoneMile + intervalMile : null;

const newEntry = (
  truck: string,
  done: { lastDoneAt?: Date; lastDoneMile?: number },
  schedule: Schedule,
): NewTruckEntry => ({
  truck: new Types.ObjectId(truck),
  status: 'upcoming',
  lastDoneAt: done.lastDoneAt ?? null,
  lastDoneMile: done.lastDoneMile ?? null,
  nextDueDate: nextDueDate(done.lastDoneAt, schedule.intervalDays),
  nextDueMile: nextDueMile(done.lastDoneMile, schedule.intervalMile),
});

/** Maintenance schedules for the company's trucks. */
@Injectable()
export class MaintenanceService {
  private readonly logger = new Logger(MaintenanceService.name);

  constructor(
    private readonly maintenances: MaintenancesRepository,
    private readonly trucks: TrucksRepository,
    private readonly centers: ServiceCentersRepository,
    private readonly notifications: NotificationsService,
    private readonly cache: CacheService,
    private readonly tenant: TenantService,
  ) {}

  list(query: ListQuery) {
    const companyId = this.tenant.companyId();
    return this.cache.wrap(
      CACHE.maintenances,
      companyId,
      `all:${JSON.stringify(query)}`,
      async () => {
        const [result, stats] = await Promise.all([
          this.maintenances.list(companyId, query),
          this.maintenances.truckStats(companyId),
        ]);
        return {
          results: result.results,
          stats,
          data: result.data.map(toMaintenanceResponse),
          paginationResult: result.paginationResult,
        };
      },
    );
  }

  findOne(id: string) {
    const companyId = this.tenant.companyId();
    return this.cache.wrap(
      CACHE.maintenances,
      companyId,
      `id:${id}`,
      async () => {
        const maintenance = await this.maintenances.findInCompany(
          id,
          companyId,
        );
        if (!maintenance) throw new NotFoundException('Maintenance not found');
        return toMaintenanceResponse(maintenance);
      },
    );
  }

  async create(body: CreateMaintenanceDto) {
    const { id: userId } = this.tenant.user();
    const companyId = this.tenant.companyId();
    await this.checkCenter(body.serviceCenter, companyId);
    const truckIds = body.statusPerTruck.map((entry) => entry.truck ?? '');
    const plates = await this.trucks.platesInCompany(truckIds, companyId);
    if (
      new Set(truckIds).size !== truckIds.length ||
      plates.size !== truckIds.length
    )
      throw new NotFoundException(
        'One or more trucks not found in your company',
      );

    const { statusPerTruck, serviceCenter, ...fields } = body;
    const maintenance = await this.maintenances.create(
      {
        ...fields,
        ...(serviceCenter
          ? { serviceCenter: new Types.ObjectId(serviceCenter) }
          : {}),
        statusPerTruck: statusPerTruck.map((entry) =>
          newEntry(entry.truck ?? '', entry, body),
        ),
      },
      companyId,
      userId,
    );
    await this.cache.invalidate(companyId, CACHE.maintenances);
    this.logger.log(
      `Maintenance ${String(maintenance._id)} created in company ${companyId}`,
    );
    await this.notify(companyId, {
      title: 'New Maintenance Scheduled',
      refId: String(maintenance._id),
      message: `New maintenance created for trucks: ${truckIds.map((id) => plates.get(id)).join(', ')}`,
    });
    return toMaintenanceResponse(maintenance);
  }

  /**
   * The legacy update: truck entries are added or have their last service moved (an overdue one becomes upcoming),
   * other fields are set and every due date or mileage is recomputed. Written only if nobody changed the record in
   * between.
   */
  async update(id: string, body: UpdateMaintenanceDto) {
    const { id: userId } = this.tenant.user();
    const companyId = this.tenant.companyId();
    const current = await this.maintenances.findRaw(id, companyId);
    if (!current) throw new NotFoundException(NOT_FOUND);

    const { statusPerTruck: truckUpdates, serviceCenter, ...rest } = body;
    const fields = Object.fromEntries(
      Object.entries(rest).filter(([, value]) => value !== undefined),
    ) as Omit<MaintenanceFields, 'statusPerTruck' | 'serviceCenter'>;
    const changes: MaintenanceFields = {};

    if (serviceCenter !== undefined) {
      await this.checkCenter(serviceCenter ?? undefined, companyId);
      changes.serviceCenter = serviceCenter
        ? new Types.ObjectId(serviceCenter)
        : null;
    }

    const entries: NewTruckEntry[] = current.statusPerTruck.map((entry) => ({
      _id: entry._id,
      truck: entry.truck,
      status: entry.status,
      lastDoneAt: entry.lastDoneAt,
      lastDoneMile: entry.lastDoneMile,
      nextDueDate: entry.nextDueDate,
      nextDueMile: entry.nextDueMile,
      lastReminderAt: entry.lastReminderAt,
      lastReminderMile: entry.lastReminderMile,
    }));
    const touched: Array<{ plate: string; added: boolean }> = [];
    if (truckUpdates) {
      const ids = truckUpdates.map((entry) => entry.truck ?? '');
      const plates = await this.trucks.platesInCompany(ids, companyId);
      const missing = ids.find((truck) => !plates.has(truck));
      if (missing !== undefined)
        throw new NotFoundException(
          `Truck with ID ${missing} not found in your company`,
        );
      for (const update of truckUpdates) {
        const truck = update.truck ?? '';
        const entry = entries.find((e) => String(e.truck) === truck);
        if (!entry) {
          entries.push(newEntry(truck, update, current));
        } else {
          if (update.lastDoneAt !== undefined) {
            entry.lastDoneAt = update.lastDoneAt;
            if (current.repeatBy === 'time')
              entry.nextDueDate = nextDueDate(
                update.lastDoneAt,
                current.intervalDays,
              );
          }
          if (update.lastDoneMile !== undefined) {
            entry.lastDoneMile = update.lastDoneMile;
            if (current.repeatBy === 'mile')
              entry.nextDueMile = nextDueMile(
                update.lastDoneMile,
                current.intervalMile,
              );
          }
          if (entry.status === 'overdue') entry.status = 'upcoming';
        }
        touched.push({ plate: plates.get(truck) ?? truck, added: !entry });
      }
    }

    if (Object.keys(fields).length) {
      Object.assign(changes, fields);
      const schedule = { ...current, ...fields };
      for (const entry of entries) {
        if (schedule.repeatBy === 'time' && entry.lastDoneAt)
          entry.nextDueDate = nextDueDate(
            entry.lastDoneAt,
            schedule.intervalDays,
          );
        else if (schedule.repeatBy === 'mile' && entry.lastDoneMile != null)
          entry.nextDueMile = nextDueMile(
            entry.lastDoneMile,
            schedule.intervalMile,
          );
      }
    }
    if (truckUpdates || Object.keys(fields).length)
      changes.statusPerTruck = entries;

    if (!Object.keys(changes).length) {
      const unchanged = await this.maintenances.findInCompany(id, companyId);
      if (!unchanged) throw new NotFoundException(NOT_FOUND);
      return toMaintenanceResponse(unchanged);
    }

    const updated = await this.maintenances.replace(
      id,
      companyId,
      current.__v,
      changes,
      userId,
    );
    if (!updated) {
      if (!(await this.maintenances.findRaw(id, companyId)))
        throw new NotFoundException(NOT_FOUND);
      throw new ConflictException(
        'This maintenance was changed by someone else. Reload it and try again.',
      );
    }

    await this.cache.invalidate(companyId, CACHE.maintenances);
    this.logger.log(`Maintenance ${id} updated in company ${companyId}`);
    for (const { plate, added } of touched) {
      await this.notify(companyId, {
        title: added ? 'New Maintenance Added' : 'Maintenance Updated',
        refId: id,
        message: `Maintenance for truck ${plate} has been ${added ? 'added' : 'updated'}`,
      });
    }
    return toMaintenanceResponse(updated);
  }

  async remove(id: string) {
    const companyId = this.tenant.companyId();
    if (!(await this.maintenances.delete(id, companyId)))
      throw new NotFoundException('No document found');
    await this.cache.invalidate(companyId, CACHE.maintenances);
    this.logger.log(`Maintenance ${id} deleted in company ${companyId}`);
  }

  private async checkCenter(id: string | undefined, companyId: string) {
    if (id && !(await this.centers.exists(id, companyId)))
      throw new NotFoundException(NO_CENTER);
  }

  /** Admins of the company; a failure never undoes the change. */
  private async notify(
    companyId: string,
    note: { title: string; refId: string; message: string },
  ) {
    try {
      await this.notifications.notify(companyId, {
        ...note,
        module: 'maintenance',
        importance: 'medium',
        from: this.tenant.user().id,
        toRole: ['admin'],
      });
    } catch (error) {
      this.logger.error(
        `Maintenance notification failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
