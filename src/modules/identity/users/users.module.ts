import { Module } from '@nestjs/common';
import { FleetRepositoriesModule } from '../../fleet/fleet-repositories.module.js';
import { IdentityRepositoriesModule } from '../identity-repositories.module.js';
import {
  AdminUsersController,
  MyAccountController,
} from './users.controller.js';
import { UsersService } from './users.service.js';

@Module({
  imports: [IdentityRepositoriesModule, FleetRepositoriesModule],
  controllers: [AdminUsersController, MyAccountController],
  providers: [UsersService],
})
export class UsersModule {}
