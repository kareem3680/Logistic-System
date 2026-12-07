import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { idParam } from '../../../common/dto/common.schemas.js';
import {
  listQuerySchema,
  type ListQuery,
} from '../../../common/dto/list-query.schema.js';
import type { AuthUser } from '../../../common/interfaces/user.interface.js';
import { RolesPolicy } from '../auth/policies/roles.policy.js';
import { createUserSchema, type CreateUserDto } from './dto/create-user.dto.js';
import {
  updateMyDataSchema,
  updateUserRoleSchema,
  type UpdateMyDataDto,
  type UpdateUserRoleDto,
} from './dto/update-user.dto.js';
import { UsersService } from './users.service.js';

const userId = idParam('Invalid user ID format');

@Controller('adminDashboard')
export class AdminUsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @Can(RolesPolicy, 'superAdminOrStaff')
  async list(
    @CurrentUser() actor: AuthUser,
    @Query({ schema: listQuerySchema }) query: ListQuery,
  ) {
    return {
      message: 'Users fetched successfully',
      ...(await this.users.list(actor, query)),
    };
  }

  @Post()
  @Can(RolesPolicy, 'superAdminOrAdmin')
  async create(
    @CurrentUser() actor: AuthUser,
    @Body({ schema: createUserSchema }) body: CreateUserDto,
  ) {
    return {
      message: 'User created successfully',
      data: await this.users.create(actor, body),
    };
  }

  @Patch('deactivate/:id')
  @HttpCode(202)
  @Can(RolesPolicy, 'admin')
  async deactivate(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: userId }) id: string,
  ) {
    await this.users.setActive(actor, id, false);
    return { message: 'User deactivated successfully' };
  }

  @Patch('activate/:id')
  @HttpCode(202)
  @Can(RolesPolicy, 'admin')
  async activate(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: userId }) id: string,
  ) {
    await this.users.setActive(actor, id, true);
    return { message: 'User activated successfully' };
  }

  @Get(':id')
  @Can(RolesPolicy, 'admin')
  async findOne(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: userId }) id: string,
  ) {
    return {
      message: 'User retrieved successfully',
      data: await this.users.findOne(actor, id),
    };
  }

  @Patch(':id')
  @Can(RolesPolicy, 'admin')
  async updateRole(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: userId }) id: string,
    @Body({ schema: updateUserRoleSchema }) body: UpdateUserRoleDto,
  ) {
    return {
      message: 'User role updated successfully',
      data: await this.users.updateRole(actor, id, body),
    };
  }
}

@Controller('userDashboard')
export class MyAccountController {
  constructor(private readonly users: UsersService) {}

  @Get('getMyData')
  @Can(RolesPolicy, 'signedIn')
  async getMyData(@CurrentUser() user: AuthUser) {
    return {
      status: 'success',
      message: 'User data retrieved successfully',
      data: await this.users.me(user.id),
    };
  }

  @Patch('updateMyData')
  @Can(RolesPolicy, 'signedIn')
  async updateMyData(
    @CurrentUser() user: AuthUser,
    @Body({ schema: updateMyDataSchema }) body: UpdateMyDataDto,
  ) {
    return {
      status: 'success',
      message: 'User data updated successfully',
      data: await this.users.updateMe(user.id, body),
    };
  }
}
