import { Module } from '@nestjs/common';
import { CompaniesRepository } from './companies/repository/companies.repository.js';
import { UsersRepository } from './users/repository/users.repository.js';

/**
 * The identity domain's repositories, in one module so that users, companies, auth and password can share them
 * without importing each other.
 */
@Module({
  providers: [UsersRepository, CompaniesRepository],
  exports: [UsersRepository, CompaniesRepository],
})
export class IdentityRepositoriesModule {}
