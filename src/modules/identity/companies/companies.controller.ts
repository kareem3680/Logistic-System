import {
  Body,
  Controller,
  Get,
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
import { CompaniesService } from './companies.service.js';
import {
  createCompanySchema,
  updateCompanySchema,
  type CreateCompanyDto,
  type UpdateCompanyDto,
} from './dto/company.dto.js';

const companyId = idParam('Invalid company ID format');

@Can(RolesPolicy, 'superAdmin')
@Controller('companies')
export class CompaniesController {
  constructor(private readonly companies: CompaniesService) {}

  @Get()
  async list(@Query({ schema: listQuerySchema }) query: ListQuery) {
    return { status: 'success', ...(await this.companies.list(query)) };
  }

  @Post()
  async create(
    @CurrentUser() actor: AuthUser,
    @Body({ schema: createCompanySchema }) body: CreateCompanyDto,
  ) {
    return {
      status: 'success',
      data: await this.companies.create(actor.id, body),
    };
  }

  @Patch('deactivate/:id')
  async deactivate(@Param('id', { schema: companyId }) id: string) {
    await this.companies.setActive(id, false);
    return { mes: 'company deactivated successfully' };
  }

  @Patch('activate/:id')
  async activate(@Param('id', { schema: companyId }) id: string) {
    await this.companies.setActive(id, true);
    return { mes: 'company activated successfully' };
  }

  @Get(':id')
  async findOne(@Param('id', { schema: companyId }) id: string) {
    return { status: 'success', data: await this.companies.findOne(id) };
  }

  @Patch(':id')
  async update(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: companyId }) id: string,
    @Body({ schema: updateCompanySchema }) body: UpdateCompanyDto,
  ) {
    return {
      status: 'success',
      data: await this.companies.update(actor.id, id, body),
    };
  }
}
