import { Module } from '@nestjs/common';
import { IdentityRepositoriesModule } from '../identity-repositories.module.js';
import { CompaniesController } from './companies.controller.js';
import { CompaniesService } from './companies.service.js';

@Module({
  imports: [IdentityRepositoriesModule],
  controllers: [CompaniesController],
  providers: [CompaniesService],
})
export class CompaniesModule {}
