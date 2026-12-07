import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module.js';
import { CompaniesModule } from './companies/companies.module.js';
import { PasswordModule } from './password/password.module.js';
import { UsersModule } from './users/users.module.js';

@Module({
  imports: [AuthModule, PasswordModule, UsersModule, CompaniesModule],
  exports: [AuthModule],
})
export class IdentityModule {}
