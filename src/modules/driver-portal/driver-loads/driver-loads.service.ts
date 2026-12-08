import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { ListQuery } from '../../../common/dto/list-query.schema.js';
import {
  endOfDayUtc,
  startOfDayUtc,
  weekPeriod,
} from '../../../common/utils/week-period.util.js';
import { CacheService } from '../../../shared/cache/cache.service.js';
import { CACHE } from '../../../shared/cache/cache-namespaces.js';
import {
  GoogleDriveService,
  type UploadedFile,
} from '../../../shared/storage/google-drive.service.js';
import { TenantService } from '../../../shared/tenant/tenant.service.js';
import { NotificationsService } from '../../communication/notifications/notifications.service.js';
import type { NewNotification } from '../../communication/notifications/repository/notifications.repository.js';
import { LoadsRepository } from '../../dispatch/loads/repository/loads.repository.js';
import { DriversRepository } from '../../fleet/drivers/repository/drivers.repository.js';
import {
  APPOINTMENT_FIELDS,
  toDriverLoadResponse,
  type AppointmentDto,
} from './dto/driver-load.dto.js';

const NOT_A_DRIVER =
  'This user is not linked to any driver account in your company';

/** The signed-in driver's own loads: list, documents, appointment times. Never another driver's. */
@Injectable()
export class DriverLoadsService {
  private readonly logger = new Logger(DriverLoadsService.name);

  constructor(
    private readonly loads: LoadsRepository,
    private readonly drivers: DriversRepository,
    private readonly drive: GoogleDriveService,
    private readonly notifications: NotificationsService,
    private readonly cache: CacheService,
    private readonly tenant: TenantService,
  ) {}

  /** Open loads, plus the ones delivered or cancelled this pay week. */
  list(query: ListQuery) {
    const { id: userId } = this.tenant.user();
    const companyId = this.tenant.companyId();
    const period = weekPeriod();
    return this.cache.wrap(
      CACHE.loads,
      companyId,
      `driver:${userId}:${period.from}:${JSON.stringify(query)}`,
      async () => {
        const driverId = await this.drivers.idOfUser(userId, companyId);
        if (!driverId) throw new NotFoundException(NOT_A_DRIVER);
        const result = await this.loads.listForDriver(
          companyId,
          driverId,
          query,
          { from: startOfDayUtc(period.from), to: endOfDayUtc(period.to) },
        );
        this.logger.log(
          `Driver ${String(driverId)}: ${result.results} loads in company ${companyId}`,
        );
        return {
          results: result.results,
          period,
          data: result.data.map(toDriverLoadResponse),
          paginationResult: result.paginationResult,
        };
      },
    );
  }

  async addDocuments(id: string, files: readonly UploadedFile[]) {
    const { id: userId } = this.tenant.user();
    const companyId = this.tenant.companyId();
    const driver = await this.drivers.findByUser(userId, companyId);
    if (!driver) throw new NotFoundException(NOT_A_DRIVER);
    if (!(await this.loads.isAssignedTo(id, companyId, driver._id))) {
      throw new NotFoundException(
        'Load not found or not assigned to this driver in your company',
      );
    }
    if (!files.length)
      throw new BadRequestException(
        'Please upload at least one document (PDF)',
      );

    const uploaded = await this.drive.upload(files);
    const load = await this.loads
      .addDriverDocuments(id, companyId, driver._id, uploaded, userId)
      .catch(async (error: unknown) => {
        await this.drive.removeQuietly(uploaded.map((doc) => doc.fileId));
        throw error;
      });
    if (!load) {
      await this.drive.removeQuietly(uploaded.map((doc) => doc.fileId));
      throw new NotFoundException(
        'Load not found or not assigned to this driver in your company',
      );
    }

    await this.cache.invalidate(companyId, CACHE.loads);
    this.logger.log(
      `Driver ${String(driver._id)} uploaded ${uploaded.length} documents for load ${id}`,
    );
    await this.notifyStaff(companyId, {
      title: 'Driver Uploaded Documents',
      refId: String(load._id),
      message: `Driver ${driver.name} uploaded ${uploaded.length} documents for Load: ${load.loadId}.`,
      importance: 'medium',
    });
    return toDriverLoadResponse(load);
  }

  async updateAppointment(id: string, body: AppointmentDto) {
    const refused = Object.keys(body).find(
      (field) => !(APPOINTMENT_FIELDS as readonly string[]).includes(field),
    );
    if (refused)
      throw new BadRequestException(`You cannot modify '${refused}' field.`);

    const { id: userId } = this.tenant.user();
    const companyId = this.tenant.companyId();
    const context = await this.loads.commentContext(id, companyId);
    if (!context) throw new NotFoundException('Load not found in your company');
    const driver = await this.drivers.findByUser(userId, companyId);
    if (!driver || !context.driverId?.equals(driver._id)) {
      throw new ForbiddenException('You are not allowed to update this load');
    }

    const changes = Object.fromEntries(
      APPOINTMENT_FIELDS.flatMap((field) =>
        body[field] === undefined ? [] : [[field, body[field]]],
      ),
    );
    const load = await this.loads.setAppointment(
      id,
      companyId,
      driver._id,
      changes,
      userId,
    );
    if (!load) throw new NotFoundException('Load not found in your company');

    await this.cache.invalidate(companyId, CACHE.loads, CACHE.drivers);
    this.logger.log(`Load ${id} appointment updated by driver ${userId}`);
    await this.notifyStaff(companyId, {
      title: 'Load Appointment Updated',
      refId: String(load._id),
      message: `Appointment updated for load ${load.loadId} By ${driver.name} (${String(driver.driverId)}).`,
      importance: 'low',
    });
  }

  /** Dispatchers and admins of the company; a failure never undoes the driver's change. */
  private async notifyStaff(
    companyId: string,
    note: Pick<NewNotification, 'title' | 'message' | 'importance' | 'refId'>,
  ) {
    try {
      await this.notifications.notify(companyId, {
        ...note,
        module: 'loads',
        toRole: ['admin', 'employee'],
        from: this.tenant.user().id,
      });
    } catch (error) {
      this.logger.error(
        `Driver load notification failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
