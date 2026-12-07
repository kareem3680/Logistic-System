import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { idParam } from '../../../common/dto/common.schemas.js';
import {
  listQuerySchema,
  type ListQuery,
} from '../../../common/dto/list-query.schema.js';
import { RolesPolicy } from '../../identity/auth/policies/roles.policy.js';
import { CustomersService } from './customers.service.js';
import {
  createCustomerSchema,
  updateCustomerSchema,
  type CreateCustomerDto,
  type UpdateCustomerDto,
} from './dto/customer.dto.js';

const customerId = idParam('Invalid Customer Id Format');

@Can(RolesPolicy, 'staff')
@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  async list(@Query({ schema: listQuerySchema }) query: ListQuery) {
    return {
      message: 'Customers fetched successfully',
      ...(await this.customers.list(query)),
    };
  }

  @Post()
  async create(
    @Body({ schema: createCustomerSchema }) body: CreateCustomerDto,
  ) {
    return {
      message: 'Customer created successfully',
      data: await this.customers.create(body),
    };
  }

  @Get(':id')
  async findOne(@Param('id', { schema: customerId }) id: string) {
    return {
      message: 'Customer fetched successfully',
      data: await this.customers.findOne(id),
    };
  }

  @Patch(':id')
  async update(
    @Param('id', { schema: customerId }) id: string,
    @Body({ schema: updateCustomerSchema }) body: UpdateCustomerDto,
  ) {
    return {
      message: 'Customer updated successfully',
      data: await this.customers.update(id, body),
    };
  }

  @Delete(':id')
  async remove(@Param('id', { schema: customerId }) id: string) {
    await this.customers.remove(id);
    return { message: 'Customer deleted successfully' };
  }
}
