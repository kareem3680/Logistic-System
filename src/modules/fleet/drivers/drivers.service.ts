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
import {
  GoogleDriveService,
  type StoredDocument,
  type UploadedFile,
} from '../../../shared/storage/google-drive.service.js';
import { TenantService } from '../../../shared/tenant/tenant.service.js';
import { LoadsRepository } from '../../dispatch/loads/repository/loads.repository.js';
import { UsersRepository } from '../../identity/users/repository/users.repository.js';
import { TrucksRepository } from '../trucks/repository/trucks.repository.js';
import {
  toDriverResponse,
  type CreateDriverDto,
  type UpdateDriverDto,
} from './dto/driver.dto.js';
import {
  DriversRepository,
  type DriverChanges,
} from './repository/drivers.repository.js';

@Injectable()
export class DriversService {
  private readonly logger = new Logger(DriversService.name);

  constructor(
    private readonly drivers: DriversRepository,
    private readonly trucks: TrucksRepository,
    private readonly users: UsersRepository,
    private readonly drive: GoogleDriveService,
    private readonly cache: CacheService,
    private readonly tenant: TenantService,
    private readonly loads: LoadsRepository,
  ) {}

  list(query: ListQuery) {
    const companyId = this.tenant.companyId();
    return this.cache.wrap(
      CACHE.drivers,
      companyId,
      `all:${JSON.stringify(query)}`,
      async () => {
        const [result, stats] = await Promise.all([
          this.drivers.list(companyId, query),
          this.drivers.statusStats(companyId),
        ]);
        return {
          stats,
          results: result.results,
          paginationResult: result.paginationResult,
          data: result.data.map(toDriverResponse),
        };
      },
    );
  }

  findOne(id: string) {
    const companyId = this.tenant.companyId();
    return this.cache.wrap(CACHE.drivers, companyId, `id:${id}`, async () => {
      const driver = await this.drivers.findInCompany(id, companyId);
      if (!driver) throw new NotFoundException('No document found');
      return toDriverResponse(driver);
    });
  }

  async create(body: CreateDriverDto) {
    const { id: actorId } = this.tenant.user();
    const companyId = this.tenant.companyId();
    await this.checkReferences(body, companyId);

    const driver = await this.drivers.create(
      this.changesOf(body),
      companyId,
      actorId,
    );
    await this.cache.invalidate(companyId, CACHE.drivers);
    this.logger.log(
      `Driver ${String(driver._id)} created in company ${companyId}`,
    );
    return toDriverResponse(driver);
  }

  async update(
    id: string,
    body: UpdateDriverDto,
    files: readonly UploadedFile[],
  ) {
    const { id: actorId } = this.tenant.user();
    const companyId = this.tenant.companyId();
    if (!(await this.drivers.exists(id, companyId)))
      throw new NotFoundException('Driver not found');
    await this.checkReferences(body, companyId, id);

    const uploaded: StoredDocument[] = files.length
      ? await this.drive.upload(files)
      : [];
    try {
      const driver = await this.drivers.update(
        id,
        companyId,
        this.changesOf(body),
        actorId,
        uploaded,
      );
      if (!driver) throw new NotFoundException('No document found');
      await this.cache.invalidate(companyId, CACHE.drivers);
      this.logger.log(`Driver ${id} updated`);
      return toDriverResponse(driver);
    } catch (error) {
      await this.drive.removeQuietly(uploaded.map((doc) => doc.fileId));
      throw error;
    }
  }

  async remove(id: string) {
    const companyId = this.tenant.companyId();
    const loads = await this.loads.countReferencing('driverId', id, companyId);
    if (loads > 0)
      throw new ConflictException(
        `This driver is used by ${loads} loads and cannot be deleted. Set its status to 'inactive' instead.`,
      );
    if (!(await this.drivers.delete(id, companyId)))
      throw new NotFoundException('No document found');
    await this.cache.invalidate(companyId, CACHE.drivers);
    this.logger.log(`Driver ${id} deleted`);
  }

  /** The legacy checks, all scoped to the caller's company. */
  private async checkReferences(
    body: UpdateDriverDto,
    companyId: string,
    exceptId?: string,
  ) {
    if (
      body.email &&
      (await this.drivers.taken('email', body.email, companyId, exceptId))
    ) {
      throw new BadRequestException('Email already exists');
    }
    if (
      body.licenseNumber &&
      (await this.drivers.taken(
        'licenseNumber',
        body.licenseNumber,
        companyId,
        exceptId,
      ))
    ) {
      throw new BadRequestException('License number already exists');
    }
    if (body.user) {
      const user = await this.users.findInCompany(body.user, companyId);
      if (!user) throw new NotFoundException('User not found');
      if (user.role !== 'driver')
        throw new BadRequestException("User role must be 'driver'");
      if (await this.drivers.taken('user', body.user, companyId, exceptId)) {
        throw new BadRequestException('User already has a driver profile');
      }
    }
    if (body.assignedTruck) {
      const status = await this.trucks.statusOf(body.assignedTruck, companyId);
      if (status === null)
        throw new NotFoundException('Assigned truck not found');
      if (status !== 'available')
        throw new BadRequestException('Assigned truck must be available');
    }
  }

  private changesOf({
    assignedTruck,
    user,
    ...fields
  }: UpdateDriverDto): DriverChanges {
    return {
      ...Object.fromEntries(
        Object.entries(fields).filter(([, value]) => value !== undefined),
      ),
      ...(assignedTruck
        ? { assignedTruck: new Types.ObjectId(assignedTruck) }
        : {}),
      ...(user ? { user: new Types.ObjectId(user) } : {}),
    };
  }
}
