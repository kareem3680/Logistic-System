import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import type { ListQuery } from '../../../common/dto/list-query.schema.js';
import type { AuthUser } from '../../../common/interfaces/user.interface.js';
import { CacheService } from '../../../shared/cache/cache.service.js';
import {
  CACHE,
  PLATFORM_SCOPE,
} from '../../../shared/cache/cache-namespaces.js';
import { EmailService } from '../../../shared/email/email.service.js';
import { DriversRepository } from '../../fleet/drivers/repository/drivers.repository.js';
import { CompaniesRepository } from '../companies/repository/companies.repository.js';
import type { CreateUserDto } from './dto/create-user.dto.js';
import type {
  UpdateMyDataDto,
  UpdateUserRoleDto,
} from './dto/update-user.dto.js';
import { toUserResponse } from './dto/user-response.dto.js';
import { UsersRepository } from './repository/users.repository.js';

const NOT_FOUND = '🛑 User not found for this company';
const COMPANY_MISSING = '🛑 Company context is missing';

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    private readonly users: UsersRepository,
    private readonly companies: CompaniesRepository,
    private readonly drivers: DriversRepository,
    private readonly email: EmailService,
    private readonly cache: CacheService,
  ) {}

  private companyOf(actor: AuthUser): string {
    if (!actor.companyId) throw new ForbiddenException(COMPANY_MISSING);
    return actor.companyId;
  }

  async create(actor: AuthUser, body: CreateUserDto) {
    const {
      role = 'employee',
      companyId: requestedCompany,
      passwordConfirmation: _confirmation,
      ...fields
    } = body;
    if (role === 'super-admin')
      throw new ForbiddenException('🚫 You cannot assign super-admin role');

    let companyId: string;
    if (actor.role === 'super-admin') {
      if (!requestedCompany)
        throw new BadRequestException('Company ID is required for super-admin');
      if (!(await this.companies.existsActive(requestedCompany))) {
        throw new NotFoundException('🛑 Company not found or inactive');
      }
      companyId = requestedCompany;
    } else {
      // An admin always creates users in their own company, whatever the body says.
      companyId = this.companyOf(actor);
    }

    if (await this.users.emailTaken(fields.email))
      throw new ConflictException('🛑 Email already in use');

    const user = await this.users.create({
      ...fields,
      role,
      companyId: new Types.ObjectId(companyId),
    });
    this.email.sendInBackground(
      user.email,
      'Welcome to Styles Dispatch',
      'Your account has been successfully created!\nThank you for joining us.',
    );
    await this.cache.invalidate(PLATFORM_SCOPE, CACHE.companies);
    this.logger.log(
      `User ${String(user._id)} created in company ${companyId} by ${actor.id}`,
    );
    return toUserResponse(user);
  }

  async list(actor: AuthUser, query: ListQuery) {
    const companyId = this.companyOf(actor);
    const [result, stats] = await Promise.all([
      this.users.list(companyId, query),
      this.users.roleStats(companyId),
    ]);
    return {
      stats,
      data: result.data.map(toUserResponse),
      results: result.results,
      paginationResult: result.paginationResult,
    };
  }

  async findOne(actor: AuthUser, id: string) {
    const user = await this.users.findInCompany(id, this.companyOf(actor));
    if (!user) throw new NotFoundException('🛑 No document found');
    return toUserResponse(user);
  }

  async updateRole(actor: AuthUser, id: string, body: UpdateUserRoleDto) {
    if (!body.role) throw new BadRequestException('🛑 Role is required');
    const user = await this.users.updateRole(id, this.companyOf(actor), {
      role: body.role,
      ...(body.position !== undefined ? { position: body.position } : {}),
    });
    if (!user) throw new NotFoundException(NOT_FOUND);
    this.logger.log(`User ${id} role set to ${body.role} by ${actor.id}`);
    return toUserResponse(user);
  }

  async setActive(actor: AuthUser, id: string, active: boolean) {
    const companyId = this.companyOf(actor);
    const user = await this.users.setActive(id, companyId, active);
    if (!user) throw new NotFoundException(NOT_FOUND);
    if (user.role === 'driver') {
      await this.drivers.setStatusForUser(
        user._id,
        companyId,
        active ? 'available' : 'inactive',
      );
      await this.cache.invalidate(companyId, CACHE.drivers);
    }
    this.logger.log(
      `User ${id} ${active ? 'activated' : 'deactivated'} by ${actor.id}`,
    );
  }

  async me(userId: string) {
    const user = await this.users.findById(userId);
    if (!user)
      throw new NotFoundException(`🛑 No user found with ID: ${userId}`);
    return toUserResponse(user);
  }

  async updateMe(userId: string, body: UpdateMyDataDto) {
    if (body.email && (await this.users.emailTaken(body.email, userId))) {
      throw new BadRequestException('🛑 This email is already in use.');
    }
    const changes = Object.fromEntries(
      Object.entries(body).filter(([, value]) => value !== undefined),
    );
    const user = await this.users.updateProfile(userId, changes);
    if (!user)
      throw new NotFoundException(`🛑 No user found with ID: ${userId}`);
    return toUserResponse(user);
  }
}
