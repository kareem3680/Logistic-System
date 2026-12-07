import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { ListQuery } from '../../../common/dto/list-query.schema.js';
import { CacheService } from '../../../shared/cache/cache.service.js';
import {
  CACHE,
  PLATFORM_SCOPE,
} from '../../../shared/cache/cache-namespaces.js';
import { UsersRepository } from '../users/repository/users.repository.js';
import {
  toCompanyResponse,
  type CreateCompanyDto,
  type UpdateCompanyDto,
} from './dto/company.dto.js';
import { CompaniesRepository } from './repository/companies.repository.js';

const NOT_FOUND = '🛑 No document found';

@Injectable()
export class CompaniesService {
  private readonly logger = new Logger(CompaniesService.name);

  constructor(
    private readonly companies: CompaniesRepository,
    private readonly users: UsersRepository,
    private readonly cache: CacheService,
  ) {}

  async create(actorId: string, body: CreateCompanyDto) {
    const company = await this.companies.create(body, actorId);
    if (!company) throw new NotFoundException(NOT_FOUND);
    await this.invalidate();
    this.logger.log(`Company ${String(company._id)} created by ${actorId}`);
    return toCompanyResponse(company);
  }

  list(query: ListQuery) {
    return this.cache.wrap(
      CACHE.companies,
      PLATFORM_SCOPE,
      `all:${JSON.stringify(query)}`,
      async () => {
        const result = await this.companies.list(query);
        const counts = await this.users.countByCompany(
          result.data.map((c) => c._id),
        );
        return {
          results: result.results,
          totalUsers: [...counts.values()].reduce((sum, n) => sum + n, 0),
          data: result.data.map((company) => ({
            ...toCompanyResponse(company),
            usersCount: counts.get(String(company._id)) ?? 0,
          })),
          paginationResult: result.paginationResult,
        };
      },
    );
  }

  findOne(id: string) {
    return this.cache.wrap(
      CACHE.companies,
      PLATFORM_SCOPE,
      `id:${id}`,
      async () => {
        const company = await this.companies.findById(id);
        if (!company) throw new NotFoundException(NOT_FOUND);
        return {
          ...toCompanyResponse(company),
          usersCount: await this.users.countInCompany(company._id),
        };
      },
    );
  }

  async update(actorId: string, id: string, body: UpdateCompanyDto) {
    const company = await this.companies.findById(id);
    if (!company) throw new NotFoundException(NOT_FOUND);

    const changes: UpdateCompanyDto = {};
    if (body.name && body.name !== company.name) {
      if (await this.companies.isTaken('name', body.name, id))
        throw new BadRequestException('Company name already exists');
      changes.name = body.name;
    }
    if (body.email && body.email !== company.email) {
      if (await this.companies.isTaken('email', body.email, id))
        throw new BadRequestException('Company email already exists');
      changes.email = body.email;
    }
    if (body.phone !== undefined && body.phone !== company.phone)
      changes.phone = body.phone;

    if (!Object.keys(changes).length) return toCompanyResponse(company);

    const updated = await this.companies.update(id, changes, actorId);
    if (!updated) throw new NotFoundException(NOT_FOUND);
    await this.invalidate();
    this.logger.log(`Company ${id} updated by ${actorId}`);
    return toCompanyResponse(updated);
  }

  /** Turns a company on or off together with all of its users. */
  async setActive(id: string, active: boolean) {
    if (!(await this.companies.exists(id)))
      throw new NotFoundException(NOT_FOUND);
    const company = await this.companies.setActive(id, active);
    if (!company)
      throw new BadRequestException(
        active ? 'Company already active' : 'Company already inactive',
      );
    await this.users.setActiveForCompany(company._id, active);
    await this.invalidate();
    this.logger.log(
      `Company ${id} ${active ? 'activated' : 'deactivated'} with its users`,
    );
  }

  private invalidate() {
    return this.cache.invalidate(PLATFORM_SCOPE, CACHE.companies);
  }
}
