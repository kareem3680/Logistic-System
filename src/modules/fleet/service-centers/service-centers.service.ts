import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { ListQuery } from '../../../common/dto/list-query.schema.js';
import { CacheService } from '../../../shared/cache/cache.service.js';
import { CACHE } from '../../../shared/cache/cache-namespaces.js';
import { TenantService } from '../../../shared/tenant/tenant.service.js';
import { NotificationsService } from '../../communication/notifications/notifications.service.js';
import {
  toServiceCenterResponse,
  type CreateServiceCenterDto,
  type UpdateServiceCenterDto,
} from './dto/service-center.dto.js';
import {
  ServiceCentersRepository,
  type ServiceCenterChanges,
} from './repository/service-centers.repository.js';

const NOT_FOUND = 'Service center not found in your company';

/** Service centers of the caller's company. */
@Injectable()
export class ServiceCentersService {
  private readonly logger = new Logger(ServiceCentersService.name);

  constructor(
    private readonly centers: ServiceCentersRepository,
    private readonly notifications: NotificationsService,
    private readonly cache: CacheService,
    private readonly tenant: TenantService,
  ) {}

  list(query: ListQuery) {
    const companyId = this.tenant.companyId();
    return this.cache.wrap(
      CACHE.serviceCenters,
      companyId,
      `all:${JSON.stringify(query)}`,
      async () => {
        const [result, stats] = await Promise.all([
          this.centers.list(companyId, query),
          this.centers.activeStats(companyId),
        ]);
        return {
          stats,
          results: result.results,
          data: result.data.map(toServiceCenterResponse),
          paginationResult: result.paginationResult,
        };
      },
    );
  }

  stats() {
    const companyId = this.tenant.companyId();
    return this.cache.wrap(CACHE.serviceCenters, companyId, 'stats', () =>
      this.centers.stats(companyId),
    );
  }

  findOne(id: string) {
    const companyId = this.tenant.companyId();
    return this.cache.wrap(
      CACHE.serviceCenters,
      companyId,
      `id:${id}`,
      async () => {
        const center = await this.centers.findInCompany(id, companyId);
        if (!center) throw new NotFoundException(NOT_FOUND);
        return toServiceCenterResponse(center);
      },
    );
  }

  async create(body: CreateServiceCenterDto) {
    const { id: userId } = this.tenant.user();
    const companyId = this.tenant.companyId();
    const center = await this.centers.create(body, companyId, userId);
    await this.cache.invalidate(companyId, CACHE.serviceCenters);
    this.logger.log(
      `Service center ${String(center._id)} created in company ${companyId}`,
    );
    await this.notify(companyId, {
      title: 'New Service Center Added',
      refId: String(center._id),
      message: `New service center created: ${center.name}`,
    });
    return toServiceCenterResponse(center);
  }

  /** Without any field to change, answers the current record and records nothing (as the legacy code did). */
  async update(id: string, body: UpdateServiceCenterDto) {
    const { id: userId } = this.tenant.user();
    const companyId = this.tenant.companyId();
    const changes: ServiceCenterChanges = Object.fromEntries(
      Object.entries(body).filter(([, value]) => value !== undefined),
    );
    if (!Object.keys(changes).length) {
      const current = await this.centers.findInCompany(id, companyId);
      if (!current) throw new NotFoundException(NOT_FOUND);
      return toServiceCenterResponse(current);
    }

    const center = await this.centers.update(id, companyId, changes, userId);
    if (!center) throw new NotFoundException(NOT_FOUND);
    await this.cache.invalidate(companyId, CACHE.serviceCenters);
    this.logger.log(`Service center ${id} updated in company ${companyId}`);
    await this.notify(companyId, {
      title: 'Service Center Updated',
      refId: id,
      message: `Service center updated: ${center.name}`,
    });
    return toServiceCenterResponse(center);
  }

  async remove(id: string) {
    const companyId = this.tenant.companyId();
    if (!(await this.centers.delete(id, companyId)))
      throw new NotFoundException('No document found');
    await this.cache.invalidate(
      companyId,
      CACHE.serviceCenters,
      CACHE.maintenances,
    );
    this.logger.log(`Service center ${id} deleted in company ${companyId}`);
  }

  /** Admins of the company; a failure never undoes the change. */
  private async notify(
    companyId: string,
    note: { title: string; refId: string; message: string },
  ) {
    try {
      await this.notifications.notify(companyId, {
        ...note,
        module: 'service-center',
        importance: 'medium',
        from: this.tenant.user().id,
        toRole: ['admin'],
      });
    } catch (error) {
      this.logger.error(
        `Service center notification failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
