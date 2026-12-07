import {
  Body,
  Controller,
  Delete,
  Get,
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
  createTruckSchema,
  updateTruckSchema,
  type CreateTruckDto,
  type UpdateTruckDto,
} from './dto/truck.dto.js';
import { TrucksService } from './trucks.service.js';

const truckId = idParam('Invalid Truck Id Format');

@Controller('trucks')
export class TrucksController {
  constructor(private readonly trucks: TrucksService) {}

  @Get()
  @Can(RolesPolicy, 'staff')
  async list(@Query({ schema: listQuerySchema }) query: ListQuery) {
    return {
      message: 'Trucks fetched successfully',
      ...(await this.trucks.list(query)),
    };
  }

  @Post()
  @Can(RolesPolicy, 'admin')
  async create(@Body({ schema: createTruckSchema }) body: CreateTruckDto) {
    return {
      message: 'Truck created successfully',
      data: await this.trucks.create(body),
    };
  }

  @Get(':id')
  @Can(RolesPolicy, 'staff')
  async findOne(@Param('id', { schema: truckId }) id: string) {
    return {
      message: 'Truck fetched successfully',
      data: await this.trucks.findOne(id),
    };
  }

  @Patch(':id')
  @Can(RolesPolicy, 'admin')
  async update(
    @Param('id', { schema: truckId }) id: string,
    @Body({ schema: updateTruckSchema }) body: UpdateTruckDto,
  ) {
    return {
      message: 'Truck updated successfully',
      data: await this.trucks.update(id, body),
    };
  }

  @Delete(':id')
  @Can(RolesPolicy, 'admin')
  async remove(@Param('id', { schema: truckId }) id: string) {
    await this.trucks.remove(id);
    return { message: 'Truck deleted successfully' };
  }
}
