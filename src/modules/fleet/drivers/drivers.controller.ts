import {
  Body,
  Controller,
  Delete,
  Get,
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
import { DriversService } from './drivers.service.js';
import {
  createDriverSchema,
  updateDriverSchema,
  type CreateDriverDto,
  type UpdateDriverDto,
} from './dto/driver.dto.js';

const driverId = idParam('Invalid Driver Id Format');

@Controller('drivers')
export class DriversController {
  constructor(private readonly drivers: DriversService) {}

  @Get()
  @Can(RolesPolicy, 'staff')
  async list(@Query({ schema: listQuerySchema }) query: ListQuery) {
    return {
      message: 'Drivers fetched successfully',
      ...(await this.drivers.list(query)),
    };
  }

  @Post()
  @Can(RolesPolicy, 'admin')
  async create(@Body({ schema: createDriverSchema }) body: CreateDriverDto) {
    return {
      message: 'Driver created successfully',
      data: await this.drivers.create(body),
    };
  }

  @Get(':id')
  @Can(RolesPolicy, 'staff')
  async findOne(@Param('id', { schema: driverId }) id: string) {
    return {
      message: 'Driver fetched successfully',
      data: await this.drivers.findOne(id),
    };
  }

  @Patch(':id')
  @Can(RolesPolicy, 'admin')
  @UseInterceptors(PdfUploadInterceptor)
  async update(
    @Param('id', { schema: driverId }) id: string,
    @Body({ schema: updateDriverSchema }) body: UpdateDriverDto,
    @UploadedFiles() files: PdfUploads | undefined,
  ) {
    return {
      message: 'Driver updated successfully',
      data: await this.drivers.update(id, body, files?.documents ?? []),
    };
  }

  @Delete(':id')
  @Can(RolesPolicy, 'admin')
  async remove(@Param('id', { schema: driverId }) id: string) {
    await this.drivers.remove(id);
    return { message: 'Driver deleted successfully' };
  }
}
