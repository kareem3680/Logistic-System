import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { idParam } from '../../../common/dto/common.schemas.js';
import {
  listQuerySchema,
  type ListQuery,
} from '../../../common/dto/list-query.schema.js';
import {
  PdfUploadInterceptor,
  type PdfUploads,
} from '../../../common/interceptors/pdf-upload.interceptor.js';
import { RolesPolicy } from '../../identity/auth/policies/roles.policy.js';
import { DriverLoadsService } from './driver-loads.service.js';
import {
  appointmentSchema,
  type AppointmentDto,
} from './dto/driver-load.dto.js';

const loadId = idParam('Invalid Load ID format');

@Can(RolesPolicy, 'driver')
@Controller('driver-dashboard/driver-load')
export class DriverLoadsController {
  constructor(private readonly driverLoads: DriverLoadsService) {}

  @Get()
  async list(@Query({ schema: listQuerySchema }) query: ListQuery) {
    return {
      message: 'Loads retrieved successfully',
      ...(await this.driverLoads.list(query)),
    };
  }

  @Post('add-documents/:id')
  @HttpCode(200)
  @UseInterceptors(PdfUploadInterceptor)
  async addDocuments(
    @Param('id', { schema: loadId }) id: string,
    @UploadedFiles() files: PdfUploads | undefined,
  ) {
    return {
      message: 'Driver documents uploaded successfully',
      status: 'success',
      data: await this.driverLoads.addDocuments(id, [
        ...(files?.documents ?? []),
        ...(files?.documentsForDriver ?? []),
      ]),
    };
  }

  @Patch('update-appointment/:id')
  async updateAppointment(
    @Param('id', { schema: loadId }) id: string,
    @Body({ schema: appointmentSchema }) body: AppointmentDto,
  ) {
    await this.driverLoads.updateAppointment(id, body);
    return {
      message: 'Load appointment updated successfully',
      status: 'success',
    };
  }
}
