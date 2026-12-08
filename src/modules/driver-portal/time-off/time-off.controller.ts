import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { idParam } from '../../../common/dto/common.schemas.js';
import type { ListQuery } from '../../../common/dto/list-query.schema.js';
import { RolesPolicy } from '../../identity/auth/policies/roles.policy.js';
import {
  createTimeOffSchema,
  timeOffDecisionSchema,
  timeOffListQuerySchema,
  type CreateTimeOffDto,
  type TimeOffDecisionDto,
} from './dto/time-off.dto.js';
import { TimeOffService } from './time-off.service.js';

@Controller('driver-dashboard/time-off')
export class TimeOffController {
  constructor(private readonly timeOff: TimeOffService) {}

  @Post()
  @Can(RolesPolicy, 'driver')
  async create(@Body({ schema: createTimeOffSchema }) body: CreateTimeOffDto) {
    return {
      message: 'TimeOff request created successfully',
      data: await this.timeOff.create(body),
    };
  }

  @Get('my')
  @Can(RolesPolicy, 'driver')
  async listMine(@Query({ schema: timeOffListQuerySchema }) query: ListQuery) {
    return {
      message: 'Your TimeOffs retrieved successfully',
      ...(await this.timeOff.listMine(query)),
    };
  }

  @Patch('cancel/:id')
  @Can(RolesPolicy, 'driver')
  async cancel(
    @Param('id', { schema: idParam('Invalid TimeOff Id Format') }) id: string,
  ) {
    return {
      message: 'TimeOff request cancelled successfully',
      data: await this.timeOff.cancel(id),
    };
  }

  @Get('all')
  @Can(RolesPolicy, 'admin')
  async list(@Query({ schema: timeOffListQuerySchema }) query: ListQuery) {
    const result = await this.timeOff.list(query);
    return {
      message: 'TimeOffs retrieved successfully',
      stats: result.stats,
      results: result.results,
      data: result.data,
      paginationResult: result.paginationResult,
    };
  }

  @Patch('status/:id')
  @Can(RolesPolicy, 'admin')
  async decide(
    @Param('id', { schema: idParam('Invalid TimeOff ID') }) id: string,
    @Body({ schema: timeOffDecisionSchema }) body: TimeOffDecisionDto,
  ) {
    return {
      message: `TimeOff request ${body.status} successfully`,
      data: await this.timeOff.decide(id, body),
    };
  }
}
