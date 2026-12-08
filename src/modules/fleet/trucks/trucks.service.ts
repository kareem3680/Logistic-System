import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import type { ListQuery } from '../../../common/dto/list-query.schema.js';
import { CacheService } from '../../../shared/cache/cache.service.js';
import { CACHE } from '../../../shared/cache/cache-namespaces.js';
import { LoadsRepository } from '../../dispatch/loads/repository/loads.repository.js';
import { TenantService } from '../../../shared/tenant/tenant.service.js';
import { DriversRepository } from '../drivers/repository/drivers.repository.js';
import {
  toTruckResponse,
  type CreateTruckDto,
  type UpdateTruckDto,
} from './dto/truck.dto.js';
import {
  TrucksRepository,
  type TruckChanges,
} from './repository/trucks.repository.js';

@Injectable()
export class TrucksService {
  private readonly logger = new Logger(TrucksService.name);

  constructor(
    private readonly trucks: TrucksRepository,
    private readonly drivers: DriversRepository,
    private readonly cache: CacheService,
    private readonly tenant: TenantService,
    private readonly loads: LoadsRepository,
  ) {}

  list(query: ListQuery) {
    const companyId = this.tenant.companyId();
    return this.cache.wrap(
      CACHE.trucks,
      companyId,
      `all:${JSON.stringify(query)}`,
      async () => {
        const [result, stats] = await Promise.all([
          this.trucks.list(companyId, query),
          this.trucks.statusStats(companyId),
        ]);
        return {
          stats,
          data: result.data.map(toTruckResponse),
          results: result.results,
          paginationResult: result.paginationResult,
        };
      },
    );
  }

  async findOne(id: string) {
    const truck = await this.trucks.findInCompany(id, this.tenant.companyId());
    if (!truck) throw new NotFoundException('No document found');
    return toTruckResponse(truck);
  }

  async create(body: CreateTruckDto) {
    const { id: actorId } = this.tenant.user();
    const companyId = this.tenant.companyId();
    await this.checkReferences(body, companyId);
    const truck = await this.trucks.create(
      this.changesOf(body),
      companyId,
      actorId,
    );
    await this.cache.invalidate(companyId, CACHE.trucks);
    this.logger.log(
      `Truck ${String(truck._id)} created in company ${companyId}`,
    );
    return toTruckResponse(truck);
  }

  async update(id: string, body: UpdateTruckDto) {
    const { id: actorId } = this.tenant.user();
    const companyId = this.tenant.companyId();
    if ((await this.trucks.statusOf(id, companyId)) === null) {
      throw new NotFoundException(
        `Cannot update. No truck found with ID: ${id}`,
      );
    }
    await this.checkReferences(body, companyId, id);
    const truck = await this.trucks.update(
      id,
      companyId,
      this.changesOf(body),
      actorId,
    );
    if (!truck) throw new NotFoundException('No document found');
    await this.cache.invalidate(companyId, CACHE.trucks);
    this.logger.log(`Truck ${id} updated`);
    return toTruckResponse(truck);
  }

  async remove(id: string) {
    const companyId = this.tenant.companyId();
    const loads = await this.loads.countReferencing('truckId', id, companyId);
    if (loads > 0)
      throw new ConflictException(
        `This truck is used by ${loads} loads and cannot be deleted. Set its status to 'inactive' instead.`,
      );
    if (!(await this.trucks.delete(id, companyId)))
      throw new NotFoundException('No document found');
    await this.cache.invalidate(companyId, CACHE.trucks);
    this.logger.log(`Truck ${id} deleted`);
  }

  private async checkReferences(
    body: UpdateTruckDto,
    companyId: string,
    exceptId?: string,
  ) {
    if (body.assignedDriver) {
      const status = await this.drivers.statusOf(
        body.assignedDriver,
        companyId,
      );
      if (status === null)
        throw new NotFoundException(
          `Driver not found for ID: ${body.assignedDriver}`,
        );
      if (status !== 'available')
        throw new BadRequestException('Driver must be available');
    }
    if (
      body.plateNumber &&
      (await this.trucks.plateTaken(body.plateNumber, companyId, exceptId))
    ) {
      throw new BadRequestException(
        `Plate number '${body.plateNumber}' is already in use`,
      );
    }
  }

  private changesOf({
    assignedDriver,
    ...fields
  }: UpdateTruckDto): TruckChanges {
    return {
      ...Object.fromEntries(
        Object.entries(fields).filter(([, value]) => value !== undefined),
      ),
      ...(assignedDriver
        ? { assignedDriver: new Types.ObjectId(assignedDriver) }
        : {}),
    };
  }
}
