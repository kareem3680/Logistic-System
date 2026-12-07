import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { idParam } from '../../../common/dto/common.schemas.js';
import { RolesPolicy } from '../../identity/auth/policies/roles.policy.js';
import {
  createSettingSchema,
  updateSettingSchema,
  type CreateSettingDto,
  type UpdateSettingDto,
} from './dto/setting.dto.js';
import { SettingsService } from './settings.service.js';

@Can(RolesPolicy, 'admin')
@Controller('settings')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  async list() {
    return {
      message: 'Settings fetched successfully',
      data: await this.settings.list(),
    };
  }

  @Post()
  async create(@Body({ schema: createSettingSchema }) body: CreateSettingDto) {
    return {
      message: 'Setting created successfully',
      data: await this.settings.create(body),
    };
  }

  @Patch(':id')
  async update(
    @Param('id', { schema: idParam('Invalid Setting ID format') }) id: string,
    @Body({ schema: updateSettingSchema }) body: UpdateSettingDto,
  ) {
    return {
      message: 'Setting updated successfully',
      data: await this.settings.update(id, body.value),
    };
  }
}
