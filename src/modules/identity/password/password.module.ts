import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { IdentityRepositoriesModule } from '../identity-repositories.module.js';
import {
  ForgetPasswordController,
  UpdatePasswordController,
} from './password.controller.js';
import { PasswordService } from './password.service.js';

@Module({
  imports: [AuthModule, IdentityRepositoriesModule],
  controllers: [UpdatePasswordController, ForgetPasswordController],
  providers: [PasswordService],
})
export class PasswordModule {}
