import { Controller, Get, Param, Query } from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { idParam } from '../../../common/dto/common.schemas.js';
import { RolesPolicy } from '../../identity/auth/policies/roles.policy.js';
import {
  driverPeriodSchema,
  truckPeriodSchema,
  type PeriodQuery,
} from './dto/summary.dto.js';
import { SummaryService } from './summary.service.js';

@Can(RolesPolicy, 'admin')
@Controller('summary')
export class SummaryController {
  constructor(private readonly summary: SummaryService) {}

  @Get('truck')
  async allTrucks(@Query({ schema: truckPeriodSchema }) query: PeriodQuery) {
    return {
      status: 'success',
      message: 'Trucks load summary retrieved successfully',
      data: await this.summary.allTrucks(query),
    };
  }

  @Get('truck/:id')
  async truck(
    @Param('id', { schema: idParam('Invalid truck ID format') }) id: string,
    @Query({ schema: truckPeriodSchema }) query: PeriodQuery,
  ) {
    return {
      status: 'success',
      message: 'Truck load summary retrieved successfully',
      data: await this.summary.truck(id, query),
    };
  }

  @Get('driver/:id')
  async driver(
    @Param('id', { schema: idParam('Invalid Driver Id Format') }) id: string,
    @Query({ schema: driverPeriodSchema }) query: PeriodQuery,
  ) {
    return {
      message: 'Driver load summary retrieved successfully',
      data: await this.summary.driver(id, query),
    };
  }
}
