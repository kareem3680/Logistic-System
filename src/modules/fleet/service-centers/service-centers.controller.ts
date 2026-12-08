import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { idParam } from '../../../common/dto/common.schemas.js';
import {
  listQuerySchema,
  type ListQuery,
} from '../../../common/dto/list-query.schema.js';
import { RolesPolicy } from '../../identity/auth/policies/roles.policy.js';
import {
  createServiceCenterSchema,
  updateServiceCenterSchema,
  type CreateServiceCenterDto,
  type UpdateServiceCenterDto,
} from './dto/service-center.dto.js';
import { ServiceCentersService } from './service-centers.service.js';

const centerId = idParam('Invalid service center ID');

@Controller('service-centers')
export class ServiceCentersController {
  constructor(private readonly centers: ServiceCentersService) {}

  @Get()
  @Can(RolesPolicy, 'staffOrDriver')
  async list(@Query({ schema: listQuerySchema }) query: ListQuery) {
    return { status: 'success', ...(await this.centers.list(query)) };
  }

  @Post()
  @Can(RolesPolicy, 'staff')
  async create(
    @Body({ schema: createServiceCenterSchema }) body: CreateServiceCenterDto,
  ) {
    return { status: 'success', data: await this.centers.create(body) };
  }

  @Get('stats')
  @Can(RolesPolicy, 'admin')
  async stats() {
    return { status: 'success', data: await this.centers.stats() };
  }

  @Get(':id')
  @Can(RolesPolicy, 'staffOrDriver')
  async findOne(@Param('id', { schema: centerId }) id: string) {
    return { status: 'success', data: await this.centers.findOne(id) };
  }

  @Patch(':id')
  @Can(RolesPolicy, 'staff')
  async update(
    @Param('id', { schema: centerId }) id: string,
    @Body({ schema: updateServiceCenterSchema }) body: UpdateServiceCenterDto,
  ) {
    return { status: 'success', data: await this.centers.update(id, body) };
  }

  @Delete(':id')
  @Can(RolesPolicy, 'admin')
  @HttpCode(204)
  async remove(@Param('id', { schema: centerId }) id: string) {
    await this.centers.remove(id);
  }
}
