import { Module } from '@nestjs/common';
import { CustomersModule } from './customers/customers.module.js';
import { JobApplicationsModule } from './job-applications/job-applications.module.js';

@Module({
  imports: [CustomersModule, JobApplicationsModule],
})
export class CrmModule {}
