import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { ListQuery } from '../../../common/dto/list-query.schema.js';
import { EmailService } from '../../../shared/email/email.service.js';
import {
  toJobApplicationResponse,
  type CreateJobApplicationDto,
  type UpdateJobApplicationStatusDto,
} from './dto/job-application.dto.js';
import { JobApplicationsRepository } from './repository/job-applications.repository.js';

@Injectable()
export class JobApplicationsService {
  private readonly logger = new Logger(JobApplicationsService.name);

  constructor(
    private readonly applications: JobApplicationsRepository,
    private readonly email: EmailService,
  ) {}

  async create(body: CreateJobApplicationDto) {
    const application = await this.applications.create(body);
    this.email.sendInBackground(
      application.email,
      `Application Received for ${application.jobTitle}`,
      `Hello ${application.fullName},\n\nThank you for applying for the ${application.jobTitle} position at Logistics System.\nWe’ve received your application and our team will review it soon.\n\nBest regards,\nLogistics System HR Team`,
    );
    this.logger.log(`Job application ${String(application._id)} submitted`);
    return toJobApplicationResponse(application);
  }

  async list(query: ListQuery) {
    const result = await this.applications.list(query);
    return {
      results: result.results,
      data: result.data.map(toJobApplicationResponse),
      paginationResult: result.paginationResult,
    };
  }

  async setStatus(
    id: string,
    body: UpdateJobApplicationStatusDto,
    reviewerId: string,
  ) {
    const application = await this.applications.setStatus(
      id,
      body.status,
      reviewerId,
    );
    if (!application) throw new NotFoundException('Application not found');
    this.logger.log(`Job application ${id} set to ${body.status}`);
    return toJobApplicationResponse(application);
  }
}
