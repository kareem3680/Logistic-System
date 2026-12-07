import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser, Public } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Throttle } from '@nestjs/throttler';
import { idParam } from '../../../common/dto/common.schemas.js';
import {
  listQuerySchema,
  type ListQuery,
} from '../../../common/dto/list-query.schema.js';
import type { AuthUser } from '../../../common/interfaces/user.interface.js';
import { RolesPolicy } from '../../identity/auth/policies/roles.policy.js';
import {
  createJobApplicationSchema,
  updateJobApplicationStatusSchema,
  type CreateJobApplicationDto,
  type UpdateJobApplicationStatusDto,
} from './dto/job-application.dto.js';
import { JobApplicationsService } from './job-applications.service.js';

@Controller('job-applications')
export class JobApplicationsController {
  constructor(private readonly applications: JobApplicationsService) {}

  /** Public: it also emails the address given, so it is rate limited per client. */
  @Post()
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async create(
    @Body({ schema: createJobApplicationSchema }) body: CreateJobApplicationDto,
  ) {
    return {
      message: 'Application submitted successfully',
      data: await this.applications.create(body),
    };
  }

  /** Applications have no company: only the platform's super-admins review them. */
  @Get()
  @Can(RolesPolicy, 'superAdmin')
  async list(@Query({ schema: listQuerySchema }) query: ListQuery) {
    return {
      message: 'Job applications retrieved successfully',
      ...(await this.applications.list(query)),
    };
  }

  @Patch('status/:id')
  @Can(RolesPolicy, 'superAdmin')
  async setStatus(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idParam('Invalid application ID') }) id: string,
    @Body({ schema: updateJobApplicationStatusSchema })
    body: UpdateJobApplicationStatusDto,
  ) {
    return {
      message: 'Application status updated successfully',
      data: await this.applications.setStatus(id, body, user.id),
    };
  }
}
