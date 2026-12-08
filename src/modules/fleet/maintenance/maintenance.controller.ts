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
  createMaintenanceSchema,
  updateMaintenanceSchema,
  type CreateMaintenanceDto,
  type UpdateMaintenanceDto,
} from './dto/maintenance.dto.js';
import { MaintenanceService } from './maintenance.service.js';

const maintenanceId = idParam('Invalid maintenance ID');

@Can(RolesPolicy, 'admin')
@Controller('maintenances')
export class MaintenanceController {
  constructor(private readonly maintenance: MaintenanceService) {}

  @Get()
  async list(@Query({ schema: listQuerySchema }) query: ListQuery) {
    const result = await this.maintenance.list(query);
    return {
      status: 'success',
      results: result.results,
      stats: result.stats,
      data: result.data,
      paginationResult: result.paginationResult,
    };
  }

  @Post()
  async create(
    @Body({ schema: createMaintenanceSchema }) body: CreateMaintenanceDto,
  ) {
    return { status: 'success', data: await this.maintenance.create(body) };
  }

  @Get(':id')
  async findOne(@Param('id', { schema: maintenanceId }) id: string) {
    return { status: 'success', data: await this.maintenance.findOne(id) };
  }

  @Patch(':id')
  async update(
    @Param('id', { schema: maintenanceId }) id: string,
    @Body({ schema: updateMaintenanceSchema }) body: UpdateMaintenanceDto,
  ) {
    return {
      status: 'success',
      data: await this.maintenance.update(id, body),
    };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', { schema: maintenanceId }) id: string) {
    await this.maintenance.remove(id);
  }
}
