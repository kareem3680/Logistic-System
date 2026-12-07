import { Module } from '@nestjs/common';
import { JobApplicationsController } from './job-applications.controller.js';
import { JobApplicationsService } from './job-applications.service.js';
import { JobApplicationsRepository } from './repository/job-applications.repository.js';

@Module({
  controllers: [JobApplicationsController],
  providers: [JobApplicationsService, JobApplicationsRepository],
})
export class JobApplicationsModule {}
