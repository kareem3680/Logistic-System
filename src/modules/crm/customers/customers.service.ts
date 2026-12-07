import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { ListQuery } from '../../../common/dto/list-query.schema.js';
import { CacheService } from '../../../shared/cache/cache.service.js';
import { CACHE } from '../../../shared/cache/cache-namespaces.js';
import { TenantService } from '../../../shared/tenant/tenant.service.js';
import {
  toCustomerResponse,
  type CreateCustomerDto,
  type UpdateCustomerDto,
} from './dto/customer.dto.js';
import { CustomersRepository } from './repository/customers.repository.js';

@Injectable()
export class CustomersService {
  private readonly logger = new Logger(CustomersService.name);

  constructor(
    private readonly customers: CustomersRepository,
    private readonly cache: CacheService,
    private readonly tenant: TenantService,
  ) {}

  list(query: ListQuery) {
    const companyId = this.tenant.companyId();
    return this.cache.wrap(
      CACHE.customers,
      companyId,
      `all:${JSON.stringify(query)}`,
      async () => {
        const [result, stats] = await Promise.all([
          this.customers.list(companyId, query),
          this.customers.typeStats(companyId),
        ]);
        return {
          stats,
          data: result.data.map(toCustomerResponse),
          results: result.results,
          paginationResult: result.paginationResult,
        };
      },
    );
  }

  async findOne(id: string) {
    const customer = await this.customers.findInCompany(
      id,
      this.tenant.companyId(),
    );
    if (!customer) throw new NotFoundException('🛑 No document found');
    return toCustomerResponse(customer);
  }

  async create(body: CreateCustomerDto) {
    const { id: actorId } = this.tenant.user();
    const companyId = this.tenant.companyId();
    if (
      body.email &&
      (await this.customers.emailTaken(body.email, companyId))
    ) {
      throw new BadRequestException('🛑 Email already exists');
    }
    const customer = await this.customers.create(body, companyId, actorId);
    await this.cache.invalidate(companyId, CACHE.customers);
    this.logger.log(
      `Customer ${String(customer._id)} created in company ${companyId}`,
    );
    return toCustomerResponse(customer);
  }

  async update(id: string, body: UpdateCustomerDto) {
    const { id: actorId } = this.tenant.user();
    const companyId = this.tenant.companyId();
    if (!(await this.customers.exists(id, companyId))) {
      throw new NotFoundException(
        `🛑 Cannot update. No customer found with ID: ${id}`,
      );
    }
    if (
      body.email &&
      (await this.customers.emailTaken(body.email, companyId, id))
    ) {
      throw new BadRequestException('🛑 Email already exists');
    }
    const changes = Object.fromEntries(
      Object.entries(body).filter(([, value]) => value !== undefined),
    );
    const customer = await this.customers.update(
      id,
      companyId,
      changes,
      actorId,
    );
    if (!customer) throw new NotFoundException('🛑 No document found');
    await this.cache.invalidate(companyId, CACHE.customers);
    this.logger.log(`Customer ${id} updated`);
    return toCustomerResponse(customer);
  }

  async remove(id: string) {
    const companyId = this.tenant.companyId();
    if (!(await this.customers.delete(id, companyId)))
      throw new NotFoundException('🛑 No document found');
    await this.cache.invalidate(companyId, CACHE.customers);
    this.logger.log(`Customer ${id} deleted`);
  }
}
