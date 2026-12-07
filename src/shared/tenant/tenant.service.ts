import { ForbiddenException, Injectable } from '@nestjs/common';
import { AuthenticationContext } from '@nestjs/authentication';
import { Types } from 'mongoose';
import { MESSAGES } from '../../common/constants/index.js';
import type { AuthUser } from '../../common/interfaces/user.interface.js';

/** The current caller and their company, from the authenticated request (never from the request body). */
@Injectable()
export class TenantService {
  constructor(private readonly context: AuthenticationContext) {}

  user(): AuthUser {
    return this.context.requireUser();
  }

  /** The caller's company; fails closed when there is none (super-admins have no company). */
  companyId(): string {
    const companyId = this.user().companyId;
    if (!companyId) throw new ForbiddenException(MESSAGES.companyMissing);
    return companyId;
  }

  companyObjectId(): Types.ObjectId {
    return new Types.ObjectId(this.companyId());
  }
}
